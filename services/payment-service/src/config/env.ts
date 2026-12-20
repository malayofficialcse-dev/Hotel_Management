import dotenv from "dotenv";
import { resolve } from "node:path";
// Use this service's local .env in development, but keep injected production secrets.
dotenv.config({
  path: resolve(__dirname, "../../.env"),
  override: process.env.NODE_ENV !== "production",
});

const nodeEnv = process.env.NODE_ENV || "development";
const paymentMode = (process.env.PAYMENT_MODE || "stripe").toLowerCase();

if (paymentMode === "demo" && nodeEnv === "production") {
  throw new Error("PAYMENT_MODE=demo is only allowed outside production.");
}

export const env = {
  NODE_ENV: nodeEnv,
  PAYMENT_MODE: paymentMode,
  PORT: parseInt(process.env.PORT || "8006", 10),
  DATABASE_URL: process.env.DATABASE_URL || "",
  AUTH_SERVICE_URL: process.env.AUTH_SERVICE_URL || "http://localhost:8001",
  BOOKING_SERVICE_URL: process.env.BOOKING_SERVICE_URL || "http://localhost:8005",
  RABBITMQ_URL: process.env.RABBITMQ_URL || "",
  MAILER_FUNCTION_TOKEN: process.env.MAILER_FUNCTION_TOKEN || "",
  NOTIFICATION_SERVICE_URL: process.env.NOTIFICATION_SERVICE_URL || (process.env.MAILER_FUNCTION_TOKEN && process.env.SUPABASE_URL ? `${process.env.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/mailer` : "http://127.0.0.1:8010"),
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || "",
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || "",
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || "",
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || "",
  PAYMENT_PROVIDER: (process.env.PAYMENT_PROVIDER || "stripe").toLowerCase(),
  FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:3000",
  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET || "",
};
