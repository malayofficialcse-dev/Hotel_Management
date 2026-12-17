import assert from "node:assert/strict";
import test from "node:test";
import { ConflictException } from "@nestjs/common";
import type { BookingService } from "../booking/booking.service";
import type { AuthenticatedUser } from "../auth/auth.service";
import type { DatabaseService } from "../database/database.service";
import { RestaurantDiningService } from "./restaurant-dining.service";

function createService(order: Record<string, unknown>) {
  const statements: string[] = [];
  const database = {
    query: async (statement: string) => {
      statements.push(statement);
      if (statement.startsWith("SELECT o.*, r.guest_email")) {
        return { rows: [order] };
      }
      if (statement.startsWith("UPDATE restaurant_dining_orders")) {
        return { rows: [{ ...order, status: "COMPLETED" }] };
      }
      throw new Error(`Unexpected query: ${statement}`);
    },
  };
  const service = new RestaurantDiningService(
    database as unknown as DatabaseService,
    {} as unknown as BookingService,
    { publish: async () => undefined } as never,
  );
  const admin: AuthenticatedUser = {
    id: "admin",
    email: "admin@example.test",
    role: "ADMIN",
    hotelId: "",
  };
  return { service, admin, statements };
}

test("served orders cannot be completed before guest payment", async () => {
  const { service, admin, statements } = createService({
    id: "order-1",
    restaurant_id: "restaurant-1",
    status: "SERVED",
    paid_at: null,
  });

  await assert.rejects(
    service.updateOrderStatus("order-1", "restaurant-1", "COMPLETED", admin),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(statements.length, 1);
});

test("paid served orders can be completed by restaurant staff", async () => {
  const { service, admin, statements } = createService({
    id: "order-1",
    restaurant_id: "restaurant-1",
    status: "SERVED",
    paid_at: "2026-12-12T10:00:00.000Z",
  });

  const updated = await service.updateOrderStatus("order-1", "restaurant-1", "COMPLETED", admin);

  assert.equal(updated.status, "COMPLETED");
  assert.equal(statements.length, 2);
});

test("payment details are unavailable until an order is served", async () => {
  const { service, admin } = createService({
    id: "order-1",
    restaurant_id: "restaurant-1",
    status: "PREPARING",
    paid_at: null,
  });

  await assert.rejects(
    service.getOrderPaymentDetails("order-1", admin),
    (error: unknown) => error instanceof ConflictException,
  );
});

test("completed unpaid orders cannot enter checkout", async () => {
  const { service, admin } = createService({
    id: "order-1",
    restaurant_id: "restaurant-1",
    status: "COMPLETED",
    paid_at: null,
  });

  await assert.rejects(
    service.getOrderPaymentDetails("order-1", admin),
    (error: unknown) => error instanceof ConflictException,
  );
});

test("restaurant payment order lookup is scoped to the user's assigned hotel", async () => {
  let queryParameters: unknown[] = [];
  const database = {
    query: async (_statement: string, parameters: unknown[]) => {
      queryParameters = parameters;
      return { rows: [{ id: "order-1", hotel_id: "hotel-1", order_status: "SERVED" }] };
    },
  };
  const service = new RestaurantDiningService(
    database as unknown as DatabaseService,
    {} as unknown as BookingService,
    { publish: async () => undefined } as never,
  );
  const manager: AuthenticatedUser = {
    id: "manager",
    email: "manager@example.test",
    role: "RESTAURANT_MANAGER",
    hotelId: "hotel-1",
  };

  const orders = await service.listAdminRestaurantPaymentOrders(manager);

  assert.equal(orders.length, 1);
  assert.deepEqual(queryParameters, ["hotel-1", ["SERVED", "COMPLETED"]]);
});
