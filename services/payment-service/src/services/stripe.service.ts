import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';
import { env } from '../config/env';

@Injectable()
export class StripeService {
  private readonly stripe: Stripe | null;
  private readonly logger = new Logger(StripeService.name);

  constructor() {
    if (env.PAYMENT_MODE === "demo") {
      this.stripe = null;
      return;
    }
    if (!env.STRIPE_SECRET_KEY) {
      if (env.PAYMENT_PROVIDER === "razorpay") {
        this.stripe = null;
        return;
      }
      throw new Error("STRIPE_SECRET_KEY is required when PAYMENT_MODE=stripe.");
    }
    this.stripe = new Stripe(env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-02-24.acacia' as any,
      typescript: true,
    });
  }

  private getStripeClient(): Stripe {
    if (!this.stripe) {
      throw new ServiceUnavailableException("Stripe is disabled in local demo payment mode.");
    }
    return this.stripe;
  }

  async createPaymentIntent(params: {
    amount: number;
    currency: string;
    metadata?: Record<string, string>;
  }): Promise<Stripe.PaymentIntent> {
    const stripe = this.getStripeClient();
    try {
      const paymentIntent = await stripe.paymentIntents.create({
        amount: Math.round(params.amount * 100), // convert to smallest unit (paise for INR)
        currency: params.currency.toLowerCase(),
        metadata: params.metadata || {},
        automatic_payment_methods: { enabled: true },
      });
      this.logger.log(`PaymentIntent created: ${paymentIntent.id}`);
      return paymentIntent;
    } catch (error) {
      if (error instanceof Stripe.errors.StripeAuthenticationError) {
        this.logger.error('Stripe rejected the configured secret key.');
        throw new ServiceUnavailableException(
          'Payment provider credentials are invalid. Configure a valid STRIPE_SECRET_KEY and restart the payment service.',
        );
      }
      if (error instanceof Stripe.errors.StripeConnectionError) {
        this.logger.error('Could not connect to Stripe.');
        throw new ServiceUnavailableException(
          'Could not connect to the payment provider. Check network connectivity and try again.',
        );
      }
      this.logger.error('Failed to create PaymentIntent', error);
      throw error;
    }
  }

  constructWebhookEvent(payload: Buffer, signature: string): Stripe.Event {
    const stripe = this.getStripeClient();
    try {
      return stripe.webhooks.constructEvent(
        payload,
        signature,
        env.STRIPE_WEBHOOK_SECRET,
      );
    } catch (error) {
      this.logger.error('Invalid Stripe webhook signature', error);
      throw error;
    }
  }

  async createRefund(params: {
    paymentIntentId: string;
    amount?: number;
    reason?: Stripe.RefundCreateParams.Reason;
  }): Promise<Stripe.Refund> {
    const stripe = this.getStripeClient();
    try {
      const refund = await stripe.refunds.create({
        payment_intent: params.paymentIntentId,
        ...(params.amount && { amount: Math.round(params.amount * 100) }),
        ...(params.reason && { reason: params.reason }),
      });
      this.logger.log(`Refund created: ${refund.id} for PaymentIntent: ${params.paymentIntentId}`);
      return refund;
    } catch (error) {
      this.logger.error('Failed to create Stripe refund', error);
      throw error;
    }
  }

  async retrievePaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent> {
    return this.getStripeClient().paymentIntents.retrieve(paymentIntentId);
  }
}
