import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import amqp, { Channel, ChannelModel } from "amqplib";
import axios from "axios";

@Injectable()
export class RabbitMqPublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqPublisherService.name);
  private connection?: ChannelModel;
  private channel?: Channel;

  async onModuleInit(): Promise<void> {
    const url = process.env.RABBITMQ_URL;
    if (!url) {
      this.logger.warn("RABBITMQ_URL is unset; booking events will be skipped");
      return;
    }

    try {
      const connection = await amqp.connect(url);
      const channel = await connection.createChannel();
      await channel.assertExchange("hotel_events", "topic", { durable: true });
      connection.on("error", (error) =>
        this.logger.warn(`RabbitMQ connection error: ${error.message}`),
      );
      connection.on("close", () => {
        this.channel = undefined;
        this.connection = undefined;
        this.logger.warn("RabbitMQ connection closed; booking events will be skipped");
      });
      this.connection = connection;
      this.channel = channel;
      this.logger.log("Connected to RabbitMQ exchange 'hotel_events'");
    } catch (error) {
      const detail =
        error instanceof Error
          ? `${error.name}${error.message ? `: ${error.message}` : ""}`
          : String(error);
      this.logger.warn(
        `RabbitMQ unavailable; booking events will be skipped: ${detail}`,
      );
      this.channel = undefined;
      this.connection = undefined;
    }
  }

  async publish(routingKey: string, payload: Record<string, unknown>): Promise<void> {
    const body: Record<string, unknown> = { ...payload, event_type: payload.event_type || routingKey, timestamp: new Date().toISOString() };
    void this.deliverEmail(body, routingKey);

    if (!this.channel) {
      return;
    }
    try {
      const { qrToken: _qrToken, ...rabbitBody } = body;
      const eventBody = Buffer.from(JSON.stringify(rabbitBody));
      const accepted = this.channel.publish("hotel_events", routingKey, eventBody, {
        contentType: "application/json",
        persistent: true,
      });
      if (!accepted) {
        this.logger.warn(`RabbitMQ write buffer is full for event ${routingKey}`);
      }
    } catch (error) {
      this.logger.error(
        `Failed to publish booking event ${routingKey}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async publishGuestNotificationUpdate(userId: string): Promise<void> {
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const apiKey = process.env.SUPABASE_SECRET_KEY;
    if (!url || !apiKey) return;

    const topic = `guest-notifications:${userId}`;
    try {
      const response = await axios.post(
        `${url.replace(/\/+$/, "")}/realtime/v1/api/broadcast/${encodeURIComponent(topic)}/events/notification_updated?private=true`,
        { updatedAt: new Date().toISOString() },
        { timeout: 5000, headers: { apikey: apiKey, "Content-Type": "application/json" } },
      );
      if (response.status < 200 || response.status >= 300) {
        this.logger.warn(`Realtime notification broadcast returned HTTP ${response.status}`);
      }
    } catch (error) {
      this.logger.warn(`Realtime notification broadcast failed: ${axios.isAxiosError(error) ? error.message : String(error)}`);
    }
  }

  private async deliverEmail(body: Record<string, unknown>, routingKey: string): Promise<void> {
    const configuredUrl = process.env.MAILER_FUNCTION_URL ||
      (process.env.SUPABASE_URL ? `${process.env.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/mailer/events` : "");
    const token = process.env.MAILER_FUNCTION_TOKEN;
    if (!configuredUrl || !token) {
      this.logger.warn(`Email for ${routingKey} skipped: set MAILER_FUNCTION_URL (or SUPABASE_URL) and MAILER_FUNCTION_TOKEN`);
      return;
    }

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const response = await axios.post(configuredUrl, body, {
          timeout: 10000,
          headers: { "x-notification-secret": token },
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

  async onModuleDestroy(): Promise<void> {
    if (this.channel) {
      await this.channel.close();
    }
    if (this.connection) {
      await this.connection.close();
    }
  }
}
