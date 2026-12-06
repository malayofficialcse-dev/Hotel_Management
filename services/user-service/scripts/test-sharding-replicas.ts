import assert from "node:assert/strict";
import { ShardRouterService } from "../src/config/shard-router.service.js";
import { UserRepository } from "../src/repository/user.repository.js";

function createFakeStore() {
  return {
    profiles: new Map<string, any>(),
    wishlists: new Map<string, any[]>(),
    preferences: new Map<string, any>(),
  };
}

function makeFakeClient(store: ReturnType<typeof createFakeStore>, opts?: { failReads?: boolean }) {
  const client: any = {
    async $connect() {},
    async $disconnect() {},
    async $queryRawUnsafe() {
      if (opts?.failReads) throw new Error("Simulated replica outage");
      return [{ "?column?": 1 }];
    },
    async $transaction(fn: (tx: any) => Promise<any>) {
      return fn(client);
    },
    userProfile: {
      async findUnique({ where, include, select }: any) {
        if (opts?.failReads) throw new Error("Simulated replica read error");
        let row: any = null;
        if (where.id) row = store.profiles.get(where.id) || null;
        else if (where.email) row = [...store.profiles.values()].find((p) => p.email === where.email) || null;
        if (!row) return null;
        if (select) return { id: row.id };
        return {
          ...row,
          ...(include?.wishlist ? { wishlist: [...(store.wishlists.get(row.id) || [])] } : {}),
          ...(include?.preferences ? { preferences: store.preferences.get(row.id) || null } : {}),
        };
      },
      async upsert({ where, create, update }: any) {
        const existing = store.profiles.get(where.id);
        const next = existing ? { ...existing, ...update } : { ...create, createdAt: create.createdAt || new Date() };
        store.profiles.set(next.id, next);
        return next;
      },
      async update({ where, data }: any) {
        const existing = store.profiles.get(where.id);
        if (!existing) throw new Error("Record not found");
        const next = { ...existing, ...data };
        store.profiles.set(where.id, next);
        return next;
      },
      async count() {
        return store.profiles.size;
      },
    },
    wishlistItem: {
      async findMany({ where }: any) {
        if (opts?.failReads) throw new Error("Simulated replica read error");
        return [...(store.wishlists.get(where.userId) || [])];
      },
      async upsert({ where, create, update }: any) {
        const { userId, hotelId } = where.userId_hotelId;
        const list = store.wishlists.get(userId) || [];
        const idx = list.findIndex((i) => i.hotelId === hotelId);
        const next = idx >= 0 ? { ...list[idx], ...update } : { id: `w-${hotelId}`, ...create };
        if (idx >= 0) list[idx] = next;
        else list.push(next);
        store.wishlists.set(userId, list);
        return next;
      },
      async delete({ where }: any) {
        const { userId, hotelId } = where.userId_hotelId;
        const list = store.wishlists.get(userId) || [];
        store.wishlists.set(
          userId,
          list.filter((i) => i.hotelId !== hotelId),
        );
        return { hotelId };
      },
      async count() {
        let total = 0;
        for (const list of store.wishlists.values()) total += list.length;
        return total;
      },
    },
    userPreference: {
      async upsert({ where, create, update }: any) {
        const existing = store.preferences.get(where.userId);
        const next = existing ? { ...existing, ...update } : { ...create };
        store.preferences.set(where.userId, next);
        return next;
      },
    },
  };
  return client;
}

async function runTests() {
  // 1. Test Consistent Hash Distribution across 2 Shards
  const router = new ShardRouterService([
    { id: 0, name: "shard-0", primaryUrl: "postgresql://localhost:5440/hotel_users_db", replicaUrls: ["postgresql://localhost:5441/hotel_users_db"] },
    { id: 1, name: "shard-1", primaryUrl: "postgresql://localhost:5442/hotel_users_db", replicaUrls: ["postgresql://localhost:5443/hotel_users_db"] },
  ]);

  const shard0Store = createFakeStore();
  const shard1Store = createFakeStore();
  const shard0Primary = makeFakeClient(shard0Store);
  const shard0Replica = makeFakeClient(shard0Store);
  const shard1Primary = makeFakeClient(shard1Store);
  const shard1FailingReplica = makeFakeClient(shard1Store, { failReads: true });

  const s0 = router.getShardById(0)!;
  const s1 = router.getShardById(1)!;
  s0.primaryClient = shard0Primary;
  s0.replicas[0].client = shard0Replica;
  s1.primaryClient = shard1Primary;
  s1.replicas[0].client = shard1FailingReplica;

  // Find a userId that hashes to shard 1 and a userId that hashes to shard 0
  let userOnShard0 = "";
  let userOnShard1 = "";
  for (let i = 0; i < 200; i++) {
    const id = `user-uuid-${i}`;
    const shard = router.getShardForKey(id);
    if (shard.id === 0 && !userOnShard0) userOnShard0 = id;
    if (shard.id === 1 && !userOnShard1) userOnShard1 = id;
    if (userOnShard0 && userOnShard1) break;
  }
  assert.ok(userOnShard0 && userOnShard1, "Expected FNV-1a consistent hash ring to distribute users across shard-0 and shard-1");

  // 2. Test Zero-Data-Loss Fallback: legacy user stored ONLY on Shard 0 even though hash routes to Shard 1
  shard0Store.profiles.set(userOnShard1, {
    id: userOnShard1,
    email: "legacy.guest@example.com",
    name: "Legacy Guest",
    phone: "+91 99999 00001",
    country: "India",
  });
  shard0Store.wishlists.set(userOnShard1, [
    { id: "w-goa", userId: userOnShard1, hotelId: "palm-house", hotelName: "The Palm House", hotelCity: "Goa", image: "/img.jpg", price: 12000 },
  ]);
  shard0Store.preferences.set(userOnShard1, { id: "pref-1", userId: userOnShard1, preferredCity: "Goa", preferredCategory: "Beach resorts", newsletterOptIn: true, smsAlerts: true });

  const repo = new UserRepository(router);

  // Even with Shard 1 replica failing + Shard 1 empty, read fails over to Shard 1 primary -> sees missing -> falls back to Shard 0!
  const foundProfile = await repo.findById(userOnShard1);
  assert.equal(foundProfile?.email, "legacy.guest@example.com", "Dual-read fallback must preserve legacy Shard 0 profile");
  assert.equal(foundProfile?.wishlist.length, 1, "Dual-read fallback must preserve legacy wishlist");

  const foundWishlist = await repo.getWishlist(userOnShard1);
  assert.equal(foundWishlist.length, 1, "Wishlist fallback must return legacy items");

  // 3. Test Lazy Copy-on-Write Migration on Update (must copy wishlist & preferences to Shard 1 AND keep Shard 0 intact!)
  const updated = await repo.updateProfile(userOnShard1, { city: "Panaji" });
  assert.equal(updated.city, "Panaji");
  assert.ok(shard1Store.profiles.has(userOnShard1), "Target shard-1 must now hold migrated profile");
  assert.equal(shard1Store.wishlists.get(userOnShard1)?.length, 1, "Target shard-1 must hold copied wishlist");
  assert.equal(shard1Store.preferences.get(userOnShard1)?.preferredCity, "Goa", "Target shard-1 must hold copied preferences");
  assert.ok(shard0Store.profiles.has(userOnShard1), "Legacy Shard 0 record must remain untouched (non-destructive)");

  // 4. Test Read-Your-Own-Writes (RYOW) Primary Pinning right after write
  assert.equal(router.shouldPinToPrimary(userOnShard1), true, "RYOW should pin immediate reads to Primary after write");
  const readRouteAfterWrite = router.getReadClientForShard(s0, { shardKey: userOnShard0 });
  assert.equal(readRouteAfterWrite.role, "replica", "Unwritten key should read from healthy Read Replica");
  await router.executeWrite(userOnShard0, (client) => client.userProfile.upsert({ where: { id: userOnShard0 }, create: { id: userOnShard0, email: "u0@example.com", name: "User Zero" }, update: {} }));
  const routePinned = router.getReadClientForShard(s0, { shardKey: userOnShard0 });
  assert.equal(routePinned.role, "primary", "Recently written user must read from Primary inside RYOW window");

  // 5. Test Scatter-Gather Email Lookup across Shards
  const byEmail = await repo.findByEmail("legacy.guest@example.com");
  assert.equal(byEmail?.id, userOnShard1, "Scatter-gather email lookup should resolve user across shards");

  // 6. Test Topology Health with simulated Shard 1 replica outage
  const health = await router.getTopologyHealth();
  assert.equal(health.totalShards, 2);
  assert.equal(health.shards[0].replicas[0].status, "UP");
  assert.equal(health.shards[1].replicas[0].status, "DOWN");
  assert.equal(health.shards[1].primary.status, "UP");

  console.log("✅ All user-service sharding, replica routing, failover, RYOW & zero-data-loss tests passed!");
}

runTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
