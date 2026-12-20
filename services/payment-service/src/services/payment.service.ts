import { Injectable, BadRequestException, ConflictException, ForbiddenException, Inject, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { PaymentRepository } from "../repository/payment.repository.js";
import { CreatePaymentIntentDto, ConfirmPaymentDto, RefundDto } from "../models/payment.dto.js";
import { PaymentStatus, type PaymentEntity } from "../models/payment.entity.js";
import { RabbitMQService } from "./rabbitmq.service.js";
import { StripeService } from "./stripe.service.js";
import { env } from "../config/env.js";
import axios from "axios";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

function isStaffRole(role?: string): boolean {
  const normalized = String(role || "").toUpperCase();
  return ["ADMIN", "SUPER_ADMIN", "HOTEL_HEAD", "HOTEL_MANAGER", "MANAGER", "HOTEL_STAFF", "STAFF"].includes(normalized);
}

function canonicalBillNumber(value: unknown, paymentId: string): string | undefined {
  if (typeof value !== "string") return undefined;
  const suffix = `-${paymentId}`;
  if (!value.toUpperCase().endsWith(suffix.toUpperCase())) return value;
  const sequentialPart = value.slice(0, -suffix.length);
  return /\/BILL\/\d{4}\/\d{4,}$/i.test(sequentialPart) ? sequentialPart : value;
}

function withCanonicalBillNumber<T extends PaymentEntity>(payment: T): T {
  const metadata = (payment.metadata || {}) as Record<string, unknown>;
  const original = typeof metadata.billNumber === "string" ? metadata.billNumber : typeof metadata.invoiceNumber === "string" ? metadata.invoiceNumber : undefined;
  const billNumber = canonicalBillNumber(original, payment.id);
  if (!original || !billNumber || billNumber === original) return payment;
  return {
    ...payment,
    metadata: { ...metadata, billNumber, invoiceNumber: billNumber },
    receiptUrl: payment.receiptUrl?.replace(encodeURIComponent(original), encodeURIComponent(billNumber)),
  };
}

@Injectable()
export class PaymentService {
  constructor(
    @Inject(PaymentRepository) private readonly repo: PaymentRepository,
    @Inject(RabbitMQService) private readonly rabbitmq: RabbitMQService,
    @Inject(StripeService) private readonly stripe: StripeService,
  ) { }

  anonymizeUser(userId: string) { return this.repo.anonymizeUser(userId); }

  private async fetchAuthorizedBooking(bookingId: string, authorization: string) {
    const response = await axios.get(`${env.BOOKING_SERVICE_URL}/api/v1/bookings/${encodeURIComponent(bookingId)}`, {
      headers: {
        Authorization: authorization,
        ...(env.INTERNAL_SERVICE_SECRET ? { "X-Internal-Service-Secret": env.INTERNAL_SERVICE_SECRET } : {}),
      },
      timeout: 5000,
    });
    return response.data?.data;
  }

  private async extendBookingHoldForPaymentLink(bookingId: string, authorization: string) {
    try {
      const response = await axios.post(
        `${env.BOOKING_SERVICE_URL}/api/v1/bookings/${encodeURIComponent(bookingId)}/extend-hold`,
        {},
        {
          headers: {
            Authorization: authorization,
            ...(env.INTERNAL_SERVICE_SECRET ? { "X-Internal-Service-Secret": env.INTERNAL_SERVICE_SECRET } : {}),
          },
          timeout: 8000,
        },
      );
      return response.data?.data;
    } catch (error: any) {
      const status = error?.response?.status;
      const message = error?.response?.data?.message;
      if (status === 401) throw new UnauthorizedException("Sign in again before requesting a payment link");
      if (status === 403 || status === 404) throw new ForbiddenException("Not authorized to extend this room hold");
      if (status === 400 || status === 409) throw new ConflictException(message || "The room hold has expired. Please reserve the room again.");
      throw new ServiceUnavailableException("Could not extend the room hold for the payment link");
    }
  }

  private async fetchAuthorizedBookingByCode(bookingCode: string, authorization: string) {
    const response = await axios.get(
      `${env.BOOKING_SERVICE_URL}/api/v1/bookings/code`,
      {
        params: { code: bookingCode },
        headers: {
          Authorization: authorization,
          ...(env.INTERNAL_SERVICE_SECRET ? { "X-Internal-Service-Secret": env.INTERNAL_SERVICE_SECRET } : {}),
        },
        timeout: 5000,
      },
    );
    return response.data?.data;
  }

  private async assertHotelHeadBookingAccess(bookingId: string, role: string, authorization: string) {
    if (role !== "HOTEL_HEAD") return;
    try {
      await this.fetchAuthorizedBooking(bookingId, authorization);
    } catch {
      throw new ForbiddenException("Not authorized to access this hotel's payment");
    }
  }

  async createIntent(dto: CreatePaymentIntentDto, userId: string, role: string, authorization: string) {
    let booking: any;
    try {
      booking = await this.fetchAuthorizedBooking(dto.bookingId, authorization);
    } catch {
      // A booking code is the stable reference carried through the guest
      // checkout flow. Resolve it through the authorized query endpoint when
      // an old/stale booking ID was supplied.
      try {
        booking = dto.bookingCode
          ? await this.fetchAuthorizedBookingByCode(dto.bookingCode, authorization)
          : null;
      } catch {
        throw new BadRequestException("Booking not found or not accessible. Check that you are signed in to the account used to create it.");
      }
      if (!booking) {
        throw new BadRequestException("Booking not found or not accessible. Check that you are signed in to the account used to create it.");
      }
    }

    const isStaff = isStaffRole(role);
    if (!booking || (!isStaff && booking.user_id && booking.user_id !== userId)) {
      throw new ForbiddenException("Not authorized to initiate payment for this booking");
    }
    if (dto.bookingCode && dto.bookingCode !== booking.booking_code) {
      throw new BadRequestException("Booking reference does not match");
    }

    const isInitialPayment = booking.status === "PENDING_PAYMENT";
    const isModificationPayment = booking.status === "CONFIRMED" || booking.status === "CHECKED_IN";
    if (!isInitialPayment && !isModificationPayment) {
      throw new BadRequestException("Booking is not eligible for payment");
    }

    let authoritativeAmount: number;
    if (isInitialPayment) {
      authoritativeAmount = Number(booking.total_price);
    } else {
      if (!dto.checkInDate || !dto.checkOutDate || !dto.roomCount || !Number.isInteger(dto.roomCount) || dto.roomCount > 20) {
        throw new BadRequestException("A valid reservation change is required to calculate the payment amount");
      }
      const checkIn = new Date(`${dto.checkInDate}T00:00:00.000Z`);
      const checkOut = new Date(`${dto.checkOutDate}T00:00:00.000Z`);
      const nights = (checkOut.getTime() - checkIn.getTime()) / 86400000;
      if (!Number.isFinite(nights) || !Number.isInteger(nights) || nights < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(dto.checkInDate) || !/^\d{4}-\d{2}-\d{2}$/.test(dto.checkOutDate) || checkIn.toISOString().slice(0, 10) !== dto.checkInDate || checkOut.toISOString().slice(0, 10) !== dto.checkOutDate) {
        throw new BadRequestException("Reservation dates are invalid");
      }
      const updatedSubtotal = Number(booking.room_price_per_night) * nights * dto.roomCount;
      const updatedTotal = Math.round((updatedSubtotal + Math.round(updatedSubtotal * 0.12 * 100) / 100) * 100) / 100;
      authoritativeAmount = Math.round((updatedTotal - Number(booking.total_price)) * 100) / 100;
      if (authoritativeAmount <= 0) {
        throw new BadRequestException("This reservation change does not require an additional payment");
      }
    }
    if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0 || Math.round(authoritativeAmount * 100) <= 0) {
      throw new BadRequestException("Invalid payment amount");
    }
    if (!isInitialPayment && Math.round(Number(dto.amount) * 100) !== Math.round(authoritativeAmount * 100)) {
      throw new BadRequestException("Payment amount does not match the reservation change");
    }
    const amountInPaise = Math.round(authoritativeAmount * 100);
    const invoiceSubtotal = Math.round((authoritativeAmount / 1.12) * 100) / 100;
    const invoiceSnapshot = {
      kind: isModificationPayment ? "RESERVATION_UPDATE" : "INITIAL_BOOKING",
      amount: authoritativeAmount,
      subtotal: invoiceSubtotal,
      taxesAndFees: Math.round((authoritativeAmount - invoiceSubtotal) * 100) / 100,
      checkInDate: dto.checkInDate || String(booking.check_in_date || "").slice(0, 10),
      checkOutDate: dto.checkOutDate || String(booking.check_out_date || "").slice(0, 10),
      totalNights: isModificationPayment
        ? Math.round((Date.parse(`${dto.checkOutDate}T00:00:00Z`) - Date.parse(`${dto.checkInDate}T00:00:00Z`)) / 86400000)
        : Math.max(1, Number(booking.total_nights) || 1),
      roomCount: isModificationPayment ? dto.roomCount : Math.max(1, Number(booking.room_count) || 1),
      bookingTotalAfterPayment: isModificationPayment
        ? Math.round((Number(booking.total_price) + authoritativeAmount) * 100) / 100
        : Number(booking.total_price),
    };

    const bookingCode = String(booking.booking_code || "");
    const demoMode = env.PAYMENT_MODE === "demo";
    const razorpayMode = env.PAYMENT_PROVIDER === "razorpay";
    let razorpayOrder: any;
    if (razorpayMode && !demoMode) {
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
        throw new ServiceUnavailableException("Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.");
      }
      try {
        const response = await axios.post("https://api.razorpay.com/v1/orders", {
          amount: amountInPaise, currency: "INR",
          receipt: bookingCode.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || randomUUID().slice(0, 40),
          notes: { bookingId: booking.id, bookingCode, userId },
        }, { auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000 });
        razorpayOrder = response.data;
      } catch (error: any) {
        throw new ServiceUnavailableException(error?.response?.data?.error?.description || "Could not create Razorpay order");
      }
    }
    const intent = demoMode
      ? {
          id: `demo_pi_${randomUUID()}`,
          client_secret: `demo_secret_${randomUUID()}`,
        }
      : razorpayMode ? { id: razorpayOrder.id, client_secret: "razorpay" } : await this.stripe.createPaymentIntent({
          amount: authoritativeAmount,
          currency: "inr",
          metadata: { bookingId: dto.bookingId, bookingCode, userId },
        });
    const provider = demoMode ? "DEMO" : razorpayMode ? "RAZORPAY" : "STRIPE";

    // Only reuse an unpaid initial booking intent. Each reservation change is
    // its own payment row so every successful charge keeps its own invoice.
    let existing = isInitialPayment && booking.id ? await this.repo.findByBookingId(booking.id) : null;
    if (existing?.status === PaymentStatus.SUCCESS) existing = null;
    if (existing && existing.status !== PaymentStatus.PENDING) existing = null;
    if (existing && !isStaff && existing.userId !== userId) {
      throw new BadRequestException("Payment not found");
    }

    let payment;
    if (existing) {
      const existingMeta = (existing.metadata || {}) as Record<string, unknown>;
      payment = await this.repo.updatePaymentIntent(existing.id, {
        amount: authoritativeAmount,
        stripeIntentId: intent.id,
        provider,
        paymentMethod: dto.paymentMethod,
        status: PaymentStatus.PENDING,
        metadata: {
          ...existingMeta,
          invoiceSnapshot,
          paymentPurpose: invoiceSnapshot.kind,
          lastIntentId: intent.id,
          paymentMode: demoMode ? "DEMO" : provider,
        },
      });
    } else {
      payment = await this.repo.createPayment({
        bookingId: booking.id,
        bookingCode,
        amount: authoritativeAmount,
        currency: "INR",
        userId: booking.user_id || userId,
        stripeIntentId: intent.id,
        provider,
        metadata: {
          paymentMode: demoMode ? "DEMO" : provider,
          paymentPurpose: invoiceSnapshot.kind,
          invoiceSnapshot,
        },
      });
    }

    if (!intent.client_secret) throw new ServiceUnavailableException("Payment provider did not return a client secret");
    return {
      success: true,
      clientSecret: intent.client_secret,
      paymentId: payment.id,
      amount: payment.amount,
      currency: payment.currency,
      bookingCode: payment.bookingCode,
      demoMode,
      ...(razorpayMode && !demoMode ? { razorpayOrderId: razorpayOrder.id, razorpayKeyId: env.RAZORPAY_KEY_ID } : {}),
    };
  }

  async createRazorpayPaymentLink(
    bookingId: string,
    bookingCode: string,
    userId: string,
    role: string,
    authorization: string,
  ) {
    if (env.PAYMENT_MODE === "demo" || env.PAYMENT_PROVIDER !== "razorpay") {
      throw new BadRequestException("Razorpay Payment Links require Razorpay payment mode");
    }
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new ServiceUnavailableException("Razorpay is not configured");
    }

    let booking: any;
    try {
      booking = await this.fetchAuthorizedBooking(bookingId, authorization);
    } catch {
      throw new BadRequestException("Booking not found or not accessible");
    }
    if (!booking || booking.booking_code !== bookingCode) {
      throw new BadRequestException("Booking reference does not match");
    }
    const isStaff = isStaffRole(role);
    if (!isStaff && booking.user_id && booking.user_id !== userId) {
      throw new ForbiddenException("Not authorized to create a payment link for this booking");
    }
    if (booking.status !== "PENDING_PAYMENT" || booking.payment_policy === "PAY_AT_PROPERTY") {
      throw new BadRequestException("This booking is not eligible for an online payment link");
    }
    booking = await this.extendBookingHoldForPaymentLink(bookingId, authorization);

    const amount = Number(booking.total_price);
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) <= 0) throw new BadRequestException("Invalid booking amount");
    const bookingExpiry = Math.floor(new Date(booking.expires_at).getTime() / 1000);
    if (!Number.isFinite(bookingExpiry) || bookingExpiry <= Math.floor(Date.now() / 1000)) {
      throw new ConflictException("This room hold has expired. Please reserve the room again before requesting a payment link.");
    }

    const existing = await this.repo.findByBookingId(bookingId);
    if (existing && !isStaff && existing.userId !== userId) {
      throw new ForbiddenException("Not authorized to create a payment link for this booking");
    }
    if (existing?.status === PaymentStatus.SUCCESS) {
      throw new ConflictException("This booking has already been paid");
    }

    const customerName = `${booking.guest_first_name || ""} ${booking.guest_last_name || ""}`.trim();
    const rawPhone = String(booking.guest_phone || "").trim();
    const phoneDigits = rawPhone.replace(/\D/g, "");
    if (!phoneDigits || phoneDigits.length < 10 || phoneDigits.length > 15) {
      throw new BadRequestException("A valid guest mobile number is required to send a payment link");
    }
    const customerContact = rawPhone.startsWith("+")
      ? `+${phoneDigits}`
      : `+${phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits.replace(/^0/, "")}`;
    const referenceId = `stayease-${randomUUID().replace(/-/g, "").slice(0, 24)}`;
    let link: any;
    try {
      const response = await axios.post("https://api.razorpay.com/v1/payment_links", {
        amount: Math.round(amount * 100),
        currency: "INR",
        accept_partial: false,
        reference_id: referenceId,
        description: `StayEase reservation ${bookingCode}`.slice(0, 255),
        expire_by: bookingExpiry,
        customer: {
          ...(customerName ? { name: customerName } : {}),
          ...(booking.guest_email ? { email: booking.guest_email } : {}),
          contact: customerContact,
        },
        notify: { sms: true, email: false },
        reminder_enable: false,
        notes: { bookingId, bookingCode, userId },
      }, {
        auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET },
        timeout: 15000,
      });
      link = response.data;
    } catch (error: any) {
      throw new ServiceUnavailableException(
        error?.response?.data?.error?.description || "Could not create a Razorpay payment link",
      );
    }

    const metadata = {
      ...((existing?.metadata || {}) as Record<string, unknown>),
      paymentMode: "RAZORPAY_LINK",
      paymentLinkId: link.id,
      paymentLinkUrl: link.short_url,
      smsStatus: link.sms_status || (booking.guest_phone ? "pending" : "not_requested"),
    };
    const payment = existing
      ? await this.repo.updatePaymentIntent(existing.id, {
          amount,
          stripeIntentId: link.id,
          provider: "RAZORPAY_LINK",
          paymentMethod: "PAYMENT_LINK_SMS",
          status: PaymentStatus.PENDING,
          metadata,
        })
      : await this.repo.createPayment({
          bookingId,
          bookingCode,
          userId: booking.user_id || userId,
          amount,
          currency: "INR",
          stripeIntentId: link.id,
          provider: "RAZORPAY_LINK",
          metadata,
        });

    return {
      success: true,
      paymentId: payment.id,
      paymentLinkId: link.id,
      shortUrl: link.short_url,
      amount,
      currency: "INR",
      smsStatus: link.sms_status || "pending",
      expiresAt: new Date(booking.expires_at).toISOString(),
    };
  }

  async checkRazorpayPaymentLink(
    paymentId: string,
    paymentLinkId: string,
    userId: string,
    role: string,
    authorization: string,
  ) {
    const payment = await this.repo.findById(paymentId);
    if (!payment || payment.provider !== "RAZORPAY_LINK" || payment.stripeIntentId !== paymentLinkId) {
      throw new NotFoundException("Payment link not found");
    }
    const isStaff = isStaffRole(role);
    if (!isStaff && payment.userId !== userId) throw new NotFoundException("Payment link not found");
    if (payment.status === PaymentStatus.SUCCESS) {
      const metadata = (payment.metadata || {}) as Record<string, unknown>;
      return {
        success: true,
        paid: true,
        billNumber: canonicalBillNumber(metadata.billNumber || metadata.invoiceNumber, payment.id),
      };
    }

    let link: any;
    try {
      const response = await axios.get(
        `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(paymentLinkId)}`,
        { auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000 },
      );
      link = response.data;
    } catch {
      throw new ServiceUnavailableException("Could not check the payment link with Razorpay");
    }

    const capturedPayment = Array.isArray(link.payments)
      ? link.payments.find((item: any) => item?.status === "captured" && item?.amount === Math.round(payment.amount * 100))
      : undefined;
    if (link.id !== paymentLinkId || link.status !== "paid" || link.amount_paid !== Math.round(payment.amount * 100) || !capturedPayment?.payment_id) {
      return { success: true, paid: false, status: link.status || "created" };
    }

    const result = await this.confirmPayment({
      paymentId,
      razorpayPaymentLinkId: paymentLinkId,
    }, userId, role, authorization);
    return {
      success: true,
      paid: true,
      billNumber: result.billNumber,
    };
  }

  async confirmPayment(dto: ConfirmPaymentDto, userId: string, role: string, authorization: string) {
    let payment = null;
    if (dto.paymentId) {
      payment = await this.repo.findById(dto.paymentId);
    }
    if (!payment && dto.stripeIntentId) {
      payment = await this.repo.findByStripeIntentId(dto.stripeIntentId);
    }
    if (!payment && dto.razorpayOrderId) {
      payment = await this.repo.findByStripeIntentId(dto.razorpayOrderId);
    }
    if (!payment) {
      throw new BadRequestException("Payment record not found");
    }

    const isStaff = isStaffRole(role);
    if (!isStaff && payment.userId !== userId) {
      throw new BadRequestException("Payment record not found");
    }

    if (!payment.stripeIntentId) throw new ConflictException("Payment provider intent is missing");
    const demoMode = env.PAYMENT_MODE === "demo";
    let verifiedPaymentMethod: string | undefined;
    if (demoMode) {
      if (payment.provider !== "DEMO" || !payment.stripeIntentId.startsWith("demo_pi_")) {
        throw new ConflictException("This payment was not created in local demo mode");
      }
    } else {
      if (payment.provider === "DEMO") {
        throw new ConflictException("A local demo payment cannot be confirmed in Stripe mode");
      }
      if (payment.provider === "RAZORPAY_LINK") {
        if (!dto.razorpayPaymentLinkId || dto.razorpayPaymentLinkId !== payment.stripeIntentId || !env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
          throw new ConflictException("Razorpay payment link verification details are incomplete");
        }
        try {
          const response = await axios.get(
            `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(dto.razorpayPaymentLinkId)}`,
            { auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000 },
          );
          const link = response.data;
          const captured = Array.isArray(link.payments)
            ? link.payments.find((item: any) => item?.status === "captured" && item?.amount === Math.round(payment.amount * 100))
            : undefined;
          if (link.id !== payment.stripeIntentId || link.status !== "paid" || link.amount_paid !== Math.round(payment.amount * 100) || !captured?.payment_id) {
            throw new ConflictException("Razorpay payment link has not been fully paid");
          }
          verifiedPaymentMethod = typeof captured.method === "string" ? captured.method.toUpperCase() : "PAYMENT_LINK";
          (payment as any).razorpayPaymentId = captured.payment_id;
        } catch (error: any) {
          if (error instanceof ConflictException) throw error;
          throw new ServiceUnavailableException("Could not verify payment link with Razorpay");
        }
      } else if (payment.provider === "RAZORPAY") {
        if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !dto.razorpayPaymentId || !/^pay_[A-Za-z0-9]+$/.test(dto.razorpayPaymentId) || !/^[a-f0-9]{64}$/i.test(dto.razorpaySignature || "") || dto.razorpayOrderId !== payment.stripeIntentId) {
          throw new ConflictException("Razorpay payment verification details are incomplete");
        }
        const expected = createHmac("sha256", env.RAZORPAY_KEY_SECRET)
          .update(`${dto.razorpayOrderId}|${dto.razorpayPaymentId}`).digest();
        const supplied = Buffer.from(dto.razorpaySignature, "hex");
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
          throw new ConflictException("Razorpay payment signature is invalid");
        }
        try {
          const orderResponse = await axios.get(`https://api.razorpay.com/v1/orders/${encodeURIComponent(payment.stripeIntentId)}`, {
            auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000,
          });
          const order = orderResponse.data;
          if (order.id !== payment.stripeIntentId || order.amount !== Math.round(payment.amount * 100) || order.currency !== "INR") {
            throw new ConflictException("Razorpay order does not match the recorded payment amount");
          }
          let response = await axios.get(`https://api.razorpay.com/v1/payments/${encodeURIComponent(dto.razorpayPaymentId)}`, {
            auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000,
          });
          let verified = response.data;
          if (verified.status === "authorized") {
            response = await axios.post(`https://api.razorpay.com/v1/payments/${encodeURIComponent(dto.razorpayPaymentId)}/capture`, {
              amount: Math.round(payment.amount * 100), currency: "INR",
            }, { auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000 });
            verified = response.data;
          }
          if (verified.order_id !== payment.stripeIntentId || verified.status !== "captured" || verified.amount !== Math.round(payment.amount * 100) || verified.currency !== "INR") {
            throw new ConflictException("Razorpay payment is not captured for the expected amount");
          }
          verifiedPaymentMethod = typeof verified.method === "string" ? verified.method.toUpperCase() : undefined;
          (payment as any).razorpayPaymentId = dto.razorpayPaymentId;
        } catch (error: any) {
          if (error instanceof ConflictException) throw error;
          throw new ServiceUnavailableException("Could not verify payment with Razorpay");
        }
      } else {
      let stripeIntent;
      try {
        stripeIntent = await this.stripe.retrievePaymentIntent(payment.stripeIntentId);
      } catch {
        throw new ServiceUnavailableException("Could not verify payment with the payment provider");
      }
      if (
        stripeIntent.status !== "succeeded" ||
        stripeIntent.metadata.bookingId !== payment.bookingId ||
        (!isStaff && stripeIntent.metadata.userId !== userId)
      ) {
        throw new ConflictException("Payment has not been completed by the payment provider");
      }
      }
    }

    if (payment.status === PaymentStatus.SUCCESS) {
      const metadata = (payment.metadata || {}) as Record<string, unknown>;
      const normalizedPayment = withCanonicalBillNumber(payment);
      return {
        success: true,
        message: "Payment was already confirmed",
        payment: normalizedPayment,
        billNumber: canonicalBillNumber(metadata.billNumber || metadata.invoiceNumber, payment.id),
        receiptUrl: normalizedPayment.receiptUrl,
      };
    }

    let authoritativeBooking: any;
    try {
      authoritativeBooking = await this.fetchAuthorizedBooking(payment.bookingId, authorization);
    } catch {
      throw new ServiceUnavailableException("Could not verify booking record");
    }

    if (authoritativeBooking?.status === "PENDING_PAYMENT") {
      try {
        const confirmation = await axios.post(
          `${env.BOOKING_SERVICE_URL}/api/v1/bookings/${encodeURIComponent(payment.bookingId)}/confirm`,
          null,
          {
            headers: {
              Authorization: authorization,
              ...(env.INTERNAL_SERVICE_SECRET ? { "X-Internal-Service-Secret": env.INTERNAL_SERVICE_SECRET } : {}),
            },
            timeout: 15000,
          },
        );
        if (!confirmation.data?.success) throw new Error("Booking service did not confirm the reservation");
      } catch (error) {
        if (axios.isAxiosError(error)) {
          console.warn("[Payment Service] Booking confirmation request failed:", {
            code: error.code,
            status: error.response?.status,
            message: error.response?.data?.message || error.message,
          });
        }
        if (axios.isAxiosError(error)) {
          const status = error.response?.status;
          const responseMessage = typeof error.response?.data?.message === "string"
            ? error.response.data.message
            : undefined;
          if (status === 401) {
            throw new UnauthorizedException(responseMessage || "Booking confirmation requires a valid session");
          }
          if (status === 403) {
            throw new ForbiddenException(responseMessage || "Not authorized to confirm this booking");
          }
          if (status === 404) {
            throw new NotFoundException(responseMessage || "Booking not found or not accessible");
          }
          if (status === 400 || status === 409) {
            throw new ConflictException(responseMessage || "The room hold expired. Please book the room again.");
          }
        }
        throw new ServiceUnavailableException("Could not confirm the room hold. Payment was not finalized.");
      }
    }

    const year = new Date().getFullYear();
    let hotelShort = "";
    if (payment.bookingCode && payment.bookingCode.includes("/")) {
      hotelShort = payment.bookingCode.split("/")[0];
    } else if (authoritativeBooking?.hotel_name) {
      const words = String(authoritativeBooking.hotel_name).trim().split(/[\s-_]+/);
      hotelShort = words.length > 1 ? words.map((w: string) => w[0]).join("").toUpperCase().slice(0, 4) : String(authoritativeBooking.hotel_name).slice(0, 3).toUpperCase();
    }
    if (!hotelShort) {
      hotelShort = "HTL";
    }

    const sequence = await this.repo.nextInvoiceSequence(year);
    const seq = String(sequence).padStart(4, "0");
    const billNumber = `${hotelShort}/BILL/${year}/${seq}`;
    const txnId = (payment as any).razorpayPaymentId || (payment.provider === "STRIPE" ? payment.stripeIntentId : undefined) || `${demoMode ? "DEMO" : "TXN"}-${payment.id.toUpperCase()}`;

    const guestFullName = `${authoritativeBooking?.guest_first_name || ""} ${authoritativeBooking?.guest_last_name || ""}`.trim() || "Guest";
    const paymentMetadata = (payment.metadata || {}) as Record<string, any>;
    const invoiceSnapshot = paymentMetadata.invoiceSnapshot || {};
    const totalNights = Math.max(1, Number(invoiceSnapshot.totalNights ?? authoritativeBooking?.total_nights) || 1);
    const roomCount = Math.max(1, Number(invoiceSnapshot.roomCount ?? authoritativeBooking?.room_count) || 1);
    const taxesAndFees = Number(invoiceSnapshot.taxesAndFees ?? authoritativeBooking?.taxes_and_fees) || 0;
    const totalAmount = Number(payment.amount);
    const subtotal = Math.max(0, Number(invoiceSnapshot.subtotal ?? Math.round((totalAmount - taxesAndFees) * 100) / 100));

    const metadata: Record<string, unknown> = {
      ...paymentMetadata,
      billNumber,
      invoiceNumber: billNumber,
      invoiceKind: invoiceSnapshot.kind,
      invoiceDate: new Date().toISOString(),
      transactionId: txnId,
      paymentMethod: verifiedPaymentMethod || dto.paymentMethod || payment.paymentMethod || "Credit / Debit card",
      hotelShortCode: hotelShort,
      hotelName: authoritativeBooking?.hotel_name || "StayEase Luxury Hotel",
      roomTypeName: authoritativeBooking?.room_type_name || "Standard Room",
      guestName: guestFullName,
      guestEmail: authoritativeBooking?.guest_email || "",
      guestPhone: authoritativeBooking?.guest_phone || "",
      checkInDate: invoiceSnapshot.checkInDate || authoritativeBooking?.check_in_date || "",
      checkOutDate: invoiceSnapshot.checkOutDate || authoritativeBooking?.check_out_date || "",
      totalNights,
      roomCount,
      subtotal,
      taxesAndFees,
      totalAmount,
      bookingTotalAfterPayment: Number(invoiceSnapshot.bookingTotalAfterPayment ?? authoritativeBooking?.total_price ?? totalAmount),
      status: "PAID",
      paymentMode: demoMode ? "DEMO" : payment.provider,
      ...(payment.provider === "RAZORPAY" || payment.provider === "RAZORPAY_LINK" ? { razorpayPaymentId: (payment as any).razorpayPaymentId } : {}),
    };

    const receiptUrl = `/booking/bill?code=${encodeURIComponent(payment.bookingCode)}&invoice=${encodeURIComponent(billNumber)}`;

    const updatedPayment = await this.repo.updateStatus(payment.id, {
      status: PaymentStatus.SUCCESS,
      amount: payment.amount,
      paymentMethod: verifiedPaymentMethod || dto.paymentMethod || payment.paymentMethod || "Credit / Debit card",
      receiptUrl,
      metadata,
    });

    try {
      await this.rabbitmq.publish("payment.succeeded", {
        event_type: "payment.succeeded",
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingCode: payment.bookingCode,
        billNumber,
        amount: payment.amount,
        currency: payment.currency,
        userId: payment.userId,
        guest_email: authoritativeBooking?.guest_email || "",
        guest_name: guestFullName,
        hotel_name: authoritativeBooking?.hotel_name || "StayEase Luxury Hotel",
        totalAmount,
        receiptUrl: `${env.FRONTEND_URL}${receiptUrl}`,
        invoiceDate: metadata.invoiceDate,
        invoiceKind: metadata.invoiceKind,
        paymentMode: metadata.paymentMode,
        transactionId: metadata.transactionId,
        paymentMethod: metadata.paymentMethod,
        guestPhone: metadata.guestPhone,
        roomTypeName: metadata.roomTypeName,
        checkInDate: metadata.checkInDate,
        checkOutDate: metadata.checkOutDate,
        totalNights: metadata.totalNights,
        roomCount: metadata.roomCount,
        roomPricePerNight: authoritativeBooking?.room_price_per_night,
        subtotal: metadata.subtotal,
        taxesAndFees: metadata.taxesAndFees,
      });
    } catch (e: any) {
      console.warn("[Payment Service] RabbitMQ publish skipped:", e.message);
    }

    return {
      success: true,
      message: demoMode
        ? "Local demo payment marked as paid. No money was transferred."
        : "Payment confirmed successfully",
      payment: updatedPayment,
      billNumber,
      receiptUrl,
      demoMode,
    };
  }

  async processRefund(dto: RefundDto, userId: string, role: string, authorization: string) {
    const payment = await this.repo.findById(dto.paymentId);
    if (!payment) throw new NotFoundException("Payment record not found");
    await this.assertHotelHeadBookingAccess(payment.bookingId, role, authorization);
    if (!isStaffRole(role) && payment.userId !== userId) {
      throw new ForbiddenException("Not authorized to refund this payment");
    }
    if (payment.status !== PaymentStatus.SUCCESS) {
      throw new BadRequestException("Only confirmed payments can be refunded");
    }
    const previouslyRefunded = (payment.refunds || [])
      .filter((refund) => ["PENDING", "SUCCESS"].includes(refund.status))
      .reduce((total, refund) => total + Number(refund.amount || 0), 0);
    const remainingRefundable = Math.max(0, Math.round((payment.amount - previouslyRefunded) * 100) / 100);
    const refundAmount = dto.amount ?? remainingRefundable;
    if (!Number.isFinite(refundAmount) || refundAmount <= 0 || Math.round(refundAmount * 100) !== refundAmount * 100 || refundAmount > remainingRefundable) {
      throw new BadRequestException("Refund amount exceeds the remaining payment amount");
    }
    let providerRefundId: string | null = null;
    if (payment.provider === "RAZORPAY" || payment.provider === "RAZORPAY_LINK") {
      const metadata = (payment.metadata || {}) as Record<string, unknown>;
      const razorpayPaymentId = metadata.razorpayPaymentId;
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || typeof razorpayPaymentId !== "string" || !/^pay_[A-Za-z0-9]+$/.test(razorpayPaymentId)) {
        throw new ConflictException("Razorpay payment reference is unavailable for refund");
      }
      try {
        const response = await axios.post(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpayPaymentId)}/refund`,
          { amount: Math.round(refundAmount * 100), notes: { reason: (dto.reason || "Customer refund request").slice(0, 256) } },
          { auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000 },
        );
        if (response.data?.status !== "processed" && response.data?.status !== "pending") {
          throw new Error("Razorpay did not accept the refund");
        }
        providerRefundId = response.data.id;
      } catch {
        throw new ServiceUnavailableException("Could not create the refund with Razorpay");
      }
    } else if (payment.provider === "STRIPE") {
      if (!payment.stripeIntentId) throw new ConflictException("Stripe payment reference is unavailable for refund");
      try {
        const result = await this.stripe.createRefund({ paymentIntentId: payment.stripeIntentId, amount: refundAmount, reason: "requested_by_customer" });
        providerRefundId = result.id;
      } catch {
        throw new ServiceUnavailableException("Could not create the refund with Stripe");
      }
    }
    const refund = await this.repo.createRefund({
      paymentId: dto.paymentId,
      amount: refundAmount,
      reason: dto.reason || "Customer refund request",
      stripeRefundId: providerRefundId,
    });

    const isFullRefund = refundAmount + previouslyRefunded >= payment.amount;
    const newStatus = isFullRefund ? PaymentStatus.REFUNDED : PaymentStatus.SUCCESS;
    const meta = (payment.metadata || {}) as Record<string, unknown>;
    const history = Array.isArray(meta.refundHistory) ? [...meta.refundHistory] : [];
    history.push({
      amount: refundAmount,
      reason: dto.reason,
      date: new Date().toISOString(),
    });

    await this.repo.updateStatus(dto.paymentId, {
      status: newStatus,
      metadata: {
        ...meta,
        refundHistory: history,
        lastRefundAmount: refundAmount,
      },
    });

    return { success: true, message: "Refund processed successfully", refund };
  }

  async getByBookingId(bookingId: string, userId: string, role: string, authorization: string) {
    await this.assertHotelHeadBookingAccess(bookingId, role, authorization);
    const payment = await this.repo.findByBookingId(bookingId);
    if (!payment) return null;
    if (!isStaffRole(role) && payment.userId !== userId) {
      throw new ForbiddenException("Not authorized to access this payment");
    }
    return payment;
  }

  async getByBookingCode(bookingCode: string, userId: string, role: string, authorization: string, invoiceNumber?: string) {
    if (role === "HOTEL_HEAD") {
      try {
        await this.fetchAuthorizedBookingByCode(bookingCode, authorization);
      } catch {
        throw new ForbiddenException("Not authorized to access this hotel's payment");
      }
    }
    const records = await this.repo.findManyByBookingCode(bookingCode);
    const payment = invoiceNumber
      ? records.find((record) => {
          const metadata = (record.metadata || {}) as Record<string, unknown>;
          const storedNumber = typeof metadata.billNumber === "string" ? metadata.billNumber : metadata.invoiceNumber;
          return storedNumber === invoiceNumber || canonicalBillNumber(storedNumber, record.id) === invoiceNumber;
        }) || null
      : records.find((record) => record.status === PaymentStatus.SUCCESS) || records[0] || null;
    if (!payment) return null;
    if (!isStaffRole(role) && payment.userId !== userId) {
      throw new ForbiddenException("Not authorized to access this payment");
    }
    return withCanonicalBillNumber(payment);
  }

  async getPaymentHistoryByBookingId(bookingId: string, userId: string, role: string, authorization: string) {
    await this.assertHotelHeadBookingAccess(bookingId, role, authorization);
    const records = await this.repo.findManyByBookingId(bookingId);
    if (!isStaffRole(role)) {
      let booking: any;
      try { booking = await this.fetchAuthorizedBooking(bookingId, authorization); }
      catch { throw new NotFoundException("Booking payment history not found"); }
      if (booking?.user_id !== userId || records.some((record) => record.userId && record.userId !== userId)) {
        throw new NotFoundException("Booking payment history not found");
      }
    }
    return records
      .filter((record) => {
        const metadata = (record.metadata || {}) as Record<string, unknown>;
        return Boolean(metadata.billNumber || metadata.invoiceNumber);
      })
      .map((record) => {
        const normalized = withCanonicalBillNumber(record);
        const metadata = (normalized.metadata || {}) as Record<string, any>;
        return { ...normalized, amount: Number(metadata.totalAmount ?? normalized.amount) };
      });
  }

  async getAdminPayments(hotelId?: string, authorization?: string) {
    const payments = (await this.repo.findAll()).map(withCanonicalBillNumber);
    if (!hotelId) return payments;
    if (!authorization) throw new UnauthorizedException("Authenticated session is required");

    let bookings: Array<{ id?: string; booking_code?: string }> = [];
    try {
      const response = await axios.get(`${env.BOOKING_SERVICE_URL}/api/v1/bookings/admin`, {
        headers: {
          Authorization: authorization,
          ...(env.INTERNAL_SERVICE_SECRET ? { "X-Internal-Service-Secret": env.INTERNAL_SERVICE_SECRET } : {}),
        },
        timeout: 5000,
      });
      bookings = response.data?.data?.bookings || response.data?.bookings || [];
    } catch {
      throw new ServiceUnavailableException("Could not verify hotel-scoped reservations for payments");
    }

    const bookingReferences = new Set(
      bookings.flatMap((booking) => [booking.id, booking.booking_code]).filter((value): value is string => Boolean(value)),
    );
    return payments.filter((payment) =>
      bookingReferences.has(payment.bookingId) ||
      bookingReferences.has(payment.bookingCode) ||
      payment.metadata?.hotelId === hotelId,
    );
  }
}
