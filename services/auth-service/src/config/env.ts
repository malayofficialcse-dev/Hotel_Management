import dotenv from "dotenv";
// In local development, use this service's .env even if the parent shell has
// a stale DATABASE_URL set. Production continues to use its injected secrets.
dotenv.config({ override: process.env.NODE_ENV !== "production" });

const isProd = process.env.NODE_ENV === "production";
const accessSecret = process.env.JWT_ACCESS_SECRET || "";
const refreshSecret = process.env.JWT_REFRESH_SECRET || "";
const internalServiceToken = process.env.INTERNAL_SERVICE_TOKEN?.trim() || "";
if (
  isProd &&
  (!accessSecret || !refreshSecret || accessSecret.startsWith("hotel-jwt-") || refreshSecret.startsWith("hotel-jwt-"))
) {
  throw new Error("Production requires strong JWT_ACCESS_SECRET and JWT_REFRESH_SECRET environment variables.");
}
if (isProd && !internalServiceToken) {
  throw new Error("Production requires an INTERNAL_SERVICE_TOKEN shared with the operations service.");
}

const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");

export const env = {
  PORT: parseInt(process.env.PORT || "8001", 10),
  DATABASE_URL: process.env.DATABASE_URL || "",
  JWT_ACCESS_SECRET: accessSecret || "hotel-jwt-access-secret-2026",
  JWT_REFRESH_SECRET: refreshSecret || "hotel-jwt-refresh-secret-2026",
  REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
  USER_SERVICE_URL: process.env.USER_SERVICE_URL || "http://localhost:8002",
  OPERATIONS_SERVICE_URL: process.env.OPERATIONS_SERVICE_URL || "http://localhost:8020",
  PAYMENT_SERVICE_URL: process.env.PAYMENT_SERVICE_URL || "http://localhost:8006",
  BOOKING_SERVICE_URL: process.env.BOOKING_SERVICE_URL || "http://localhost:8010",
  CLIENT_URL: clientUrl,
  INTERNAL_SERVICE_TOKEN: internalServiceToken || (isProd ? "" : "hotel-local-internal-token"),
  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET?.trim() || "",
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || "",
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || "",
  GOOGLE_REDIRECT_URI: process.env.GOOGLE_REDIRECT_URI || `${clientUrl}/auth/google/callback`,
  SUPABASE_URL: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || "",
};
