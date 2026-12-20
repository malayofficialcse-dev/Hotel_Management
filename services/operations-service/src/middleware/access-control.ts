import type { NextFunction, Request, Response } from "express";

type PropertyModule = "hotels" | "rooms" | "housekeeping" | "employees" | "departments" | "offers" | "reviews" | "restaurants" | "restaurantFrontDesk" | "restaurantOrders";
type PermissionAction = "view" | "create" | "edit" | "delete";
type AuthUser = {
  id?: string;
  email?: string;
  role?: string;
  hotelId?: string;
  permissions?: Record<string, unknown> | null;
};

const PUBLIC_GET_PATHS = [
  /^\/health$/,
  /^\/api\/v1\/(hotels|rooms)(\/|$)/,
  /^\/api\/v1\/reviews\/(hotel\/[^/]+(?:\/stats)?|health)$/,
  /^\/api\/v1\/restaurants\/public\/?$/,
  /^\/api\/v1\/restaurants\/(?:hotel\/[^/]+|[a-f\d]{24})(?:\/reviews(?:\/stats)?)?$/,
  /^\/api\/v1\/offers\/?$/,
  /^\/internal\/rooms\/[^/]+\/inventory$/,
];

const MANAGER_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "HOTEL_ADMIN", "HOTEL_MANAGER", "HOTEL_HEAD", "MANAGER"]);
const HR_MANAGER_ROLES = new Set([...MANAGER_ROLES, "HR", "HR_ADMIN"]);
const STAFF_ROLES = new Set([
  ...MANAGER_ROLES,
  "HR",
  "HR_ADMIN",
  "HOTEL_STAFF",
  "STAFF",
  "HOUSEKEEPING",
  "FRONT_DESK",
  "HOUSEKEEPING_SUPERVISOR",
  "AUDITOR",
]);
const LOCAL_INTERNAL_SERVICE_TOKEN = "hotel-local-internal-token";

const PROPERTY_LIST_MODULES: Record<string, PropertyModule> = {
  "/api/v1/hotels": "hotels",
  "/api/v1/rooms": "rooms",
  "/api/v1/housekeeping": "housekeeping",
  "/api/v1/employees": "employees",
  "/api/v1/hr/payroll": "employees",
  "/api/v1/hr/holidays": "employees",
  "/api/v1/hr/leave": "employees",
  "/api/v1/hr/attendance": "employees",
  "/api/v1/hr/letters": "employees",
  "/api/v1/departments": "departments",
  "/api/v1/offers": "offers",
  "/api/v1/reviews/admin": "reviews",
  "/api/v1/restaurants/admin": "restaurants",
  "/api/v1/restaurants/admin/reviews": "restaurants",
  "/api/v1/restaurants/admin/orders": "restaurants",
  "/api/v1/restaurants/admin/reservations": "restaurants",
};

const RESOURCE_MODULES: { path: RegExp; module: PropertyModule }[] = [
  { path: /^\/api\/v1\/hotels(?:\/|$)/, module: "hotels" },
  { path: /^\/api\/v1\/rooms(?:\/|$)/, module: "rooms" },
  { path: /^\/api\/v1\/housekeeping(?:\/|$)/, module: "housekeeping" },
  { path: /^\/api\/v1\/employees(?:\/|$)/, module: "employees" },
  { path: /^\/api\/v1\/hr(?:\/|$)/, module: "employees" },
  { path: /^\/api\/v1\/departments(?:\/|$)/, module: "departments" },
  { path: /^\/api\/v1\/offers(?:\/|$)/, module: "offers" },
  { path: /^\/api\/v1\/reviews(?:\/|$)/, module: "reviews" },
  { path: /^\/api\/v1\/restaurants(?:\/|$)/, module: "restaurants" },
];

function getResourceModule(path: string) {
  return RESOURCE_MODULES.find((resource) => resource.path.test(path))?.module;
}

function getRequestAction(method: string): PermissionAction | undefined {
  if (method === "GET") return "view";
  if (method === "POST") return "create";
  if (method === "PUT" || method === "PATCH") return "edit";
  if (method === "DELETE") return "delete";
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getModulePermission(user: AuthUser, module: PropertyModule, action: PermissionAction): boolean | undefined {
  const role = String(user.role || "").toUpperCase();
  if (role === "HOTEL_HEAD") return true;
  const permissions = user.permissions;
  const frontDeskRolePermission =
    ["HOTEL_MANAGER", "FRONT_DESK", "RESTAURANT_MANAGER", "RESTAURANT_STAFF"].includes(role) &&
    (action === "view" || action === "edit");
  const restaurantOrderRolePermission =
    ["HOTEL_MANAGER", "RESTAURANT_MANAGER", "RESTAURANT_STAFF"].includes(role) &&
    (action === "view" || action === "edit");
  if (!isRecord(permissions) || Object.keys(permissions).length === 0) {
    if (module === "restaurants") {
      if (role === "HOTEL_MANAGER") return action !== "delete";
      if (role === "FRONT_DESK" || role === "AUDITOR") return action === "view";
      return false;
    }
    if (module === "restaurantFrontDesk") return frontDeskRolePermission;
    if (module === "restaurantOrders") return restaurantOrderRolePermission;
    return undefined;
  }

  const modulePermission = permissions[module];
  if (isRecord(modulePermission)) return modulePermission[action] === true;
  if (!Object.prototype.hasOwnProperty.call(permissions, module)) {
    if (module === "restaurantFrontDesk") return frontDeskRolePermission;
    if (module === "restaurantOrders") return restaurantOrderRolePermission;
  }
  return false;
}

/** Operations is reachable as a standalone service, so it must enforce auth itself. */
export async function operationsAccessControl(req: Request, res: Response, next: NextFunction) {
  const isIncludeInactive = req.query.includeInactive === "true";
  const publicRead = req.method === "GET" && PUBLIC_GET_PATHS.some((pattern) => pattern.test(req.path)) && !isIncludeInactive;
  if (publicRead) return next();

  // Auth performs employee lookups before a user has a JWT. Permit only its
  // server-to-server read requests, authenticated with the shared internal token.
  const internalToken = process.env.INTERNAL_SERVICE_TOKEN?.trim() ||
    (process.env.NODE_ENV === "production" ? "" : LOCAL_INTERNAL_SERVICE_TOKEN);
  const isEmployeeLookup = req.method === "GET" && /^\/api\/v1\/employees(?:\/[^/]+)?\/?$/.test(req.path);
  const isAccountCleanup = req.method === "DELETE" && /^\/internal\/users\/[a-f\d-]{36}\/?$/i.test(req.path);
  if ((isEmployeeLookup || isAccountCleanup) && internalToken && req.header("x-internal-token") === internalToken) {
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
    const assignedHotelId = result.user.hotelId;
    const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
    if (
      /^\/api\/v1\/departments(?:\/|$)/.test(req.path) &&
      req.method !== "GET" &&
      !isAdmin
    ) {
      return res.status(403).json({ message: "Only a super admin can manage master departments" });
    }
    if (role === "HOTEL_HEAD" && !assignedHotelId) {
      return res.status(403).json({ message: "Hotel assignment required for this resource" });
    }
    const listModule = PROPERTY_LIST_MODULES[req.path.replace(/\/$/, "")];
    const resourceModule = getResourceModule(req.path);
    const action = getRequestAction(req.method);
    const modulePermission = resourceModule && action
      ? getModulePermission(result.user, resourceModule, action)
      : undefined;
    const restaurantOperationsListAccess = req.method === "GET" &&
      req.path.replace(/\/$/, "") === "/api/v1/restaurants/admin" &&
      (getModulePermission(result.user, "restaurantFrontDesk", "view") === true ||
        getModulePermission(result.user, "restaurantOrders", "view") === true);
    const canUploadResourceImage = req.method === "POST" && /\/images\/?$/.test(req.path) &&
      resourceModule !== undefined &&
      (getModulePermission(result.user, resourceModule, "create") === true ||
        getModulePermission(result.user, resourceModule, "edit") === true);
    const customerReviewSubmission = req.method === "POST" && req.path === "/api/v1/reviews" && role === "CUSTOMER";
    const customerRestaurantReviewSubmission = req.method === "POST" &&
      /^\/api\/v1\/restaurants\/[a-f\d]{24}\/reviews$/.test(req.path) && role === "CUSTOMER";
    const customerRestaurantTransaction =
      role === "CUSTOMER" && (
        (req.method === "POST" && /^\/api\/v1\/restaurants\/[a-f\d]{24}\/(?:orders|reservations)$/.test(req.path)) ||
        (req.method === "GET" && /^\/api\/v1\/restaurants\/(?:orders|reservations)\/mine$/.test(req.path)) ||
        (req.method === "PATCH" && /^\/api\/v1\/restaurants\/orders\/[a-f\d]{24}$/.test(req.path)) ||
        (req.method === "POST" && /^\/api\/v1\/restaurants\/(?:orders|reservations)\/[a-f\d]{24}\/cancel$/.test(req.path))
      );
    if (customerReviewSubmission || customerRestaurantReviewSubmission || customerRestaurantTransaction) {
      res.locals.authUser = result.user;
      return next();
    }

    const isHrSelfService = /^\/api\/v1\/hr\/self(?:\/|$)/.test(req.path);
    if (isHrSelfService) {
      if (role === "CUSTOMER") {
        return res.status(403).json({ message: "Employee access required" });
      }
      res.locals.authUser = result.user;
      return next();
    }

    const isHrManagement = /^\/api\/v1\/hr(?:\/|$)/.test(req.path);
    if (isHrManagement) {
      const hasHrModulePermission = modulePermission === true &&
        getModulePermission(result.user, "employees", "view") === true &&
        (getModulePermission(result.user, "employees", "create") === true ||
          getModulePermission(result.user, "employees", "edit") === true);
      if (!HR_MANAGER_ROLES.has(role) && !hasHrModulePermission) {
        return res.status(403).json({ message: "HR module access required" });
      }
    }

    if (!isAdmin && req.method === "GET" && listModule &&
      getModulePermission(result.user, listModule, "view") === false &&
      !restaurantOperationsListAccess) {
      return res.status(403).json({ message: "View access required for this resource" });
    }

    const hasModuleAccess = modulePermission === true || canUploadResourceImage || restaurantOperationsListAccess;
    if (role === "CUSTOMER" || (!STAFF_ROLES.has(role) && !hasModuleAccess)) {
      return res.status(403).json({ message: "Staff access required" });
    }

    // Restrict non-system-administrator list reads to the assigned property.
    // Apply the scope in the API query rather than relying on browser filtering.
    const isPropertyList = listModule !== undefined;
    if (!isAdmin && req.method === "GET" && isPropertyList) {
      if (!result.user.hotelId) {
        return res.status(403).json({ message: "Hotel assignment required for this resource" });
      }
      req.query.hotelId = result.user.hotelId;
    }

    // Portfolio mutations require a manager role or the matching module action.
    const isPortfolioMutation =
      req.method !== "GET" &&
      /^\/api\/v1\/(hotels|rooms|departments|employees|hr|offers|restaurants)(\/|$)/.test(req.path);
    if (role === "HOTEL_HEAD" &&
      ((req.method === "POST" && req.path === "/api/v1/hotels") ||
        (req.method === "DELETE" && /^\/api\/v1\/hotels\/[^/]+\/?$/.test(req.path)))) {
      return res.status(403).json({ message: "Hotel heads cannot create or delete hotel properties" });
    }
    const hrManagerMutation = isHrManagement && HR_MANAGER_ROLES.has(role);
    if (isPortfolioMutation && !MANAGER_ROLES.has(role) && !hrManagerMutation && !hasModuleAccess) {
      return res.status(403).json({ message: "Manager or administrator access required for this resource" });
    }

    // Non-admin managers cannot assign ADMIN/SUPER_ADMIN roles or manage other hotels' scope
    if (!isAdmin && result.user.hotelId && req.body && typeof req.body === "object") {
      if (typeof req.body.hotelId === "string" && req.body.hotelId.trim() && req.body.hotelId.trim() !== result.user.hotelId) {
        return res.status(403).json({ message: "You may only manage resources for your assigned hotel" });
      }
      if (role === "HOTEL_HEAD") {
        if (req.path.startsWith("/api/v1/offers")) {
          req.body.hotelIds = [result.user.hotelId];
        }
      }
      if (Array.isArray(req.body.hotelIds) && req.body.hotelIds.some((hotelId: unknown) =>
        typeof hotelId !== "string" || hotelId.trim() !== assignedHotelId
      )) {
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
