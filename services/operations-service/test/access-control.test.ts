import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Request, Response } from "express";
import { operationsAccessControl } from "../src/middleware/access-control.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createRequest(
  method: string,
  path: string,
  query: Record<string, string> = {},
  body?: Record<string, unknown>,
) {
  return {
    method,
    path,
    query,
    body,
    header: (name: string) => name.toLowerCase() === "authorization" ? "Bearer test-token" : undefined,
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

test("preset property roles can read only their assigned property's lists", async () => {
  const roles = [
    "HOTEL_ADMIN",
    "HOTEL_MANAGER",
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
