import { Router } from "express";
import axios from "axios";
import {
  chatHandler,
  syncVectorsHandler,
  healthHandler,
  tracesHandler,
} from "../controllers/ai.controller.js";

export const aiRouter = Router();

async function requireStaff(req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) {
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

aiRouter.post("/chat", chatHandler);
aiRouter.post("/sync-vectors", requireStaff, syncVectorsHandler);
aiRouter.get("/health", healthHandler);
aiRouter.get("/traces", requireStaff, tracesHandler);
