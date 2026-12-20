import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from "@nestjs/common";
import amqp from "amqplib";
import axios from "axios";
import { env } from "../config/env.js";

@Injectable()
export class RabbitMQService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMQService.name);
  private connection: any = null;
  private channel: any = null;

  async onModuleInit() {
    try {
      this.connection = await amqp.connect(env.RABBITMQ_URL);
      this.channel = await this.connection.createChannel();
      await this.channel.assertExchange("hotel_events", "topic", { durable: true });
      this.logger.log("✅ [Payment Service] Connected to RabbitMQ exchange 'hotel_events'");
    } catch (err: any) {
      this.logger.warn(`⚠️ [Payment Service] RabbitMQ connection failed: ${err.message}. Events will be skipped.`);
    }
  }

  async publish(routingKey: string, payload: any) {
    const event = { ...payload, event_type: payload.event_type || routingKey, timestamp: new Date().toISOString() };
    void this.deliverEmail(event, routingKey);

    if (!this.channel) {
      return;
    }

    try {
      const data = Buffer.from(JSON.stringify(event));

      this.channel.publish("hotel_events", routingKey, data, { persistent: true });
      this.logger.log(`📤 Event published: ${routingKey}`);
    } catch (err: any) {
      this.logger.error(`Failed to publish event ${routingKey}: ${err.message}`);
    }
  }

  private async deliverEmail(event: Record<string, unknown>, routingKey: string): Promise<void> {
    if (!env.MAILER_FUNCTION_URL || !env.MAILER_FUNCTION_TOKEN) {
      this.logger.warn(`Email for ${routingKey} skipped: set MAILER_FUNCTION_URL (or SUPABASE_URL) and MAILER_FUNCTION_TOKEN`);
      return;
    }
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const response = await axios.post(env.MAILER_FUNCTION_URL, event, {
          timeout: 10000,
          headers: { "x-notification-secret": env.MAILER_FUNCTION_TOKEN },
        });
        if (response.data?.accepted === false || response.data?.sent === false) {
          this.logger.warn(`Mailer accepted ${routingKey} without sending: ${response.data?.reason || "no recipient or unsupported event"}`);
        }
        return;
      } catch (error) {
        const retryable = !axios.isAxiosError(error) || !error.response || error.response.status === 429 || error.response.status >= 500;
        const detail = axios.isAxiosError(error)
          ? error.response ? `HTTP ${error.response.status}` : error.message
          : String(error);
        if (!retryable || attempt === 3) {
          this.logger.error(`Mailer delivery failed for ${routingKey} after ${attempt} attempt(s): ${detail}`);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 750));
      }
    }
  }

  async onModuleDestroy() {
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
    } catch {}
  }
}

