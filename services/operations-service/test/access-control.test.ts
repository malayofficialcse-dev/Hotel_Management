import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Request, Response } from "express";
import { operationsAccessControl } from "../src/middleware/access-control.js";

const originalFetch = globalThis.fetch;
const originalNodeEnv = process.env.NODE_ENV;
const originalInternalServiceToken = process.env.INTERNAL_SERVICE_TOKEN;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalInternalServiceToken === undefined) delete process.env.INTERNAL_SERVICE_TOKEN;
  else process.env.INTERNAL_SERVICE_TOKEN = originalInternalServiceToken;
});

function createRequest(
  method: string,
  path: string,
  query: Record<string, string> = {},
  body?: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  const requestHeaders = { authorization: "Bearer test-token", ...headers };
  return {
    method,
    path,
    query,
    body,
    header: (name: string) => requestHeaders[name.toLowerCase()],
  } as unknown as Request;
}

function createResponse() {
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    locals: {} as Record<string, unknown>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  return response as unknown as Response & typeof response;
}

test("auth can look up employees before login with the local shared service token", async () => {
  process.env.NODE_ENV = "development";
  delete process.env.INTERNAL_SERVICE_TOKEN;

  const req = createRequest("GET", "/api/v1/employees", {}, undefined, {
    "x-internal-token": "hotel-local-internal-token",
    authorization: "",
  });
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
});

test("production does not accept the local employee lookup token", async () => {
  process.env.NODE_ENV = "production";
  delete process.env.INTERNAL_SERVICE_TOKEN;

  const req = createRequest("GET", "/api/v1/employees", {}, undefined, {
    "x-internal-token": "hotel-local-internal-token",
    authorization: "",
  });
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test("customers can load the public restaurant directory", async () => {
  const req = createRequest("GET", "/api/v1/restaurants/public", {}, undefined, { authorization: "" });
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
});

test("preset property roles can read only their assigned property's lists", async () => {
  const roles = [
    "HOTEL_ADMIN",
    "HOTEL_MANAGER",
    "HOTEL_HEAD",
    "MANAGER",
    "HOTEL_STAFF",
    "STAFF",
    "HOUSEKEEPING",
    "FRONT_DESK",
    "HOUSEKEEPING_SUPERVISOR",
    "AUDITOR",
  ];

  for (const role of roles) {
    globalThis.fetch = async () => new Response(JSON.stringify({
      valid: true,
      user: { id: "staff-user", role, hotelId: "assigned-hotel" },
    }), { status: 200 });

    const req = createRequest("GET", "/api/v1/hotels", { includeInactive: "true" });
    const res = createResponse();
    let nextCalled = false;

    await operationsAccessControl(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true, `${role} should be allowed to read assigned property data`);
    assert.equal(req.query.hotelId, "assigned-hotel");
  }
});

test("property staff without a hotel assignment cannot list portfolio-wide data", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: { id: "staff-user", role: "FRONT_DESK" },
  }), { status: 200 });

  const req = createRequest("GET", "/api/v1/rooms", { includeInactive: "true" });
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("hotel head cannot create or delete hotel properties", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "HOTEL_HEAD",
      hotelId: "assigned-hotel",
    },
  }), { status: 200 });

  for (const [method, path] of [
    ["POST", "/api/v1/hotels"],
    ["DELETE", "/api/v1/hotels/other-hotel"],
  ] as const) {
    const req = createRequest(method, path, {}, { hotelId: "assigned-hotel" });
    const res = createResponse();
    let nextCalled = false;

    await operationsAccessControl(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
  }
});

test("hotel head's offer reads and writes stay within the assigned hotel", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "HOTEL_HEAD",
      hotelId: "assigned-hotel",
    },
  }), { status: 200 });

  const readReq = createRequest("GET", "/api/v1/offers", { includeInactive: "true" });
  const readRes = createResponse();
  await operationsAccessControl(readReq, readRes, () => undefined);
  assert.equal(readReq.query.hotelId, "assigned-hotel");

  const writeReq = createRequest("POST", "/api/v1/offers", {}, { hotelIds: ["other-hotel"] });
  const writeRes = createResponse();
  let nextCalled = false;
  await operationsAccessControl(writeReq, writeRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.deepEqual(writeReq.body?.hotelIds, ["assigned-hotel"]);
});

test("custom matrix grants its enabled property reads to a custom role", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "CUSTOM",
      hotelId: "assigned-hotel",
      permissions: {
        hotels: { view: true },
        rooms: { view: true },
      },
    },
  }), { status: 200 });

  for (const [path, module] of [["/api/v1/hotels", "hotels"], ["/api/v1/rooms", "rooms"]]) {
    const req = createRequest("GET", path, { includeInactive: "true" });
    const res = createResponse();
    let nextCalled = false;

    await operationsAccessControl(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true, `${module} view permission should allow its list`);
    assert.equal(req.query.hotelId, "assigned-hotel");
  }
});

test("an explicit matrix denial overrides a role preset", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "FRONT_DESK",
      hotelId: "assigned-hotel",
      permissions: { hotels: { view: false } },
    },
  }), { status: 200 });

  const req = createRequest("GET", "/api/v1/hotels", { includeInactive: "true" });
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("read-only preset roles cannot mutate rooms", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: { id: "staff-user", role: "FRONT_DESK", hotelId: "assigned-hotel" },
  }), { status: 200 });

  const req = createRequest("POST", "/api/v1/rooms");
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("custom room-create permission allows image upload and room creation for the assigned hotel", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "CUSTOM",
      hotelId: "assigned-hotel",
      permissions: { rooms: { create: true } },
    },
  }), { status: 200 });

  for (const [path, body] of [
    ["/api/v1/rooms/images", undefined],
    ["/api/v1/rooms", { hotelId: "assigned-hotel" }],
  ] as const) {
    const req = createRequest("POST", path, {}, body);
    const res = createResponse();
    let nextCalled = false;

    await operationsAccessControl(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true, `${path} should accept the room-create permission`);
  }
});

test("custom room-view permission alone cannot upload room images", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "CUSTOM",
      hotelId: "assigned-hotel",
      permissions: { rooms: { view: true, create: false } },
    },
  }), { status: 200 });

  const req = createRequest("POST", "/api/v1/rooms/images");
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("custom room-create permission cannot create rooms for another hotel", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "CUSTOM",
      hotelId: "assigned-hotel",
      permissions: { rooms: { create: true } },
    },
  }), { status: 200 });

  const req = createRequest("POST", "/api/v1/rooms", {}, { hotelId: "other-hotel" });
  const res = createResponse();
  let nextCalled = false;

  await operationsAccessControl(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("customers can create and manage only their own restaurant transactions", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: { id: "customer-user", role: "CUSTOMER" },
  }), { status: 200 });

  for (const [method, path] of [
    ["POST", "/api/v1/restaurants/507f1f77bcf86cd799439011/orders"],
    ["POST", "/api/v1/restaurants/507f1f77bcf86cd799439011/reservations"],
    ["GET", "/api/v1/restaurants/orders/mine"],
    ["GET", "/api/v1/restaurants/reservations/mine"],
    ["POST", "/api/v1/restaurants/orders/507f1f77bcf86cd799439012/cancel"],
    ["POST", "/api/v1/restaurants/reservations/507f1f77bcf86cd799439012/cancel"],
  ] as const) {
    const req = createRequest(method, path);
    const res = createResponse();
    let nextCalled = false;
    await operationsAccessControl(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true, `${method} ${path} should be available to customers`);
    assert.equal((res.locals.authUser as { id?: string }).id, "customer-user");
  }
});

test("customers cannot manage staff restaurant transaction queues", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: { id: "customer-user", role: "CUSTOMER" },
  }), { status: 200 });

  for (const [method, path] of [
    ["GET", "/api/v1/restaurants/admin/orders"],
    ["GET", "/api/v1/restaurants/admin/reservations"],
    ["PATCH", "/api/v1/restaurants/admin/orders/507f1f77bcf86cd799439012/status"],
    ["PATCH", "/api/v1/restaurants/admin/orders/507f1f77bcf86cd799439012/payment"],
    ["PATCH", "/api/v1/restaurants/admin/reservations/507f1f77bcf86cd799439012/status"],
  ] as const) {
    const req = createRequest(method, path);
    const res = createResponse();
    let nextCalled = false;
    await operationsAccessControl(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false, `${method} ${path} must remain staff-only`);
    assert.equal(res.statusCode, 403);
  }
});

test("restaurant transaction queues are scoped to a staff member's assigned hotel", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "HOTEL_MANAGER",
      hotelId: "assigned-hotel",
      permissions: { restaurants: { view: true } },
    },
  }), { status: 200 });

  for (const path of ["/api/v1/restaurants/admin/orders", "/api/v1/restaurants/admin/reservations"]) {
    const req = createRequest("GET", path);
    const res = createResponse();
    let nextCalled = false;
    await operationsAccessControl(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(req.query.hotelId, "assigned-hotel");
  }
});

test("restaurant front-desk view can load only its assigned hotel's restaurants", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "front-desk-user",
      role: "CUSTOM",
      hotelId: "assigned-hotel",
      permissions: { restaurantFrontDesk: { view: true } },
    },
  }), { status: 200 });

  const req = createRequest("GET", "/api/v1/restaurants/admin");
  const res = createResponse();
  let nextCalled = false;
  await operationsAccessControl(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.equal(req.query.hotelId, "assigned-hotel");
  assert.equal((res.locals.authUser as { hotelId?: string }).hotelId, "assigned-hotel");
});

test("restaurant order view can load only its assigned hotel's restaurants", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "restaurant-user",
      role: "CUSTOM",
      hotelId: "assigned-hotel",
      permissions: { restaurantOrders: { view: true } },
    },
  }), { status: 200 });

  const req = createRequest("GET", "/api/v1/restaurants/admin");
  const res = createResponse();
  let nextCalled = false;
  await operationsAccessControl(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.equal(req.query.hotelId, "assigned-hotel");
});

test("employees can only use authenticated self-service HR routes", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      email: "staff@example.com",
      role: "STAFF",
      hotelId: "assigned-hotel",
      permissions: { employees: { view: false, create: false, edit: false, delete: false } },
    },
  }), { status: 200 });

  for (const [method, path] of [
    ["GET", "/api/v1/hr/self/leave"],
    ["POST", "/api/v1/hr/self/leave"],
    ["GET", "/api/v1/hr/self/payslips"],
  ] as const) {
    const req = createRequest(method, path);
    const res = createResponse();
    let nextCalled = false;
    await operationsAccessControl(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true, `${method} ${path} should be available for the signed-in employee`);
    assert.equal((res.locals.authUser as { email?: string }).email, "staff@example.com");
  }
});

test("employees without HR management access cannot read the whole payroll register", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "STAFF",
      hotelId: "assigned-hotel",
    },
  }), { status: 200 });

  const req = createRequest("GET", "/api/v1/hr/payroll");
  const res = createResponse();
  let nextCalled = false;
  await operationsAccessControl(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("employee directory read permission alone does not grant access to HR records", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: {
      id: "staff-user",
      role: "STAFF",
      hotelId: "assigned-hotel",
      permissions: { employees: { view: true, create: false, edit: false, delete: false } },
    },
  }), { status: 200 });

  const req = createRequest("GET", "/api/v1/hr/leave");
  const res = createResponse();
  let nextCalled = false;
  await operationsAccessControl(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("HR role can manage HR routes without unrelated property-module permissions", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: { id: "hr-user", role: "HR", hotelId: "assigned-hotel" },
  }), { status: 200 });

  const req = createRequest("POST", "/api/v1/hr/letters");
  const res = createResponse();
  let nextCalled = false;
  await operationsAccessControl(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test("customers cannot use employee self-service HR routes", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    valid: true,
    user: { id: "customer-user", role: "CUSTOMER", email: "guest@example.com" },
  }), { status: 200 });

  const req = createRequest("GET", "/api/v1/hr/self/payslips");
  const res = createResponse();
  let nextCalled = false;
  await operationsAccessControl(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});
