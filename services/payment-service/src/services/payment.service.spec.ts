import assert from "node:assert/strict";
import { test } from "node:test";
import axios from "axios";
import { PaymentStatus, type PaymentEntity } from "../models/payment.entity.js";

test("local demo payment marks an owned booking paid without contacting Stripe", async () => {
  process.env.PAYMENT_MODE = "demo";
  process.env.NODE_ENV = "test";
  const { PaymentService } = await import("./payment.service.js");
  const now = new Date();
  const booking = {
    id: "11111111-1111-4111-8111-111111111111",
    booking_code: "HTL/BOOK/0001",
    user_id: "user-1",
    status: "PENDING_PAYMENT",
    total_price: 1200,
    taxes_and_fees: 120,
    total_nights: 1,
    room_count: 1,
    hotel_name: "Test Hotel",
  };
  let storedPayment: PaymentEntity | null = null;
  const repository = {
    findByBookingId: async () => storedPayment,
    findByBookingCode: async () => storedPayment,
    createPayment: async (data: {
      bookingId: string;
      bookingCode: string;
      userId?: string;
      amount: number;
      currency: string;
      stripeIntentId: string;
      provider?: string;
      metadata?: Record<string, unknown>;
    }) => {
      storedPayment = {
        id: "payment-1",
        ...data,
        provider: data.provider || "STRIPE",
        status: PaymentStatus.PENDING,
        createdAt: now,
        updatedAt: now,
      };
      return storedPayment;
    },
    findById: async () => storedPayment,
    countConfirmedInYear: async () => 0,
    updateStatus: async (
      _id: string,
      data: {
        status: PaymentStatus;
        amount?: number;
        paymentMethod?: string;
        receiptUrl?: string;
        metadata?: Record<string, unknown>;
      },
    ) => {
      storedPayment = { ...storedPayment!, ...data, updatedAt: new Date() };
      return storedPayment;
    },
  };
  const service = Object.create(PaymentService.prototype) as InstanceType<typeof PaymentService>;
  Object.defineProperties(service, {
    repo: { value: repository },
    rabbitmq: { value: { publish: async () => undefined } },
    stripe: {
      value: {
        createPaymentIntent: async () => {
          throw new Error("Stripe must not be called in demo mode");
        },
        retrievePaymentIntent: async () => {
          throw new Error("Stripe must not be called in demo mode");
        },
      },
    },
    fetchAuthorizedBooking: { value: async () => booking },
  });

  const originalAxiosPost = Object.getOwnPropertyDescriptor(axios, "post");
  Object.defineProperty(axios, "post", {
    configurable: true,
    value: async () => ({ data: { success: true } }),
  });

  try {
    const intent = await service.createIntent(
      {
        bookingId: booking.id,
        bookingCode: booking.booking_code,
        amount: booking.total_price,
        paymentMethod: "Credit / Debit card",
      },
      "user-1",
      "CUSTOMER",
      "Bearer test-token",
    );

    assert.equal(intent.demoMode, true);
    assert.equal(storedPayment?.provider, "DEMO");
    assert.ok(storedPayment?.stripeIntentId?.startsWith("demo_pi_"));

    const confirmation = await service.confirmPayment(
      { paymentId: "payment-1", paymentMethod: "Credit / Debit card" },
      "user-1",
      "CUSTOMER",
      "Bearer test-token",
    );

    assert.equal(confirmation.demoMode, true);
    assert.match(confirmation.message, /No money was transferred/);
    assert.equal(storedPayment?.status, PaymentStatus.SUCCESS);
    assert.equal(storedPayment?.metadata?.paymentMode, "DEMO");
  } finally {
    if (originalAxiosPost) {
      Object.defineProperty(axios, "post", originalAxiosPost);
    } else {
      Reflect.deleteProperty(axios, "post");
    }
  }
});
