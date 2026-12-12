import assert from "node:assert/strict";
import test from "node:test";
import type { ExecutionContext } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import {
  BookingPermissionGuard,
  type BookingPermissionModule,
  type AuthenticatedRequest,
} from "./auth.guards";
import type { AuthenticatedUser } from "./auth.service";

function createGuard(module: BookingPermissionModule, action: "view" | "edit") {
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

test("legacy front-desk permissions inherit the new front-desk role preset", () => {
  const context = createContext({
    id: "front-desk-user",
    email: "frontdesk@hotel.example",
    role: "FRONT_DESK",
    hotelId: "hotel-1",
    permissions: { restaurants: { view: true } },
  });

  assert.equal(createGuard("restaurantFrontDesk", "edit").canActivate(context), true);
});

test("front-desk view access does not require restaurant table-edit permissions", () => {
  const reflector = {
    get: () => ({
      any: [
        { module: "restaurants", action: "view" },
        { module: "restaurantFrontDesk", action: "view" },
      ],
    }),
  } as unknown as Reflector;
  const guard = new BookingPermissionGuard(reflector);
  const context = createContext({
    id: "front-desk-user",
    email: "frontdesk@hotel.example",
    role: "CUSTOM",
    hotelId: "hotel-1",
    permissions: { restaurantFrontDesk: { view: true } },
  });

  assert.equal(guard.canActivate(context), true);
});

test("restaurant order permissions can be granted independently", () => {
  const context = createContext({
    id: "restaurant-user",
    email: "restaurant@hotel.example",
    role: "CUSTOM",
    hotelId: "hotel-1",
    permissions: { restaurantOrders: { view: true, edit: true } },
  });

  assert.equal(createGuard("restaurantOrders", "view").canActivate(context), true);
  assert.equal(createGuard("restaurantOrders", "edit").canActivate(context), true);
});

test("restaurant managers can view restaurant payments without generic payment access", () => {
  const context = createContext({
    id: "restaurant-manager",
    email: "manager@hotel.example",
    role: "RESTAURANT_MANAGER",
    hotelId: "hotel-1",
    permissions: null,
  });

  assert.equal(createGuard("restaurantPayments", "view").canActivate(context), true);
  assert.throws(() => createGuard("payments", "view").canActivate(context), /payments\.view/);
});

test("explicit restaurant payment denial overrides the manager preset", () => {
  const context = createContext({
    id: "restaurant-manager",
    email: "manager@hotel.example",
    role: "RESTAURANT_MANAGER",
    hotelId: "hotel-1",
    permissions: {
      restaurantOrders: { view: true, edit: true },
      restaurantPayments: { view: false },
    },
  });

  assert.throws(() => createGuard("restaurantPayments", "view").canActivate(context), /restaurantPayments\.view/);
});

test("an explicit front-desk denial overrides the role preset", () => {
  const context = createContext({
    id: "front-desk-user",
    email: "frontdesk@hotel.example",
    role: "FRONT_DESK",
    hotelId: "hotel-1",
    permissions: {
      restaurants: { view: true },
      restaurantFrontDesk: { view: true, edit: false },
    },
  });

  assert.throws(() => createGuard("restaurantFrontDesk", "edit").canActivate(context), /restaurantFrontDesk\.edit/);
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
