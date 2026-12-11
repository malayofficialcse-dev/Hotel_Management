import assert from "node:assert/strict";
import test from "node:test";
import { signRestaurantQr, verifyRestaurantQr } from "./restaurant-qr";

const secret = "restaurant-qr-test-secret";
const claims = {
  typ: "restaurant-reservation" as const,
  sub: "a1d6de61-277a-4df0-b987-18a91a8f4402",
  hotelId: "hotel-one",
  nonce: "f9324f2c-8a92-48d3-9559-010f7c758ce4",
  exp: 2_000_000_000,
};

test("restaurant QR pass verifies only for the signed reservation and hotel", () => {
  const token = signRestaurantQr(secret, claims);
  assert.deepEqual(verifyRestaurantQr(secret, token, 1_900_000_000), claims);
  const [header, payload, signature] = token.split(".");
  const tampered = `${header}.${payload}.${signature[0] === "a" ? "b" : "a"}${signature.slice(1)}`;
  assert.throws(() => verifyRestaurantQr(secret, tampered, 1_900_000_000), /signature/i);
});

test("restaurant QR pass is rejected after its expiry", () => {
  const token = signRestaurantQr(secret, { ...claims, exp: 1_900_000_000 });
  assert.throws(() => verifyRestaurantQr(secret, token, 1_900_000_001), /expired/i);
});
