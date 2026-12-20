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
    void axios.post(`${env.NOTIFICATION_SERVICE_URL.replace(/\/+$/, "")}/events`, event, { timeout: 10000, headers: env.MAILER_FUNCTION_TOKEN ? { "x-notification-secret": env.MAILER_FUNCTION_TOKEN } : undefined }).catch((err: any) => {
      this.logger.warn(`Email notification service unavailable for ${routingKey}: ${err.message}`);
    });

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

  async onModuleDestroy() {
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
    } catch {}
  }
}

