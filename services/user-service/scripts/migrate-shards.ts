/**
 * Non-Destructive Zero-Data-Loss Shard Schema Bootstrap, Copy Migration & Verifier
 *
 * Usage:
 *   npx tsx scripts/migrate-shards.ts --init-schema
 *   npx tsx scripts/migrate-shards.ts --migrate
 *   npx tsx scripts/migrate-shards.ts --verify
 *   npx tsx scripts/migrate-shards.ts --init-schema --migrate --verify
 *
 * Optional cleanup AFTER verification succeeds (only deletes records from source
 * whose canonical hash belongs to another shard):
 *   npx tsx scripts/migrate-shards.ts --verify --prune-source --confirm-verified
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { env } from "../src/config/env.js";
import { ShardRouterService, sanitizeDbHostLabel } from "../src/config/shard-router.service.js";

const CREATE_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS user_profiles (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT,
    "avatarUrl" TEXT,
    city TEXT,
    country TEXT DEFAULT 'India',
    "idProof" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS wishlist_items (
    id TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
    "hotelId" TEXT NOT NULL,
    "hotelName" TEXT NOT NULL,
    "hotelCity" TEXT NOT NULL,
    image TEXT NOT NULL,
    price DOUBLE PRECISION NOT NULL,
    "addedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT wishlist_items_user_hotel_key UNIQUE ("userId", "hotelId")
  )`,
  `CREATE TABLE IF NOT EXISTS user_preferences (
    id TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL UNIQUE REFERENCES user_profiles(id) ON DELETE CASCADE,
    "preferredCity" TEXT,
    "preferredCategory" TEXT DEFAULT 'All',
    "newsletterOptIn" BOOLEAN NOT NULL DEFAULT true,
    "smsAlerts" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_wishlist_items_user_id ON wishlist_items ("userId")`,
];

async function initSchemas(router: ShardRouterService) {
  console.log("\n=== 1. Non-Destructive Schema Initialization (CREATE TABLE IF NOT EXISTS) ===");
  for (const shard of router.getAllShards()) {
    console.log(`  -> Applying user schema to ${shard.name} primary (${shard.primaryHostLabel})`);
    for (const stmt of CREATE_SCHEMA_STATEMENTS) {
      await shard.primaryClient.$executeRawUnsafe(stmt);
    }
    console.log(`  ✓ ${shard.name} ready (existing tables & rows untouched)`);
  }
}

async function migrateFromSource(router: ShardRouterService, sourceUrl: string) {
  console.log(`\n=== 2. Idempotent Zero-Data-Loss Copy Migration ===`);
  console.log(`  Source DB: ${sanitizeDbHostLabel(sourceUrl)}`);
  console.log(`  Target shards: ${router.getAllShards().map((s) => `${s.name} (${s.primaryHostLabel})`).join(", ")}`);

  const sourceClient = new PrismaClient({ datasources: { db: { url: sourceUrl } } });
  await sourceClient.$connect();

  try {
    const batchSize = 100;
    let cursorId: string | undefined;
    let totalUsers = 0;
    const perShardCounts = new Map<number, number>();

    while (true) {
      const batch = await sourceClient.userProfile.findMany({
        take: batchSize,
        ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
        orderBy: { id: "asc" },
        include: { wishlist: true, preferences: true },
      });

      if (batch.length === 0) break;
      cursorId = batch[batch.length - 1].id;

      for (const user of batch) {
        const targetShard = router.getShardForKey(user.id);
        await targetShard.primaryClient.$transaction(async (tx) => {
          await tx.userProfile.upsert({
            where: { id: user.id },
            create: {
              id: user.id,
              email: user.email,
              name: user.name,
              phone: user.phone,
              avatarUrl: user.avatarUrl,
              city: user.city,
              country: user.country,
              idProof: user.idProof,
              createdAt: user.createdAt,
            },
            update: {
              email: user.email,
              name: user.name,
              phone: user.phone,
              avatarUrl: user.avatarUrl,
              city: user.city,
              country: user.country,
              idProof: user.idProof,
            },
          });

          for (const item of user.wishlist) {
            await tx.wishlistItem.upsert({
              where: { userId_hotelId: { userId: item.userId, hotelId: item.hotelId } },
              create: {
                id: item.id,
                userId: item.userId,
                hotelId: item.hotelId,
                hotelName: item.hotelName,
                hotelCity: item.hotelCity,
                image: item.image,
                price: item.price,
                addedAt: item.addedAt,
              },
              update: {
                hotelName: item.hotelName,
                hotelCity: item.hotelCity,
                image: item.image,
                price: item.price,
              },
            });
          }

          if (user.preferences) {
            const pref = user.preferences;
            await tx.userPreference.upsert({
              where: { userId: pref.userId },
              create: {
                id: pref.id,
                userId: pref.userId,
                preferredCity: pref.preferredCity,
                preferredCategory: pref.preferredCategory,
                newsletterOptIn: pref.newsletterOptIn,
                smsAlerts: pref.smsAlerts,
              },
              update: {
                preferredCity: pref.preferredCity,
                preferredCategory: pref.preferredCategory,
                newsletterOptIn: pref.newsletterOptIn,
                smsAlerts: pref.smsAlerts,
              },
            });
          }
        });

        totalUsers++;
        perShardCounts.set(targetShard.id, (perShardCounts.get(targetShard.id) || 0) + 1);
      }
    }

    console.log(`  ✓ Copied/verified ${totalUsers} user profiles without deleting source data.`);
    for (const [shardId, count] of [...perShardCounts.entries()].sort((a, b) => a[0] - b[0])) {
      console.log(`    - shard-${shardId}: ${count} profiles`);
    }
  } finally {
    await sourceClient.$disconnect();
  }
}

async function verifyMigration(router: ShardRouterService, sourceUrl: string): Promise<{ ok: boolean; movableIds: string[] }> {
  console.log(`\n=== 3. Shard Data Integrity Verification ===`);
  const sourceClient = new PrismaClient({ datasources: { db: { url: sourceUrl } } });
  await sourceClient.$connect();

  const movableIds: string[] = [];
  let checked = 0;
  let mismatches = 0;

  try {
    const sourceUsers = await sourceClient.userProfile.findMany({
      include: { wishlist: true, preferences: true },
    });

    for (const src of sourceUsers) {
      checked++;
      const targetShard = router.getShardForKey(src.id);
      const target = await targetShard.primaryClient.userProfile.findUnique({
        where: { id: src.id },
        include: { wishlist: true, preferences: true },
      });

      if (!target) {
        mismatches++;
        console.error(`  ✗ Missing user ${src.id} (${src.email}) on ${targetShard.name}`);
        continue;
      }

      if (target.wishlist.length < src.wishlist.length) {
        mismatches++;
        console.error(
          `  ✗ Wishlist mismatch for ${src.id} on ${targetShard.name}: expected >= ${src.wishlist.length}, got ${target.wishlist.length}`,
        );
        continue;
      }

      if (src.preferences && !target.preferences) {
        mismatches++;
        console.error(`  ✗ Missing preferences for ${src.id} on ${targetShard.name}`);
        continue;
      }

      if (targetShard.id !== 0) {
        movableIds.push(src.id);
      }
    }

    console.log(`  Checked ${checked} source profiles: ${checked - mismatches} matched, ${mismatches} mismatches.`);
    return { ok: mismatches === 0, movableIds };
  } finally {
    await sourceClient.$disconnect();
  }
}

async function pruneSourceSafely(sourceUrl: string, movableIds: string[]) {
  if (movableIds.length === 0) {
    console.log("\n=== 4. Source Prune: No non-shard-0 rows to prune ===");
    return;
  }

  console.log(`\n=== 4. Source Prune (${movableIds.length} verified migrated records) ===`);
  const sourceClient = new PrismaClient({ datasources: { db: { url: sourceUrl } } });
  await sourceClient.$connect();
  try {
    const res = await sourceClient.userProfile.deleteMany({
      where: { id: { in: movableIds } },
    });
    console.log(`  ✓ Pruned ${res.count} already-migrated rows from legacy source DB.`);
  } finally {
    await sourceClient.$disconnect();
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const doInit = args.has("--init-schema");
  const doMigrate = args.has("--migrate") || (!doInit && !args.has("--verify"));
  const doVerify = args.has("--verify") || doMigrate;
  const doPrune = args.has("--prune-source") && args.has("--confirm-verified");

  const router = new ShardRouterService(env.SHARDS);
  await router.onModuleInit();

  const sourceUrl = (process.env.SOURCE_DATABASE_URL || env.SHARDS[0]?.primaryUrl || env.DATABASE_URL).trim();

  try {
    if (doInit) {
      await initSchemas(router);
    }
    if (doMigrate) {
      await migrateFromSource(router, sourceUrl);
    }
    if (doVerify) {
      const verification = await verifyMigration(router, sourceUrl);
      if (!verification.ok) {
        console.error("\n✗ Verification failed! Source data has NOT been modified.");
        process.exitCode = 1;
        return;
      }
      if (doPrune) {
        await pruneSourceSafely(sourceUrl, verification.movableIds);
      } else if (args.has("--prune-source")) {
        console.warn("\n⚠️ Skipping prune: pass both --prune-source and --confirm-verified to remove migrated rows from Shard 0.");
      }
    }
    console.log("\n✅ All shard operations completed safely with zero data loss.");
  } finally {
    await router.onModuleDestroy();
  }
}

main().catch((err) => {
  console.error("Shard migration error:", err);
  process.exit(1);
});
