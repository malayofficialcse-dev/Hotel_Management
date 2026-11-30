import dotenv from "dotenv";
// In local development, use this service's .env even if the parent shell has
// a stale DATABASE_URL set. Production continues to use its injected secrets.
dotenv.config({ override: process.env.NODE_ENV !== "production" });

export const env = {
  PORT: parseInt(process.env.PORT || "8001", 10),
  DATABASE_URL: process.env.DATABASE_URL || "",
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || "",
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || "",
  REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
  USER_SERVICE_URL: process.env.USER_SERVICE_URL || "http://localhost:8002",
};

if (env.JWT_ACCESS_SECRET.length < 32 || env.JWT_REFRESH_SECRET.length < 32) {
  throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must each be configured with at least 32 characters.");
}
if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
  throw new Error("JWT access and refresh secrets must be different.");
}

