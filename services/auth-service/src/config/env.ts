import dotenv from "dotenv";
// In local development, use this service's .env even if the parent shell has
// a stale DATABASE_URL set. Production continues to use its injected secrets.
dotenv.config({ override: process.env.NODE_ENV !== "production" });

const isProd = process.env.NODE_ENV === "production";
const accessSecret = process.env.JWT_ACCESS_SECRET || "";
const refreshSecret = process.env.JWT_REFRESH_SECRET || "";
if (
  isProd &&
  (!accessSecret || !refreshSecret || accessSecret.startsWith("hotel-jwt-") || refreshSecret.startsWith("hotel-jwt-"))
) {
  throw new Error("Production requires strong JWT_ACCESS_SECRET and JWT_REFRESH_SECRET environment variables.");
}

export const env = {
  PORT: parseInt(process.env.PORT || "8001", 10),
  DATABASE_URL: process.env.DATABASE_URL || "",
  JWT_ACCESS_SECRET: accessSecret || "hotel-jwt-access-secret-2026",
  JWT_REFRESH_SECRET: refreshSecret || "hotel-jwt-refresh-secret-2026",
  REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
  USER_SERVICE_URL: process.env.USER_SERVICE_URL || "http://localhost:8002",
  CLIENT_URL: process.env.CLIENT_URL || "http://localhost:3000",
};
