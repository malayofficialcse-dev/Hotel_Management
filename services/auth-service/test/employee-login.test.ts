import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import bcrypt from "bcryptjs";
import { AuthService } from "../src/services/auth.service.js";
import type { AuthRepository } from "../src/repository/auth.repository.js";
import type { GoogleOAuthService } from "../src/services/google-oauth.service.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("an employee can bootstrap and sign in with work email and employee code", async () => {
  const employeeEmail = "staff@hotel.example";
  const employeeCode = "HTL/EMP/0007";
  const employee = {
    email: employeeEmail,
    name: "Hotel Staff",
    employeeCode,
    role: "STAFF",
    isActive: true,
    hotelId: "hotel-1",
    departmentId: "department-1",
    permissions: { rooms: { view: true } },
  };
  const users = new Map<string, Record<string, unknown>>();
  let employeeLookupCalls = 0;
  let createdUserPasswordHash = "";

  const repo = {
    findByEmail: async (email: string) => users.get(email) || null,
    createUser: async (data: { email: string; passwordHash: string; name: string; phone?: string; role?: string }) => {
      createdUserPasswordHash = data.passwordHash;
      const user = {
        id: "staff-user-1",
        ...data,
        isActive: true,
        authProvider: "LOCAL",
      };
      users.set(data.email, user);
      return user;
    },
    saveRefreshToken: async () => undefined,
  } as unknown as AuthRepository;
  const service = new AuthService(repo, {} as GoogleOAuthService);

  globalThis.fetch = async (input, init) => {
    employeeLookupCalls++;
    assert.ok(new Headers(init?.headers).get("x-internal-token"));
    const url = String(input);
    if (url.endsWith(`/api/v1/employees/${encodeURIComponent(employeeEmail)}`)) {
      return new Response(JSON.stringify({ message: "Employee not found" }), { status: 404 });
    }
    if (url.endsWith("/api/v1/employees")) {
      return new Response(JSON.stringify([employee]), { status: 200 });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const result = await service.login({ email: employeeEmail, password: employeeCode });

  assert.equal(employeeLookupCalls, 2);
  assert.equal(await bcrypt.compare(employeeCode, createdUserPasswordHash), true);
  assert.equal(result.user.email, employeeEmail);
  assert.equal(result.user.employeeCode, employeeCode);
  assert.equal(result.user.role, "STAFF");
  assert.ok(result.tokens.accessToken);
});
