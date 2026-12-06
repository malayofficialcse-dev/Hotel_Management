import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { env, type ShardConfig } from "./env.js";

export interface ReplicaNode {
  index: number;
  url: string;
  hostLabel: string;
  client: PrismaClient;
  unhealthyUntil: number;
  lastError?: string;
}

export interface ShardPool {
  id: number;
  name: string;
  primaryUrl: string;
  primaryHostLabel: string;
  primaryClient: PrismaClient;
  replicas: ReplicaNode[];
  replicaCursor: number;
}

interface HashRingPoint {
  hash: number;
  shardIndex: number;
}

export interface ShardRouteResult {
  shardId: number;
  shardName: string;
  role: "primary" | "replica";
  replicaIndex?: number;
  client: PrismaClient;
}

const VIRTUAL_NODES_PER_SHARD = 128;

/** Deterministic FNV-1a 32-bit hash for consistent shard placement across restarts. */
export function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function sanitizeDbHostLabel(dbUrl: string): string {
  try {
    const parsed = new URL(dbUrl);
    const dbName = parsed.pathname.replace(/^\//, "") || "postgres";
    return `${parsed.hostname}:${parsed.port || "5432"}/${dbName}`;
  } catch {
    return "postgres-node";
  }
}

@Injectable()
export class ShardRouterService implements OnModuleInit, OnModuleDestroy {
  private readonly shards: ShardPool[] = [];
  private readonly shardsById = new Map<number, ShardPool>();
  private readonly hashRing: HashRingPoint[] = [];
  private readonly recentWrites = new Map<string, number>();

  constructor(shardConfigs: ShardConfig[] = env.SHARDS) {
    const configs =
      shardConfigs.length > 0
        ? shardConfigs
        : [
            {
              id: 0,
              name: "shard-0",
              primaryUrl: env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/hotel_users_db",
              replicaUrls: [],
            },
          ];

    configs.forEach((cfg, shardIndex) => {
      const primaryClient = new PrismaClient({
        datasources: { db: { url: cfg.primaryUrl } },
      });

      const replicas: ReplicaNode[] = cfg.replicaUrls.map((url, idx) => ({
        index: idx,
        url,
        hostLabel: sanitizeDbHostLabel(url),
        client: new PrismaClient({ datasources: { db: { url } } }),
        unhealthyUntil: 0,
      }));

      const pool: ShardPool = {
        id: cfg.id,
        name: cfg.name,
        primaryUrl: cfg.primaryUrl,
        primaryHostLabel: sanitizeDbHostLabel(cfg.primaryUrl),
        primaryClient,
        replicas,
        replicaCursor: 0,
      };

      this.shards.push(pool);
      this.shardsById.set(pool.id, pool);

      for (let v = 0; v < VIRTUAL_NODES_PER_SHARD; v++) {
        this.hashRing.push({
          hash: fnv1aHash(`${pool.name}#vnode-${v}`),
          shardIndex,
        });
      }
    });

    this.hashRing.sort((a, b) => a.hash - b.hash);
  }

  async onModuleInit() {
    for (const shard of this.shards) {
      try {
        await shard.primaryClient.$connect();
        console.log(
          `✅ [User Service] ${shard.name} primary connected (${shard.primaryHostLabel}, replicas: ${shard.replicas.length})`,
        );
      } catch (e: any) {
        console.warn(`⚠️ [User Service] ${shard.name} primary notice:`, e?.message || e);
      }

      for (const replica of shard.replicas) {
        try {
          await replica.client.$connect();
          console.log(`✅ [User Service] ${shard.name} replica-${replica.index} connected (${replica.hostLabel})`);
        } catch (e: any) {
          replica.unhealthyUntil = Date.now() + env.REPLICA_COOLDOWN_MS;
          replica.lastError = e?.message || "Connection failed";
          console.warn(
            `⚠️ [User Service] ${shard.name} replica-${replica.index} unavailable (will fail over to primary):`,
            replica.lastError,
          );
        }
      }
    }
  }

  async onModuleDestroy() {
    const disconnects: Promise<void>[] = [];
    for (const shard of this.shards) {
      disconnects.push(shard.primaryClient.$disconnect().catch(() => undefined));
      for (const replica of shard.replicas) {
        disconnects.push(replica.client.$disconnect().catch(() => undefined));
      }
    }
    await Promise.all(disconnects);
  }

  getShardCount(): number {
    return this.shards.length;
  }

  getAllShards(): ShardPool[] {
    return [...this.shards];
  }

  getShardById(shardId: number): ShardPool | undefined {
    return this.shardsById.get(shardId);
  }

  getLegacyOriginShard(): ShardPool {
    return this.shardsById.get(0) ?? this.shards[0];
  }

  /** Consistent-hash ring lookup mapping userId -> target ShardPool. */
  getShardForKey(shardKey: string): ShardPool {
    if (this.shards.length <= 1 || this.hashRing.length === 0) {
      return this.shards[0];
    }

    const keyHash = fnv1aHash(shardKey);
    let low = 0;
    let high = this.hashRing.length - 1;

    while (low <= high) {
      const mid = (low + high) >>> 1;
      if (this.hashRing[mid].hash === keyHash) {
        return this.shards[this.hashRing[mid].shardIndex];
      }
      if (this.hashRing[mid].hash < keyHash) {
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    const wrappedIndex = low < this.hashRing.length ? low : 0;
    return this.shards[this.hashRing[wrappedIndex].shardIndex];
  }

  markWrite(shardKey: string) {
    if (env.REPLICA_RYOW_WINDOW_MS <= 0) return;
    if (this.recentWrites.size > 10000) {
      const now = Date.now();
      for (const [k, exp] of this.recentWrites.entries()) {
        if (exp <= now) this.recentWrites.delete(k);
      }
    }
    this.recentWrites.set(shardKey, Date.now() + env.REPLICA_RYOW_WINDOW_MS);
  }

  shouldPinToPrimary(shardKey: string): boolean {
    const expiresAt = this.recentWrites.get(shardKey);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      this.recentWrites.delete(shardKey);
      return false;
    }
    return true;
  }

  private pickHealthyReplica(shard: ShardPool): ReplicaNode | null {
    if (shard.replicas.length === 0) return null;
    const now = Date.now();
    const total = shard.replicas.length;

    for (let attempt = 0; attempt < total; attempt++) {
      const idx = (shard.replicaCursor + attempt) % total;
      const candidate = shard.replicas[idx];
      if (candidate.unhealthyUntil <= now) {
        shard.replicaCursor = (idx + 1) % total;
        return candidate;
      }
    }
    return null;
  }

  getReadClientForShard(shard: ShardPool, opts?: { forcePrimary?: boolean; shardKey?: string }): ShardRouteResult {
    const pinPrimary = Boolean(opts?.forcePrimary) || (opts?.shardKey ? this.shouldPinToPrimary(opts.shardKey) : false);
    if (!pinPrimary) {
      const replica = this.pickHealthyReplica(shard);
      if (replica) {
        return {
          shardId: shard.id,
          shardName: shard.name,
          role: "replica",
          replicaIndex: replica.index,
          client: replica.client,
        };
      }
    }

    return {
      shardId: shard.id,
      shardName: shard.name,
      role: "primary",
      client: shard.primaryClient,
    };
  }

  getWriteClient(shardKey: string): ShardRouteResult {
    const shard = this.getShardForKey(shardKey);
    return {
      shardId: shard.id,
      shardName: shard.name,
      role: "primary",
      client: shard.primaryClient,
    };
  }

  /** Execute a read against a specific shard's healthy read replica with automatic failover to primary. */
  async executeReadOnShard<T>(
    shard: ShardPool,
    fn: (client: PrismaClient, route: ShardRouteResult) => Promise<T>,
    opts?: { forcePrimary?: boolean; shardKey?: string },
  ): Promise<T> {
    const route = this.getReadClientForShard(shard, opts);
    try {
      return await fn(route.client, route);
    } catch (error) {
      if (route.role === "replica" && route.replicaIndex !== undefined) {
        const node = shard.replicas[route.replicaIndex];
        if (node) {
          node.unhealthyUntil = Date.now() + env.REPLICA_COOLDOWN_MS;
          node.lastError = error instanceof Error ? error.message : String(error);
          console.warn(
            `⚠️ [User Service] ${shard.name} replica-${node.index} read failed; failing over to primary:`,
            node.lastError,
          );
        }
        const primaryRoute: ShardRouteResult = {
          shardId: shard.id,
          shardName: shard.name,
          role: "primary",
          client: shard.primaryClient,
        };
        return fn(primaryRoute.client, primaryRoute);
      }
      throw error;
    }
  }

  /** Route a read by userId to its target shard replica (or primary during RYOW window). */
  async executeRead<T>(
    shardKey: string,
    fn: (client: PrismaClient, route: ShardRouteResult) => Promise<T>,
    opts?: { forcePrimary?: boolean },
  ): Promise<T> {
    const shard = this.getShardForKey(shardKey);
    return this.executeReadOnShard(shard, fn, { ...opts, shardKey });
  }

  /** Route a write by userId to its target shard primary and record RYOW window. */
  async executeWrite<T>(
    shardKey: string,
    fn: (client: PrismaClient, route: ShardRouteResult) => Promise<T>,
  ): Promise<T> {
    const route = this.getWriteClient(shardKey);
    const result = await fn(route.client, route);
    this.markWrite(shardKey);
    return result;
  }

  /** Scatter-gather read across all shards' replicas (for non-shard-key queries like email). */
  async scatterRead<T>(fn: (client: PrismaClient, shard: ShardPool) => Promise<T>): Promise<T[]> {
    const settled = await Promise.allSettled(
      this.shards.map((shard) => this.executeReadOnShard(shard, (client) => fn(client, shard))),
    );
    const results: T[] = [];
    for (const entry of settled) {
      if (entry.status === "fulfilled") {
        results.push(entry.value);
      }
    }
    return results;
  }

  async getTopologyHealth() {
    const now = Date.now();
    const shardSummaries = await Promise.all(
      this.shards.map(async (shard) => {
        const primaryStart = Date.now();
        let primaryStatus: "UP" | "DOWN" = "UP";
        let primaryError: string | undefined;
        let profileCount: number | null = null;
        let wishlistCount: number | null = null;

        try {
          await shard.primaryClient.$queryRawUnsafe("SELECT 1");
          profileCount = await shard.primaryClient.userProfile.count().catch(() => null);
          wishlistCount = await shard.primaryClient.wishlistItem.count().catch(() => null);
        } catch (err: any) {
          primaryStatus = "DOWN";
          primaryError = err?.message || "Primary unreachable";
        }
        const primaryLatencyMs = Date.now() - primaryStart;

        const replicaStatuses = await Promise.all(
          shard.replicas.map(async (rep) => {
            const repStart = Date.now();
            let repStatus: "UP" | "DEGRADED" | "DOWN" = rep.unhealthyUntil > now ? "DEGRADED" : "UP";
            let error: string | undefined;
            try {
              await rep.client.$queryRawUnsafe("SELECT 1");
              rep.unhealthyUntil = 0;
              rep.lastError = undefined;
              repStatus = "UP";
            } catch (err: any) {
              repStatus = "DOWN";
              error = err?.message || "Replica unreachable";
            }
            return {
              index: rep.index,
              host: rep.hostLabel,
              status: repStatus,
              latencyMs: Date.now() - repStart,
              ...(error ? { error } : {}),
            };
          }),
        );

        return {
          shardId: shard.id,
          name: shard.name,
          primary: {
            host: shard.primaryHostLabel,
            status: primaryStatus,
            latencyMs: primaryLatencyMs,
            ...(primaryError ? { error: primaryError } : {}),
          },
          replicas: replicaStatuses,
          counts: {
            profiles: profileCount,
            wishlists: wishlistCount,
          },
        };
      }),
    );

    return {
      strategy: "consistent-hash-fnv1a-v1",
      virtualNodesPerShard: VIRTUAL_NODES_PER_SHARD,
      totalShards: this.shards.length,
      totalReplicas: this.shards.reduce((sum, s) => sum + s.replicas.length, 0),
      zeroDataLoss: {
        legacyShardFallbackEnabled: env.SHARD_FALLBACK_TO_PRIMARY_SHARD,
        lazyCopyOnWriteMigrationEnabled: env.SHARD_LAZY_MIGRATION,
        readYourOwnWritesWindowMs: env.REPLICA_RYOW_WINDOW_MS,
      },
      shards: shardSummaries,
    };
  }
}
