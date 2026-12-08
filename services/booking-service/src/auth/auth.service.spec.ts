import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import axios from "axios";
import { AuthService } from "./auth.service";

const originalPost = axios.post;

afterEach(() => {
  axios.post = originalPost;
});

test("booking auth preserves permissions from the validated access token", async () => {
  const permissions = { reservations: { view: true } };
  axios.post = (() => Promise.resolve({
    status: 200,
    data: {
      valid: true,
      user: {
        id: "b0000000-0000-4000-8000-000000000001",
        email: "staff@hotel.example",
        role: "CUSTOM",
        hotelId: "hotel-1",
        permissions,
      },
    },
  })) as unknown as typeof axios.post;

  const authService = new AuthService();
  const user = await authService.validateToken("test-token");

  assert.deepEqual(user.permissions, permissions);
});
