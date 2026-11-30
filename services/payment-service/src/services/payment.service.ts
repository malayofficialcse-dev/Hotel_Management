import { Injectable, BadRequestException, ConflictException, Inject, ServiceUnavailableException } from "@nestjs/common";
import { PaymentRepository } from "../repository/payment.repository.js";
import { CreatePaymentIntentDto, ConfirmPaymentDto, RefundDto } from "../models/payment.dto.js";
import { PaymentStatus } from "../models/payment.entity.js";
import { RabbitMQService } from "./rabbitmq.service.js";
import { StripeService } from "./stripe.service.js";
import { env } from "../config/env.js";
import axios from "axios";

@Injectable()
export class PaymentService {
  constructor(
    @Inject(PaymentRepository) private readonly repo: PaymentRepository,
    @Inject(RabbitMQService) private readonly rabbitmq: RabbitMQService,
    @Inject(StripeService) private readonly stripe: StripeService,
  ) { }

  async createIntent(dto: CreatePaymentIntentDto, userId: string, authorization: string) {
    let booking: any;
    try {
      const response = await axios.get(`${env.BOOKING_SERVICE_URL}/api/v1/bookings/${encodeURIComponent(dto.bookingId)}`, {
        headers: { Authorization: authorization }, timeout: 5000,
      });
      booking = response.data?.data;
    } catch {
      throw new BadRequestException("Booking not found or not accessible");
    }
    const amount = Number(booking?.total_price);
    if (!booking || !Number.isFinite(amount) || amount <= 0 || booking.status !== "PENDING_PAYMENT") {
      throw new BadRequestException("Booking is not eligible for payment");
    }
    const bookingCode = String(booking.booking_code || "");
    const intent = await this.stripe.createPaymentIntent({
      amount,
      currency: "inr",
      metadata: { bookingId: dto.bookingId, bookingCode, userId },
    });

    let existing = null;
    if (dto.bookingId) {
      existing = await this.repo.findByBookingId(dto.bookingId);
    }
    if (!existing && bookingCode) {
      existing = await this.repo.findByBookingCode(bookingCode);
    }
    if (existing && existing.userId !== userId) throw new BadRequestException("Payment not found");

    let payment;
    if (existing) {
      const existingMeta = (existing.metadata || {}) as Record<string, unknown>;
      const history = Array.isArray(existingMeta.paymentHistory) ? [...existingMeta.paymentHistory] : [];
      if (existing.status === PaymentStatus.SUCCESS) {
        history.push({
          amount: existing.amount,
          billNumber: existingMeta.billNumber,
          transactionId: existingMeta.transactionId,
          date: existing.updatedAt || new Date().toISOString(),
          paymentMethod: existing.paymentMethod,
        });
      }

      payment = await this.repo.updatePaymentIntent(existing.id, {
        amount,
        stripeIntentId: intent.id,
        paymentMethod: dto.paymentMethod,
        status: PaymentStatus.PENDING,
        metadata: {
          ...existingMeta,
          paymentHistory: history,
          lastIntentId: intent.id,
        },
      });
    } else {
      payment = await this.repo.createPayment({
        bookingId: dto.bookingId,
        bookingCode,
        amount,
        currency: "INR",
        userId,
        stripeIntentId: intent.id,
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
    };
  }

  async confirmPayment(dto: ConfirmPaymentDto, userId: string, authorization: string) {
    let payment = null;
    if (dto.paymentId) {
      payment = await this.repo.findById(dto.paymentId);
    }
    if (!payment && dto.stripeIntentId) {
      payment = await this.repo.findByStripeIntentId(dto.stripeIntentId);
    }
    if (!payment) {
      throw new BadRequestException("Payment record not found");
    }
    if (payment.userId !== userId) throw new BadRequestException("Payment record not found");

    if (!payment.stripeIntentId) throw new ConflictException("Payment provider intent is missing");
    let stripeIntent;
    try {
      stripeIntent = await this.stripe.retrievePaymentIntent(payment.stripeIntentId);
    } catch {
      throw new ServiceUnavailableException("Could not verify payment with the payment provider");
    }
    if (stripeIntent.status !== "succeeded" || stripeIntent.metadata.bookingId !== payment.bookingId || stripeIntent.metadata.userId !== userId) {
      throw new ConflictException("Payment has not been completed by the payment provider");
    }

    if (payment.status === PaymentStatus.SUCCESS) {
      const metadata = (payment.metadata || {}) as Record<string, unknown>;
      return {
        success: true,
        message: "Payment was already confirmed",
        payment,
        billNumber: typeof metadata.billNumber === "string" ? metadata.billNumber : undefined,
        receiptUrl: payment.receiptUrl,
      };
    }

    // Inventory is authoritative in Booking Service. Confirm its live hold
    // before recording payment success so expired holds cannot be charged.
    try {
      const confirmation = await axios.post(`${env.BOOKING_SERVICE_URL}/api/v1/bookings/${payment.bookingId}/confirm`, null, { headers: { Authorization: authorization }, timeout: 5000 });
      if (!confirmation.data?.success) throw new Error("Booking service did not confirm the reservation");
    } catch (error) {
      if (axios.isAxiosError(error) && (error.response?.status === 400 || error.response?.status === 409)) {
        const message = typeof error.response.data?.message === "string" ? error.response.data.message : "The room hold expired. Please book the room again.";
        throw new ConflictException(message);
      }
      throw new ServiceUnavailableException("Could not confirm the room hold. Payment was not finalized.");
    }

    const year = new Date().getFullYear();
    let hotelShort = dto.hotelShortCode || "";
    if (!hotelShort && payment.bookingCode) {
      const parts = payment.bookingCode.split("/");
      if (parts.length > 1) {
        hotelShort = parts[0];
      }
    }
    if (!hotelShort && dto.hotelName) {
      const words = dto.hotelName.trim().split(/[\s-_]+/);
      hotelShort = words.length > 1 ? words.map(w => w[0]).join("").toUpperCase().slice(0, 4) : dto.hotelName.slice(0, 3).toUpperCase();
    }
    if (!hotelShort) {
      hotelShort = "HTL";
    }

    const count = await this.repo.countConfirmedInYear(year);
    const seq = String(count + 1).padStart(4, "0");
    const billNumber = `${hotelShort}/BILL/${year}/${seq}`;
    const txnId = `TXN-${year}-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const metadata: Record<string, unknown> = {
      billNumber,
      invoiceNumber: billNumber,
      invoiceDate: new Date().toISOString(),
      transactionId: txnId,
      paymentMethod: dto.paymentMethod || "Credit / Debit card",
      hotelShortCode: hotelShort,
      hotelName: dto.hotelName || "StayEase Luxury Hotel",
      roomTypeName: dto.roomTypeName || "Standard Room",
      guestName: dto.guestName || "Guest",
      guestEmail: dto.guestEmail || "",
      guestPhone: dto.guestPhone || "",
      checkInDate: dto.checkInDate || "",
      checkOutDate: dto.checkOutDate || "",
      totalNights: Math.max(1, Number(dto.totalNights) || 1),
      roomCount: Math.max(1, Number(dto.roomCount) || 1),
      subtotal: payment.amount,
      taxesAndFees: 0,
      totalAmount: payment.amount,
      status: "PAID",
    };

    const receiptUrl = `/booking/bill?code=${encodeURIComponent(payment.bookingCode)}&invoice=${encodeURIComponent(billNumber)}`;

    const updatedPayment = await this.repo.updateStatus(payment.id, {
      status: PaymentStatus.SUCCESS,
      amount: payment.amount,
      paymentMethod: dto.paymentMethod || "Credit / Debit card",
      receiptUrl,
      metadata,
    });

    // Publish payment.succeeded event to RabbitMQ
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
      });
    } catch (e: any) {
      console.warn("⚠️ [Payment Service] RabbitMQ publish skipped:", e.message);
    }

    return {
      success: true,
      message: "Payment confirmed successfully",
      payment: updatedPayment,
      billNumber,
      receiptUrl,
    };
  }

  async processRefund(dto: RefundDto) {
    const payment = await this.repo.findById(dto.paymentId);
    if (!payment) throw new BadRequestException("Payment record not found");
    if (dto.amount !== undefined && dto.amount > payment.amount) throw new BadRequestException("Refund amount exceeds the remaining payment amount");
    const refund = await this.repo.createRefund({
      paymentId: dto.paymentId,
      amount: dto.amount || 0,
      reason: dto.reason || "Customer refund request",
    });

    const isFullRefund = !payment || !dto.amount || dto.amount >= payment.amount;
    const newStatus = isFullRefund ? PaymentStatus.REFUNDED : PaymentStatus.SUCCESS;
    const meta = (payment?.metadata || {}) as Record<string, unknown>;
    const history = Array.isArray(meta.refundHistory) ? [...meta.refundHistory] : [];
    history.push({
      amount: dto.amount,
      reason: dto.reason,
      date: new Date().toISOString(),
    });

    const remainingAmount = payment ? Math.max(0, payment.amount - (dto.amount || 0)) : undefined;

    await this.repo.updateStatus(dto.paymentId, {
      status: newStatus,
      amount: remainingAmount,
      metadata: {
        ...meta,
        refundHistory: history,
        lastRefundAmount: dto.amount,
      },
    });

    return { success: true, message: "Refund processed successfully", refund };
  }

  async getByBookingId(bookingId: string) {
    return this.repo.findByBookingId(bookingId);
  }

  async getByBookingCode(bookingCode: string) {
    return this.repo.findByBookingCode(bookingCode);
  }

  async getAdminPayments() {
    return this.repo.findAll();
  }
}

