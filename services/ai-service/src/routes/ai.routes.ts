import { Router, type Request, type Response, type NextFunction } from "express";
import axios from "axios";
import {
  chatHandler,
  syncVectorsHandler,
  healthHandler,
  tracesHandler,
} from "../controllers/ai.controller.js";

export const aiRouter = Router();

  const chatRateLimits = new Map<string, { count: number; resetAt: number }>();

  function rateLimitChat(req: Request, res: Response, next: NextFunction) {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const windowMs = 60_000;
    const maxRequests = 30;
    const record = chatRateLimits.get(ip);
    if (!record || record.resetAt <= now) {
      chatRateLimits.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (record.count >= maxRequests) {
      return res.status(429).json({ error: "Too many AI concierge requests. Please wait a minute." });
    }
    record.count += 1;
    return next();
  }

  async function requireStaff(req: Request, res: Response, next: NextFunction) {
    const authorization = req.header("authorization");
    if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) return res.status(401).json({ error: "Authentication required" });
    try {
      const response = await axios.post(`${(process.env.AUTH_SERVICE_URL || "http://localhost:8001").replace(/\/$/, "")}/internal/auth/validate`,
        { token: authorization.replace(/^Bearer\s+/i, "") }, { timeout: 4000 });
      const user = response.data?.user;
      if (!response.data?.valid || !user?.id) return res.status(401).json({ error: "Invalid or expired token" });
      if (!["ADMIN", "SUPER_ADMIN"].includes(String(user.role || "").toUpperCase())) return res.status(403).json({ error: "Administrator access required" });
      return next();
    } catch {
      return res.status(503).json({ error: "Authentication service unavailable" });
    }
  }

  aiRouter.post("/chat", rateLimitChat, chatHandler);
  aiRouter.post("/sync-vectors", requireStaff, syncVectorsHandler);
  aiRouter.get("/health", healthHandler);
  aiRouter.get("/traces", requireStaff, tracesHandler);
