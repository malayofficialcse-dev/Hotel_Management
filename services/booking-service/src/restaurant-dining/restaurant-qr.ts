import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const HEADER = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url");

export interface RestaurantQrClaims {
  typ: "restaurant-reservation";
  sub: string;
  hotelId: string;
  nonce: string;
  exp: number;
}

export function signRestaurantQr(secret: string, claims: RestaurantQrClaims): string {
  if (!secret.trim()) throw new Error("QR pass signing secret is not configured");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const input = `${HEADER}.${payload}`;
  const signature = createHmac("sha256", secret).update(input).digest("base64url");
  return `${input}.${signature}`;
}

export function verifyRestaurantQr(
  secret: string,
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): RestaurantQrClaims {
  if (!secret.trim()) throw new Error("QR pass signing secret is not configured");
  const [header, payload, signature, extra] = token.split(".");
  if (!header || !payload || !signature || extra !== undefined || header !== HEADER) {
    throw new Error("Restaurant QR pass is malformed");
  }

  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error("Restaurant QR signature is invalid");
  }

  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<RestaurantQrClaims>;
  if (
    claims.typ !== "restaurant-reservation" ||
    typeof claims.sub !== "string" ||
    typeof claims.hotelId !== "string" ||
    typeof claims.nonce !== "string" ||
    !Number.isFinite(claims.exp) ||
    nowSeconds > Number(claims.exp)
  ) {
    throw new Error("Restaurant QR pass is invalid or expired");
  }
  return claims as RestaurantQrClaims;
}

export function newRestaurantQrNonce(): string {
  return randomUUID();
}
