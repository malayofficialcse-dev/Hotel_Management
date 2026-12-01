import express from "express";
import cors from "cors";
import { aiRouter } from "./routes/ai.routes.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  const allowedOrigins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
  try { allowedOrigins.add(new URL(process.env.CLIENT_URL || "http://localhost:3000").origin); } catch { /* Keep local origins. */ }
  app.use(cors({ origin: [...allowedOrigins], credentials: true }));
  app.use(express.json({ limit: "256kb" }));

  // Mount AI routes at both root and /api/v1/ai for direct and gateway proxies
  app.use("/api/v1/ai", aiRouter);
  app.use("/", aiRouter);

  return app;
}
