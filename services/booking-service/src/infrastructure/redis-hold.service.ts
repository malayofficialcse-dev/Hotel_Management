import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createClient } from "redis";

interface HoldRedisClient {
  isOpen: boolean;
  isReady: boolean;
  on(event: "error", listener: (error: Error) => void): unknown;
  connect(): Promise<unknown>;
  disconnect(): Promise<void>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  del(key: string): Promise<number>;
  quit(): Promise<unknown>;
}

@Injectable()
export class RedisHoldService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisHoldService.name);
  private client?: HoldRedisClient;

  async onModuleInit(): Promise<void> {
    const url = process.env.REDIS_URL;
    if (!url) {
      this.logger.warn("REDIS_URL is unset; PostgreSQL will remain authoritative for booking holds");
      return;
    }

    const client = createClient({
      url,
      socket: {
        connectTimeout: 3000,
        reconnectStrategy: (retries) => (retries < 2 ? 200 : false),
      },
    });
    client.on("error", (error) => this.logger.warn(`Redis connection error: ${error.message}`));
    try {
      await client.connect();
      this.client = client;
      this.logger.log("Redis connected");
    } catch (error) {
      this.logger.warn(
        `Redis unavailable; PostgreSQL remains authoritative for booking holds: ${error instanceof Error ? error.message : "connection failed"}`,
      );
      if (client.isOpen) {
        await client.disconnect();
      }
    }
  }

  async setHold(bookingId: string, bookingCode: string, ttlSeconds = 600): Promise<void> {
    if (this.client?.isReady) {
      await this.client.set(`hold:booking:${bookingId}`, bookingCode, { EX: Math.max(1, Math.floor(ttlSeconds)) });
    }
  }

  async removeHold(bookingId: string): Promise<void> {
    if (this.client?.isReady) {
      await this.client.del(`hold:booking:${bookingId}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client?.isOpen) {
      await this.client.quit();
    }
  }
}
