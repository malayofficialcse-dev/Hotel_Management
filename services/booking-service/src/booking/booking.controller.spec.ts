import assert from "node:assert/strict";
import test from "node:test";
import { BookingController } from "./booking.controller";
import type { BookingService } from "./booking.service";
import type { AuthenticatedRequest } from "../auth/auth.guards";

test("room occupancy requests are scoped to the authenticated staff member's hotel", async () => {
  let receivedScope: unknown;
  const service = {
    getRoomOccupancyCalendar: async (
      _roomTypeIds: string[],
      _startDate: string,
      _endDate: string,
      hotelId: string,
    ) => {
      receivedScope = hotelId;
      return [];
    },
  } as unknown as BookingService;
  const controller = new BookingController(service);
  const request = {
    user: {
      id: "staff-user",
      email: "staff@hotel.example",
      role: "HOTEL_MANAGER",
      hotelId: "hotel-1",
      permissions: null,
    },
  } as AuthenticatedRequest;

  await controller.adminRoomOccupancy(
    ["room-1"],
    "2026-10-01",
    "2026-10-31",
    request,
  );

  assert.equal(receivedScope, "hotel-1");
});

test("room occupancy requests reject staff without a hotel assignment", async () => {
  const service = {
    getRoomOccupancyCalendar: async () => [],
  } as unknown as BookingService;
  const controller = new BookingController(service);
  const request = {
    user: {
      id: "staff-user",
      email: "staff@hotel.example",
      role: "HOTEL_MANAGER",
      hotelId: "",
      permissions: null,
    },
  } as AuthenticatedRequest;

  await assert.rejects(
    () => controller.adminRoomOccupancy(
      ["room-1"],
      "2026-10-01",
      "2026-10-31",
      request,
    ),
    /not assigned to a hotel/,
  );
});

test("room occupancy accepts a comma-separated batch of room type IDs", async () => {
  let receivedRoomTypeIds: string[] = [];
  const service = {
    getRoomOccupancyCalendar: async (
      roomTypeIds: string[],
    ) => {
      receivedRoomTypeIds = roomTypeIds;
      return [];
    },
  } as unknown as BookingService;
  const controller = new BookingController(service);
  const request = {
    user: {
      id: "staff-user",
      email: "staff@hotel.example",
      role: "HOTEL_MANAGER",
      hotelId: "hotel-1",
      permissions: null,
    },
  } as AuthenticatedRequest;
  const ids = Array.from({ length: 45 }, (_, index) => `room-${index}`);

  await controller.adminRoomOccupancy(
    ids.join(","),
    "2026-12-01",
    "2026-12-31",
    request,
  );

  assert.deepEqual(receivedRoomTypeIds, ids);
});
