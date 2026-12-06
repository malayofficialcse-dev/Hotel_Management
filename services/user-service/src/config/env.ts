import dotenv from "dotenv";
dotenv.config({ override: process.env.NODE_ENV !== "production" });

export interface ShardConfig {
  id: number;
  name: string;
  primaryUrl: string;
  replicaUrls: string[];
}

function parseUrlList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseShardTopology(): ShardConfig[] {
  const jsonSpec = process.env.USER_DB_SHARDS?.trim();
  if (jsonSpec) {
    try {
      const parsed = JSON.parse(jsonSpec) as Array<{
        id?: number;
        name?: string;
        primaryUrl?: string;
        replicaUrls?: string[];
      }>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed
          .filter((item) => typeof item.primaryUrl === "string" && item.primaryUrl.trim().length > 0)
          .map((item, idx) => ({
            id: typeof item.id === "number" ? item.id : idx,
            name: item.name || `shard-${typeof item.id === "number" ? item.id : idx}`,
            primaryUrl: item.primaryUrl!.trim(),
            replicaUrls: Array.isArray(item.replicaUrls)
              ? item.replicaUrls.map((u) => u.trim()).filter(Boolean)
              : [],
          }))
          .sort((a, b) => a.id - b.id);
        if (valid.length > 0) return valid;
      }
    } catch (error) {
      console.warn(
        "[User Service] Invalid USER_DB_SHARDS JSON; falling back to SHARD_N_* / DATABASE_URL env vars:",
        error instanceof Error ? error.message : error,
      );
    }
  }

  const shards: ShardConfig[] = [];
  const defaultPrimary = (process.env.DATABASE_URL || "").trim();
  const defaultReplicas = parseUrlList(
    process.env.DATABASE_REPLICA_URLS || process.env.DATABASE_REPLICA_URL || process.env.READ_REPLICA_URL,
  );

  const indices = new Set<number>([0]);
  for (const key of Object.keys(process.env)) {
    const match = /^SHARD_(\d+)_PRIMARY_URL$/.exec(key);
    if (match && process.env[key]?.trim()) {
      indices.add(Number(match[1]));
    }
  }

  const sortedIndices = [...indices].sort((a, b) => a - b);
  for (const id of sortedIndices) {
    const explicitPrimary = process.env[`SHARD_${id}_PRIMARY_URL`]?.trim();
    const primaryUrl = explicitPrimary || (id === 0 ? defaultPrimary : "");
    if (!primaryUrl) continue;

    const explicitReplicas = parseUrlList(
      process.env[`SHARD_${id}_REPLICA_URLS`] || process.env[`SHARD_${id}_REPLICA_URL`],
    );
    const replicaUrls = explicitReplicas.length > 0 ? explicitReplicas : id === 0 ? defaultReplicas : [];

    shards.push({
      id,
      name: `shard-${id}`,
      primaryUrl,
      replicaUrls,
    });
  }

  if (shards.length === 0 && defaultPrimary) {
    shards.push({
      id: 0,
      name: "shard-0",
      primaryUrl: defaultPrimary,
      replicaUrls: defaultReplicas,
    });
  }

  return shards;
}

export const env = {
  PORT: parseInt(process.env.PORT || "8002", 10),
  DATABASE_URL: process.env.DATABASE_URL || "",
  AUTH_SERVICE_URL: process.env.AUTH_SERVICE_URL || "http://localhost:8001",
  INTERNAL_SERVICE_TOKEN: process.env.INTERNAL_SERVICE_TOKEN || "",
  SHARDS: parseShardTopology(),
  SHARD_FALLBACK_TO_PRIMARY_SHARD: process.env.SHARD_FALLBACK_TO_PRIMARY_SHARD !== "false",
  SHARD_LAZY_MIGRATION: process.env.SHARD_LAZY_MIGRATION !== "false",
  REPLICA_RYOW_WINDOW_MS: parseInt(process.env.REPLICA_RYOW_WINDOW_MS || "3000", 10),
  REPLICA_COOLDOWN_MS: parseInt(process.env.REPLICA_COOLDOWN_MS || "30000", 10),
};

