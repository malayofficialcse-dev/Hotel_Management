import assert from "node:assert/strict";
import { test } from "node:test";
import { ServiceUnavailableException } from "@nestjs/common";
import Stripe from "stripe";

test("maps Stripe authentication failures to a safe service error", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_unit_test_key";
  const { StripeService } = await import("./stripe.service.js");
  const service = new StripeService();
  const stripeError = new Stripe.errors.StripeAuthenticationError({
    message: "Invalid API Key provided: sk_test_unit_test_key",
    type: "authentication_error",
    statusCode: 401,
  });

  Object.defineProperty(service, "stripe", {
    value: {
      paymentIntents: {
        create: async () => {
          throw stripeError;
        },
      },
    },
  });

  await assert.rejects(
    () =>
      service.createPaymentIntent({
        amount: 100,
        currency: "inr",
      }),
    (error: unknown) => {
      assert.ok(error instanceof ServiceUnavailableException);
      assert.equal(error.getStatus(), 503);
      assert.doesNotMatch(error.message, /sk_test_unit_test_key/);
      return true;
    },
  );
});
