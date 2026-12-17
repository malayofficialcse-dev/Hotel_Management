import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import axios from "axios";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import { PaymentRepository } from "../repository/payment.repository.js";
import { StripeService } from "./stripe.service.js";
import { RabbitMQService } from "./rabbitmq.service.js";

type RestaurantOrder = {
  id: string;
  order_code: string;
  reservation_id: string;
  user_id?: string | null;
  total: number | string;
  status: string;
  guest_email?: string;
  guest_name?: string;
  guest_phone?: string;
  restaurant_name?: string;
  paid_at?: string | null;
  items: Array<{ name: string; quantity: number; lineTotal: number }>;
  restaurant_id: string;
  hotel_id: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isStaffRole(role: string): boolean {
  return ["ADMIN", "SUPER_ADMIN", "HOTEL_HEAD", "HOTEL_MANAGER", "MANAGER", "FRONT_DESK", "HOTEL_STAFF", "STAFF", "RESTAURANT_MANAGER", "RESTAURANT_STAFF"].includes(role);
}

type RestaurantOrderPaymentDetails = {
  id: string;
  order_code: string;
  hotel_id: string;
  hotel_name?: string;
  restaurant_id?: string;
  restaurant_name?: string;
  reservation_code?: string;
  table_number?: string;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string;
  order_status?: string;
  status?: string;
  total?: number | string;
  paid_at?: Date | string | null;
  items?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

@Injectable()
export class RestaurantPaymentService {
  constructor(
    @Inject(PaymentRepository) private readonly repo: PaymentRepository,
    @Inject(StripeService) private readonly stripe: StripeService,
    @Inject(RabbitMQService) private readonly rabbitmq: RabbitMQService,
  ) {}

  private async getOrder(orderId: string, authorization: string): Promise<RestaurantOrder> {
    try {
      const response = await axios.get(
        `${env.BOOKING_SERVICE_URL}/api/v1/bookings/restaurant-dining/orders/${encodeURIComponent(orderId)}`,
        { headers: { Authorization: authorization }, timeout: 5000 },
      );
      return response.data?.data as RestaurantOrder;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 404) throw new NotFoundException("Restaurant order not found or not accessible");
        if (status === 409) throw new ConflictException(error.response?.data?.message || "Restaurant order is not eligible for payment");
      }
      throw new ServiceUnavailableException("Could not verify the restaurant order");
    }
  }

  async createIntent(
    orderId: string,
    userId: string,
    role: string,
    authorization: string,
    paymentMethod?: string,
  ) {
    if (!UUID_PATTERN.test(orderId)) throw new BadRequestException("Invalid restaurant order ID");
    const order = await this.getOrder(orderId, authorization);
    if (!isStaffRole(role) && order.user_id !== userId) {
      throw new ForbiddenException("Not authorized to pay for this restaurant order");
    }
    if (order.status !== "SERVED") {
      throw new ConflictException("Payment is available after the restaurant serves the order");
    }
    const amount = Number(order.total);
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException("Invalid restaurant order total");

    const existing = await this.repo.restaurantPayment.findUnique({ where: { orderId } });
    if (existing?.status === "SUCCESS") throw new ConflictException("Restaurant order has already been paid");

    const demoMode = env.PAYMENT_MODE === "demo";
    const razorpayMode = env.PAYMENT_PROVIDER === "razorpay";
    let razorpayOrder: any;
    if (razorpayMode && !demoMode) {
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
        throw new ServiceUnavailableException("Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.");
      }
      try {
        const response = await axios.post("https://api.razorpay.com/v1/orders", {
          amount: Math.round(amount * 100),
          currency: "INR",
          receipt: `FO-${order.order_code}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40),
          notes: {
            restaurantOrderId: order.id,
            orderCode: order.order_code,
            userId: order.user_id || userId,
            paymentPurpose: "RESTAURANT_ORDER",
          },
        }, { auth: { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET }, timeout: 15000 });
        razorpayOrder = response.data;
      } catch {
        throw new ServiceUnavailableException("Could not create a Razorpay order for this restaurant payment");
      }
    }
    const intent = demoMode
      ? { id: `demo_pi_${randomUUID()}`, client_secret: `demo_secret_${randomUUID()}` }
      : razorpayMode
        ? { id: razorpayOrder.id, client_secret: "razorpay" }
        : await this.stripe.createPaymentIntent({
          amount,
          currency: "inr",
          metadata: {
            restaurantOrderId: order.id,
            orderCode: order.order_code,
            userId,
            paymentPurpose: "RESTAURANT_ORDER",
          },
        });
    if (!intent.client_secret) throw new ServiceUnavailableException("Payment provider did not return a client secret");
    const provider = demoMode ? "DEMO" : razorpayMode ? "RAZORPAY" : "STRIPE";
    const payment = existing
      ? await this.repo.restaurantPayment.update({
          where: { id: existing.id },
          data: {
            amount,
            stripeIntentId: intent.id,
            provider,
            status: "PENDING",
            paymentMethod: paymentMethod || null,
            metadata: { paymentMode: demoMode ? "DEMO" : provider },
          },
        })
      : await this.repo.restaurantPayment.create({
          data: {
            orderId,
            orderCode: order.order_code,
            userId: order.user_id || userId,
            amount,
            currency: "INR",
            provider,
            stripeIntentId: intent.id,
            paymentMethod: paymentMethod || null,
            status: "PENDING",
            metadata: { paymentMode: demoMode ? "DEMO" : provider },
          },
        });
    return {
      success: true,
      clientSecret: intent.client_secret,
      paymentId: payment.id,
      amount: payment.amount,
      currency: payment.currency,
      orderCode: payment.orderCode,
      demoMode,
      provider,
      ...(razorpayMode && !demoMode ? { razorpayOrderId: razorpayOrder.id, razorpayKeyId: env.RAZORPAY_KEY_ID } : {}),
    };
  }

  async confirmPayment(
    paymentId: string,
    stripeIntentId: string | undefined,
    paymentMethod: string | undefined,
    userId: string,
    role: string,
    authorization: string,
    razorpayProof: { orderId?: string; paymentId?: string; signature?: string } = {},
  ) {
    if (paymentId && !UUID_PATTERN.test(paymentId)) throw new BadRequestException("Invalid restaurant payment ID");
    let payment = paymentId
      ? await this.repo.restaurantPayment.findUnique({ where: { id: paymentId } })
      : null;
    if (!payment && stripeIntentId) {
      payment = await this.repo.restaurantPayment.findUnique({ where: { stripeIntentId } });
    }
    if (!payment) throw new NotFoundException("Restaurant payment record not found");
    const isStaff = isStaffRole(role);
    if (!isStaff && payment.userId !== userId) throw new NotFoundException("Restaurant payment record not found");
    if (!payment.stripeIntentId) throw new ConflictException("Payment provider intent is missing");
    if (payment.status === "SUCCESS") {
      return {
        success: true,
        message: "Restaurant order payment was already confirmed",
        payment,
        receiptUrl: payment.receiptUrl,
      };
    }

    const demoMode = env.PAYMENT_MODE === "demo";
    let providerTransactionId: string | undefined;
    if (demoMode) {
      if (payment.provider !== "DEMO" || !payment.stripeIntentId.startsWith("demo_pi_")) {
        throw new ConflictException("This payment was not created in local demo mode");
      }
    } else if (payment.provider === "RAZORPAY") {
      const orderId = razorpayProof.orderId;
      const razorpayPaymentId = razorpayProof.paymentId;
      const signature = razorpayProof.signature;
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET ||
          !orderId || orderId !== payment.stripeIntentId || !/^order_[A-Za-z0-9]+$/.test(orderId) ||
          !razorpayPaymentId || !/^pay_[A-Za-z0-9]+$/.test(razorpayPaymentId) ||
          !signature || !/^[a-f0-9]{64}$/i.test(signature)) {
        throw new ConflictException("Razorpay verification details are incomplete");
      }
      const expected = createHmac("sha256", env.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${razorpayPaymentId}`).digest();
      const supplied = Buffer.from(signature, "hex");
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        throw new ConflictException("Razorpay payment signature is invalid");
      }
      try {
        const auth = { username: env.RAZORPAY_KEY_ID, password: env.RAZORPAY_KEY_SECRET };
        const orderResponse = await axios.get(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, { auth, timeout: 15000 });
        const providerOrder = orderResponse.data;
        if (providerOrder.id !== orderId || providerOrder.amount !== Math.round(Number(payment.amount) * 100) || providerOrder.currency !== "INR") {
          throw new ConflictException("Razorpay order does not match the restaurant order total");
        }
        let paymentResponse = await axios.get(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpayPaymentId)}`, { auth, timeout: 15000 });
        let verified = paymentResponse.data;
        if (verified.status === "authorized") {
          paymentResponse = await axios.post(
            `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpayPaymentId)}/capture`,
            { amount: Math.round(Number(payment.amount) * 100), currency: "INR" },
            { auth, timeout: 15000 },
          );
          verified = paymentResponse.data;
        }
        if (verified.id !== razorpayPaymentId || verified.order_id !== orderId || verified.status !== "captured" ||
            verified.amount !== Math.round(Number(payment.amount) * 100) || verified.currency !== "INR") {
          throw new ConflictException("Razorpay payment is not captured for the expected amount");
        }
        paymentMethod = typeof verified.method === "string" ? verified.method.toUpperCase() : "RAZORPAY";
        providerTransactionId = razorpayPaymentId;
      } catch (error) {
        if (error instanceof ConflictException) throw error;
        throw new ServiceUnavailableException("Could not verify payment with Razorpay");
      }
    } else if (payment.provider === "STRIPE") {
      let intent;
      try {
        intent = await this.stripe.retrievePaymentIntent(payment.stripeIntentId);
      } catch {
        throw new ServiceUnavailableException("Could not verify payment with the payment provider");
      }
      if (
        intent.status !== "succeeded" ||
        intent.metadata.restaurantOrderId !== payment.orderId ||
        (!isStaff && intent.metadata.userId !== userId)
      ) {
        throw new ConflictException("Payment has not been completed by the payment provider");
      }
      providerTransactionId = intent.id;

    } else {
      throw new ConflictException("Payment provider does not match the configured restaurant checkout");
    }

    const order = await this.getOrder(payment.orderId, authorization);
    if (Number(order.total) !== Number(payment.amount) || order.order_code !== payment.orderCode) {
      throw new ConflictException("The restaurant order total changed; payment was not finalized");
    }
    if (!["SERVED", "COMPLETED"].includes(order.status) || (order.status === "COMPLETED" && !order.paid_at)) {
      throw new ConflictException("Payment is only available after the restaurant serves the order");
    }
    if (!order.paid_at) {
      try {
        await axios.post(
          `${env.BOOKING_SERVICE_URL}/api/v1/bookings/restaurant-dining/orders/${encodeURIComponent(payment.orderId)}/paid`,
          {},
          {
            headers: {
              Authorization: authorization,
              ...(env.INTERNAL_SERVICE_SECRET ? { "X-Internal-Service-Secret": env.INTERNAL_SERVICE_SECRET } : {}),
            },
            timeout: 5000,
          },
        );
      } catch {
        throw new ServiceUnavailableException("Could not finalize the paid restaurant order");
      }
    }

    const billNumber = `DINING-${new Date().getFullYear()}-${payment.orderCode.slice(-6)}`;
    const receiptUrl = `/restaurants/reservations/${encodeURIComponent(order.reservation_id)}?paid=${encodeURIComponent(payment.orderCode)}`;
    const transactionId = providerTransactionId || `${demoMode ? "DEMO" : "TXN"}-${Date.now().toString(36).toUpperCase()}`;
    const settledPaymentMethod = paymentMethod || payment.paymentMethod || "Online payment";
    const updated = await this.repo.restaurantPayment.update({
      where: { id: payment.id },
      data: {
        status: "SUCCESS",
        paymentMethod: settledPaymentMethod,
        receiptUrl,
        metadata: {
          ...((payment.metadata as Record<string, unknown> | null) || {}),
          billNumber,
          transactionId,
          ...(providerTransactionId ? { providerPaymentId: providerTransactionId } : {}),
          orderCode: payment.orderCode,
          restaurantOrderId: payment.orderId,
          paymentMode: demoMode ? "DEMO" : payment.provider,
        },
      },
    });
    await this.rabbitmq.publish("restaurant.bill.paid", {
      event_type: "restaurant.bill.paid",
      guest_email: order.guest_email || "",
      guest_name: order.guest_name || "Guest",
      guestPhone: order.guest_phone || "",
      restaurant_name: order.restaurant_name || "Restaurant",
      orderCode: payment.orderCode,
      billNumber,
      amount: Number(payment.amount),
      currency: payment.currency,
      transactionId,
      paymentMethod: settledPaymentMethod,
      paidAt: new Date().toISOString(),
      items: order.items,
      receiptUrl: `${env.FRONTEND_URL}${receiptUrl}`,
    });
    return {
      success: true,
      message: demoMode ? "Local demo payment marked as paid. No money was transferred." : "Restaurant order paid successfully",
      payment: updated,
      billNumber,
      receiptUrl,
      demoMode,
    };
  }

  async getOrderBill(orderId: string, userId: string, role: string, authorization: string) {
    if (!UUID_PATTERN.test(orderId)) throw new BadRequestException("Invalid restaurant order ID");
    const order = await this.getOrder(orderId, authorization);
    if (!isStaffRole(role) && order.user_id !== userId) {
      throw new NotFoundException("Restaurant order bill not found");
    }

    const payment = await this.repo.restaurantPayment.findUnique({ where: { orderId } });
    if (!payment || payment.status !== "SUCCESS" || !order.paid_at) {
      throw new NotFoundException("Paid restaurant order bill not found");
    }
    if (!isStaffRole(role) && payment.userId !== userId) {
      throw new NotFoundException("Restaurant order bill not found");
    }
    if (payment.orderCode !== order.order_code || Number(payment.amount) !== Number(order.total)) {
      throw new ConflictException("Restaurant bill does not match the order");
    }

    const metadata = isRecord(payment.metadata) ? payment.metadata : {};
    return {
      billNumber: typeof metadata.billNumber === "string" ? metadata.billNumber : undefined,
      transactionId: typeof metadata.transactionId === "string" ? metadata.transactionId : undefined,
      paymentId: payment.id,
      orderId: order.id,
      orderCode: order.order_code,
      reservationId: order.reservation_id,
      restaurantId: order.restaurant_id,
      hotelId: order.hotel_id,
      items: order.items,
      orderTotal: Number(order.total),
      amountPaid: Number(payment.amount),
      currency: payment.currency,
      paymentStatus: payment.status,
      paymentMethod: payment.paymentMethod,
      provider: payment.provider,
      paidAt: order.paid_at,
      receiptUrl: payment.receiptUrl,
    };
  }

  async getAdminPayments(authorization: string, restaurantPaymentLedger = false) {
    let orders: RestaurantOrderPaymentDetails[] = [];
    try {
      const response = await axios.get(
        `${env.BOOKING_SERVICE_URL}/api/v1/bookings/restaurant-dining/admin/${restaurantPaymentLedger ? "payment-orders" : "payments"}`,
        { headers: { Authorization: authorization }, timeout: 5000 },
      );
      const data = response.data?.data;
      orders = Array.isArray(data) ? data : data?.orders || [];
    } catch {
      throw new ServiceUnavailableException("Could not verify hotel-scoped restaurant orders");
    }
    if (!orders.length) return [];
    const records = await this.repo.restaurantPayment.findMany({
      where: { orderId: { in: orders.map((order) => order.id) } },
      orderBy: { createdAt: "desc" },
    });
    const ordersById = new Map(orders.map((order) => [order.id, order]));
    return records.map((payment) => {
      const order = ordersById.get(payment.orderId);
      return {
        id: payment.id,
        bookingId: payment.orderId,
        bookingCode: payment.orderCode,
        amount: Number(payment.amount),
        currency: payment.currency,
        status: payment.status,
        provider: payment.provider,
        paymentMethod: payment.paymentMethod,
        receiptUrl: payment.receiptUrl,
        metadata: {
          ...((payment.metadata as Record<string, unknown> | null) || {}),
          hotelId: order?.hotel_id,
          paymentPurpose: "RESTAURANT_ORDER",
        },
        createdAt: payment.createdAt,
        paidAt: order?.paid_at ?? (payment.status === "SUCCESS" ? payment.createdAt : null),
        hotelId: order?.hotel_id,
        hotelName: order?.hotel_name,
        restaurantId: order?.restaurant_id,
        restaurantName: order?.restaurant_name,
        reservationCode: order?.reservation_code,
        tableNumber: order?.table_number,
        guestName: order?.guest_name,
        guestEmail: order?.guest_email,
        guestPhone: order?.guest_phone,
        orderStatus: order?.order_status ?? order?.status,
        orderTotal: Number(order?.total ?? payment.amount),
        items: Array.isArray(order?.items) ? order.items.flatMap((item) => {
          if (!isRecord(item) || typeof item.name !== "string") return [];
          const quantity = Number(item.quantity);
          const unitPrice = Number(item.unitPrice);
          const lineTotal = Number(item.lineTotal);
          return [{
            menuItemId: typeof item.menuItemId === "string" ? item.menuItemId : undefined,
            name: item.name,
            quantity: Number.isFinite(quantity) ? quantity : 0,
            unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
            lineTotal: Number.isFinite(lineTotal) ? lineTotal : 0,
          }];
        }) : [],
      };
    });
  }
}
