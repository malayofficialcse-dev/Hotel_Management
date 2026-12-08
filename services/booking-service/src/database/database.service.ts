import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  readonly pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL must be configured");
    }

    this.pool = new Pool({
      connectionString,
      max: 25,
      idleTimeoutMillis: 30 * 60 * 1000,
      connectionTimeoutMillis: 5000,
    });
  }

  async onModuleInit(): Promise<void> {
    await this.pool.query("SELECT 1");
    const schema = await readFile(resolve(__dirname, "../../sql/schema.sql"), "utf8");
    await this.pool.query(schema);
    this.logger.log("PostgreSQL connected and booking schema is ready");
  }

  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, values);
  }

  connect(): Promise<PoolClient> {
    return this.pool.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
