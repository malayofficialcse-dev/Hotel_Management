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
    const configuredNotificationUrl = process.env.NOTIFICATION_SERVICE_URL || (process.env.MAILER_FUNCTION_TOKEN && process.env.SUPABASE_URL ? `${process.env.SUPABASE_URL}/functions/v1/mailer` : "http://127.0.0.1:8010");
    const notificationUrl = configuredNotificationUrl.replace(/\/+$/, "");
    void axios.post(`${notificationUrl}/events`, body, { timeout: 10000, headers: process.env.MAILER_FUNCTION_TOKEN ? { "x-notification-secret": process.env.MAILER_FUNCTION_TOKEN } : undefined }).catch((error) => {
      const detail = axios.isAxiosError(error) ? error.message : String(error);
      this.logger.warn(`Email notification service unavailable for ${routingKey}: ${detail}`);
    });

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

  async onModuleDestroy(): Promise<void> {
    if (this.channel) {
      await this.channel.close();
    }
    if (this.connection) {
      await this.connection.close();
    }
  }
}
