import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import amqp, { Channel, ChannelModel } from "amqplib";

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
    if (!this.channel) {
      this.logger.warn(`RabbitMQ channel not ready; dropping event ${routingKey}`);
      return;
    }
    try {
      const body = Buffer.from(
        JSON.stringify({ ...payload, timestamp: new Date().toISOString() }),
      );
      const accepted = this.channel.publish("hotel_events", routingKey, body, {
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
