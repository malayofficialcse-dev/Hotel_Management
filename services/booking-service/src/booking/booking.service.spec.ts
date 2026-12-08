import assert from "node:assert/strict";
import test from "node:test";
import { normalizeHoldBooking } from "./booking.service";
import { signQrPass, verifyQrPass, QrPassClaims } from "../common/qr-pass";

test("normalizes legacy and camel-case hold payloads", () => {
  const booking = normalizeHoldBooking({
    hotelId: "hotel-1",
    hotelName: "Stay Ease",
    roomTypeId: "room-2",
    roomTypeName: "Suite 204",
    checkInDate: "2026-10-10T00:00:00.000Z",
    checkOutDate: "2026-10-12",
    guestsCount: 2,
    roomCount: 1,
    guestName: "Ada Lovelace",
    guestEmail: "ada@example.test",
  });

  assert.equal(booking.hotelId, "hotel-1");
  assert.equal(booking.roomTypeId, "room-2");
  assert.equal(booking.checkInDate, "2026-10-10");
  assert.equal(booking.guestFirstName, "Ada");
  assert.equal(booking.guestLastName, "Lovelace");
  assert.equal(booking.roomCount, 1);
});

test("rejects a hold without required hotel and room identifiers", () => {
  assert.throws(
    () => normalizeHoldBooking({ hotel_id: "hotel-1" }),
    /hotel_id and room_type_id are required/,
  );
});

test("QR passes verify their signature and reject tampering or expiry", () => {
  const claims: QrPassClaims = {
    sub: "12a12345-1234-4234-8234-123456789abc",
    code: "SE-ABC123",
    hotel_id: "hotel-1",
    hotel_name: "Stay Ease",
    room_type_id: "room-1",
    room_type_name: "Suite",
    guest_name: "Ada Lovelace",
    guest_email: "ada@example.test",
    check_in_date: "2026-10-10",
    check_out_date: "2026-10-12",
    total_nights: 2,
    room_count: 1,
    iat: 100,
    exp: 200,
  };
  const token = signQrPass("a-secure-test-signing-secret", claims);

  assert.deepEqual(verifyQrPass("a-secure-test-signing-secret", token, 150), claims);
  assert.throws(
    () => verifyQrPass("a-secure-test-signing-secret", `${token.slice(0, -1)}x`, 150),
    /signature is invalid/,
  );
  assert.throws(
    () => verifyQrPass("a-secure-test-signing-secret", token, 201),
    /expired/,
  );
});
