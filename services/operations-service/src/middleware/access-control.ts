import type { NextFunction, Request, Response } from "express";

type AuthUser = { id?: string; role?: string };
const PUBLIC_GET_PATHS = [
  /^\/health$/,
  /^\/api\/v1\/(hotels|rooms)(\/|$)/,
  /^\/api\/v1\/reviews\/(hotel\/[^/]+(?:\/stats)?|health)$/,
  /^\/api\/v1\/offers\/?$/,
  /^\/internal\/rooms\/[^/]+\/inventory$/,
];

/** Operations is reachable as a standalone service, so it must enforce auth itself. */
export async function operationsAccessControl(req: Request, res: Response, next: NextFunction) {
  const publicRead = req.method === "GET" && PUBLIC_GET_PATHS.some((pattern) => pattern.test(req.path));
  if (publicRead) return next();

  const authorization = req.header("authorization");
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
    return res.status(401).json({ message: "Authentication required" });
  }
  const authServiceUrl = (process.env.AUTH_SERVICE_URL || "http://localhost:8001").replace(/\/$/, "");
  try {
    const response = await fetch(`${authServiceUrl}/internal/auth/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: authorization.replace(/^Bearer\s+/i, "") }),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return res.status(401).json({ message: "Invalid or expired token" });
    const result = await response.json() as { valid?: boolean; user?: AuthUser };
    if (!result.valid || !result.user?.id) return res.status(401).json({ message: "Invalid or expired token" });
    const role = String(result.user.role || "").toUpperCase();
    const customerReviewSubmission = req.method === "POST" && req.path === "/api/v1/reviews" && role === "CUSTOMER";
    if (customerReviewSubmission) {
      res.locals.authUser = result.user;
      return next();
    }
    if (role === "CUSTOMER" && !customerReviewSubmission) return res.status(403).json({ message: "Staff access required" });
    if (!role || !["ADMIN", "SUPER_ADMIN", "HOTEL_STAFF", "HOTEL_MANAGER", "STAFF", "MANAGER", "HOUSEKEEPING"].includes(role)) {
      return res.status(403).json({ message: "Insufficient permissions" });
    }
    res.locals.authUser = result.user;
    return next();
  } catch {
    return res.status(503).json({ message: "Authentication service unavailable" });
  }
}
