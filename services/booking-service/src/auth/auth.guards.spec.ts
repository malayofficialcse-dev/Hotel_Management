import assert from "node:assert/strict";
import test from "node:test";
import type { ExecutionContext } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import {
  BookingPermissionGuard,
  type AuthenticatedRequest,
} from "./auth.guards";
import type { AuthenticatedUser } from "./auth.service";

function createGuard(module: "reservations" | "housekeeping" | "rooms", action: "view" | "edit") {
  const reflector = {
    get: () => ({ module, action }),
  } as unknown as Reflector;
  return new BookingPermissionGuard(reflector);
}

function createContext(user: AuthenticatedUser) {
  const request = { user } as unknown as AuthenticatedRequest;
  return {
    getHandler: () => function handler() {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

test("staff with an explicit reservation view permission can read admin bookings", () => {
  const guard = createGuard("reservations", "view");
  const context = createContext({
    id: "staff-user",
    email: "staff@hotel.example",
    role: "CUSTOM",
    hotelId: "hotel-1",
    permissions: { reservations: { view: true } },
  });

  assert.equal(guard.canActivate(context), true);
});

test("staff cannot use permission for another module to read admin bookings", () => {
  const guard = createGuard("reservations", "view");
  const context = createContext({
    id: "staff-user",
    email: "staff@hotel.example",
    role: "CUSTOM",
    hotelId: "hotel-1",
    permissions: { housekeeping: { view: true } },
  });

  assert.throws(() => guard.canActivate(context), /reservations\.view/);
});

test("the hotel manager preset grants its configured booking access", () => {
  const guard = createGuard("reservations", "view");
  const context = createContext({
    id: "manager-user",
    email: "manager@hotel.example",
    role: "HOTEL_MANAGER",
    hotelId: "hotel-1",
    permissions: null,
  });

  assert.equal(guard.canActivate(context), true);
  assert.equal(createGuard("rooms", "view").canActivate(context), true);
});

test("staff with an explicit rooms view permission can read room occupancy", () => {
  const guard = createGuard("rooms", "view");
  const context = createContext({
    id: "staff-user",
    email: "staff@hotel.example",
    role: "CUSTOM",
    hotelId: "hotel-1",
    permissions: { rooms: { view: true } },
  });

  assert.equal(guard.canActivate(context), true);
});

test("customer claims cannot grant staff access", () => {
  const guard = createGuard("reservations", "view");
  const context = createContext({
    id: "customer-user",
    email: "guest@example.test",
    role: "CUSTOMER",
    hotelId: "",
    permissions: { reservations: { view: true } },
  });

  assert.throws(() => guard.canActivate(context), /Staff access required/);
});
