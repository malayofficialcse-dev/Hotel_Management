import type { NextFunction, Request, Response } from "express";

type AuthUser = { id?: string; role?: string; hotelId?: string };

const PUBLIC_GET_PATHS = [
  /^\/health$/,
  /^\/api\/v1\/(hotels|rooms)(\/|$)/,
  /^\/api\/v1\/reviews\/(hotel\/[^/]+(?:\/stats)?|health)$/,
  /^\/api\/v1\/offers\/?$/,
  /^\/internal\/rooms\/[^/]+\/inventory$/,
];

const MANAGER_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "HOTEL_MANAGER", "MANAGER"]);
const STAFF_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "HOTEL_MANAGER", "MANAGER", "HOTEL_STAFF", "STAFF", "HOUSEKEEPING"]);

/** Operations is reachable as a standalone service, so it must enforce auth itself. */
export async function operationsAccessControl(req: Request, res: Response, next: NextFunction) {
  const isIncludeInactive = req.query.includeInactive === "true";
  const publicRead = req.method === "GET" && PUBLIC_GET_PATHS.some((pattern) => pattern.test(req.path)) && !isIncludeInactive;
  if (publicRead) return next();

  // Auth performs employee lookups before a user has a JWT. Permit only its
  // server-to-server read requests, authenticated with the shared internal token.
  const internalToken = process.env.INTERNAL_SERVICE_TOKEN;
  const isEmployeeLookup = req.method === "GET" && /^\/api\/v1\/employees(?:\/[^/]+)?\/?$/.test(req.path);
  if (isEmployeeLookup && internalToken && req.header("x-internal-token") === internalToken) {
    return next();
  }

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

    if (role === "CUSTOMER" || !STAFF_ROLES.has(role)) {
      return res.status(403).json({ message: "Staff access required" });
    }

    // Mutations on core portfolio resources (hotels, rooms, departments, employees, offers)
    // are restricted to ADMIN / SUPER_ADMIN / HOTEL_MANAGER.
    const isPortfolioMutation =
      req.method !== "GET" &&
      /^\/api\/v1\/(hotels|rooms|departments|employees|offers)(\/|$)/.test(req.path);
    if (isPortfolioMutation && !MANAGER_ROLES.has(role)) {
      return res.status(403).json({ message: "Manager or administrator access required for this resource" });
    }

    // Non-admin managers cannot assign ADMIN/SUPER_ADMIN roles or manage other hotels' scope
    const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
    if (!isAdmin && result.user.hotelId && req.body && typeof req.body === "object") {
      if (typeof req.body.hotelId === "string" && req.body.hotelId.trim() && req.body.hotelId.trim() !== result.user.hotelId) {
        return res.status(403).json({ message: "You may only manage resources for your assigned hotel" });
      }
      if (typeof req.body.role === "string" && ["ADMIN", "SUPER_ADMIN"].includes(req.body.role.trim().toUpperCase())) {
        return res.status(403).json({ message: "Only system administrators can assign administrator roles" });
      }
    }

    res.locals.authUser = result.user;
    return next();
  } catch {
    return res.status(503).json({ message: "Authentication service unavailable" });
  }
}
