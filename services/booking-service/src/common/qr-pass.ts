import { createHmac, timingSafeEqual } from "node:crypto";

const JWT_HEADER = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url");

export interface QrPassClaims {
  sub: string;
  code: string;
  hotel_id: string;
  hotel_name: string;
  room_type_id: string;
  room_type_name: string;
  guest_name: string;
  guest_email: string;
  check_in_date: string;
  check_out_date: string;
  total_nights: number;
  room_count: number;
  iat: number;
  exp: number;
}

export function signQrPass(secret: string, claims: QrPassClaims): string {
  if (!secret.trim()) {
    throw new Error("QR pass signing secret is not configured");
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const input = `${JWT_HEADER}.${payload}`;
  const signature = createHmac("sha256", secret).update(input).digest("base64url");
  return `${input}.${signature}`;
}

export function verifyQrPass(
  secret: string,
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): QrPassClaims {
  if (!secret.trim()) {
    throw new Error("QR pass signing secret is not configured");
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== JWT_HEADER) {
    throw new Error("QR pass token is malformed or has an invalid signature");
  }

  const input = `${parts[0]}.${parts[1]}`;
  const expected = createHmac("sha256", secret).update(input).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(parts[2], "base64url");
  } catch {
    throw new Error("QR pass signature is invalid");
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error("QR pass signature is invalid");
  }

  let claims: QrPassClaims;
  try {
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as QrPassClaims;
  } catch {
    throw new Error("QR pass token is malformed");
  }
  if (!Number.isFinite(claims.exp) || nowSeconds > claims.exp) {
    throw new Error("QR pass has expired");
  }
  return claims;
}
