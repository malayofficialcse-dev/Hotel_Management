"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const auth_service_js_1 = require("../src/services/auth.service.js");
const originalFetch = globalThis.fetch;
(0, node_test_1.afterEach)(() => {
    globalThis.fetch = originalFetch;
});
(0, node_test_1.test)("an employee can bootstrap and sign in with work email and employee code", async () => {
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
    const users = new Map();
    let employeeLookupCalls = 0;
    let createdUserPasswordHash = "";
    const repo = {
        findByEmail: async (email) => users.get(email) || null,
        createUser: async (data) => {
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
    };
    const service = new auth_service_js_1.AuthService(repo, {});
    globalThis.fetch = async (input) => {
        employeeLookupCalls++;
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
    strict_1.default.equal(employeeLookupCalls, 2);
    strict_1.default.equal(await bcryptjs_1.default.compare(employeeCode, createdUserPasswordHash), true);
    strict_1.default.equal(result.user.email, employeeEmail);
    strict_1.default.equal(result.user.employeeCode, employeeCode);
    strict_1.default.equal(result.user.role, "STAFF");
    strict_1.default.ok(result.tokens.accessToken);
});
//# sourceMappingURL=employee-login.test.js.map