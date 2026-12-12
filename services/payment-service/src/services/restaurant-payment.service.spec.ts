import assert from "node:assert/strict";
import { test } from "node:test";
import axios from "axios";
import { NotFoundException } from "@nestjs/common";
import { RestaurantPaymentService } from "./restaurant-payment.service.js";

const orderId = "11111111-1111-4111-8111-111111111111";

const order = {
  id: orderId,
  order_code: "FO-261212-ABC123",
  reservation_id: "reservation-1",
  user_id: "guest-1",
  total: 580,
  status: "COMPLETED",
  paid_at: "2026-12-12T10:00:00.000Z",
  items: [{ name: "Masala Dosa", quantity: 1, lineTotal: 280 }],
  restaurant_id: "restaurant-1",
  hotel_id: "hotel-1",
};

function createService(userId = "guest-1") {
  const payment = {
    id: "payment-1",
    orderId,
    orderCode: order.order_code,
    userId,
    amount: 580,
    currency: "INR",
    status: "SUCCESS",
    provider: "DEMO",
    paymentMethod: "UPI",
    receiptUrl: "/restaurants/reservations/reservation-1",
    metadata: {
      billNumber: "DINING-2026-ABC123",
      transactionId: "DEMO-TXN-123",
    },
  };
  const service = Object.create(RestaurantPaymentService.prototype) as InstanceType<typeof RestaurantPaymentService>;
  Object.defineProperty(service, "repo", {
    value: { restaurantPayment: { findUnique: async () => payment } },
  });
  return service;
}

function mockOrderLookup() {
  const original = Object.getOwnPropertyDescriptor(axios, "get");
  Object.defineProperty(axios, "get", {
    configurable: true,
    value: async () => ({ data: { data: order } }),
  });
  return () => {
    if (original) Object.defineProperty(axios, "get", original);
    else Reflect.deleteProperty(axios, "get");
  };
}

test("paid restaurant bill includes order and transaction details", async () => {
  const restoreAxios = mockOrderLookup();
  try {
    const bill = await createService().getOrderBill(orderId, "guest-1", "CUSTOMER", "Bearer test-token");

    assert.equal(bill.billNumber, "DINING-2026-ABC123");
    assert.equal(bill.orderCode, order.order_code);
    assert.equal(bill.amountPaid, 580);
    assert.equal(bill.paymentMethod, "UPI");
    assert.equal(bill.items[0]?.name, "Masala Dosa");
  } finally {
    restoreAxios();
  }
});

test("a guest cannot read another user's restaurant bill or mismatched payment record", async () => {
  const restoreAxios = mockOrderLookup();
  try {
    await assert.rejects(
      createService("guest-2").getOrderBill(orderId, "guest-2", "CUSTOMER", "Bearer test-token"),
      (error: unknown) => error instanceof NotFoundException,
    );
    await assert.rejects(
      createService("guest-2").getOrderBill(orderId, "guest-1", "CUSTOMER", "Bearer test-token"),
      (error: unknown) => error instanceof NotFoundException,
    );
  } finally {
    restoreAxios();
  }
});
