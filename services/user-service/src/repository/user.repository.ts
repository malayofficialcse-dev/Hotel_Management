import { Inject, Injectable } from "@nestjs/common";
import { env } from "../config/env.js";
import { ShardRouterService } from "../config/shard-router.service.js";

@Injectable()
export class UserRepository {
  constructor(@Inject(ShardRouterService) private readonly router: ShardRouterService) {}

  /**
   * Non-destructive lazy copy-on-write migration:
   * If a user's legacy data still lives on Shard 0 (pre-sharding DATABASE_URL),
   * idempotently copy their profile, wishlist, and preferences to their target shard
   * before mutating—preserving existing data without deleting Shard 0 prematurely.
   */
  async ensureMigratedToTargetShard(userId: string): Promise<{ migrated: boolean; targetShardId: number }> {
    const targetShard = this.router.getShardForKey(userId);
    const legacyShard = this.router.getLegacyOriginShard();

    if (targetShard.id === legacyShard.id || !env.SHARD_LAZY_MIGRATION) {
      return { migrated: false, targetShardId: targetShard.id };
    }

    const existsOnTarget = await targetShard.primaryClient.userProfile.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (existsOnTarget) {
      return { migrated: false, targetShardId: targetShard.id };
    }

    let legacyRecord: Awaited<ReturnType<typeof legacyShard.primaryClient.userProfile.findUnique<{
      where: { id: string };
      include: { wishlist: true; preferences: true };
    }>>> = null;

    try {
      legacyRecord = await legacyShard.primaryClient.userProfile.findUnique({
        where: { id: userId },
        include: { wishlist: true, preferences: true },
      });
    } catch {
      return { migrated: false, targetShardId: targetShard.id };
    }

    if (!legacyRecord) {
      return { migrated: false, targetShardId: targetShard.id };
    }

    await targetShard.primaryClient.$transaction(async (tx) => {
      await tx.userProfile.upsert({
        where: { id: legacyRecord!.id },
        create: {
          id: legacyRecord!.id,
          email: legacyRecord!.email,
          name: legacyRecord!.name,
          phone: legacyRecord!.phone,
          avatarUrl: legacyRecord!.avatarUrl,
          city: legacyRecord!.city,
          country: legacyRecord!.country,
          idProof: legacyRecord!.idProof,
          createdAt: legacyRecord!.createdAt,
        },
        update: {
          email: legacyRecord!.email,
          name: legacyRecord!.name,
          phone: legacyRecord!.phone,
          avatarUrl: legacyRecord!.avatarUrl,
          city: legacyRecord!.city,
          country: legacyRecord!.country,
          idProof: legacyRecord!.idProof,
        },
      });

      for (const item of legacyRecord!.wishlist) {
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

      if (legacyRecord!.preferences) {
        const pref = legacyRecord!.preferences;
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

    this.router.markWrite(userId);
    return { migrated: true, targetShardId: targetShard.id };
  }

  async findById(id: string) {
    const targetShard = this.router.getShardForKey(id);
    const profile = await this.router.executeRead(id, (client) =>
      client.userProfile.findUnique({
        where: { id },
        include: { wishlist: true, preferences: true },
      }),
    );

    if (profile) return profile;

    // Dual-read fallback to Shard 0 so existing unmigrated records are never lost
    const legacyShard = this.router.getLegacyOriginShard();
    if (targetShard.id !== legacyShard.id && env.SHARD_FALLBACK_TO_PRIMARY_SHARD) {
      return this.router
        .executeReadOnShard(legacyShard, (client) =>
          client.userProfile.findUnique({
            where: { id },
            include: { wishlist: true, preferences: true },
          }),
        )
        .catch(() => null);
    }

    return null;
  }

  async findByEmail(email: string) {
    const matches = await this.router.scatterRead((client) =>
      client.userProfile.findUnique({ where: { email } }),
    );
    return matches.find(Boolean) ?? null;
  }

  async upsertProfile(id: string, email: string, name: string, phone?: string, avatarUrl?: string) {
    await this.ensureMigratedToTargetShard(id);
    return this.router.executeWrite(id, (client) =>
      client.userProfile.upsert({
        where: { id },
        create: { id, email, name, phone, avatarUrl },
        update: {
          email,
          name,
          ...(phone !== undefined ? { phone } : {}),
          ...(avatarUrl !== undefined ? { avatarUrl } : {}),
        },
      }),
    );
  }

  async updateProfile(id: string, data: any) {
    await this.ensureMigratedToTargetShard(id);
    return this.router.executeWrite(id, (client) =>
      client.userProfile.update({
        where: { id },
        data,
      }),
    );
  }

  async getWishlist(userId: string) {
    const targetShard = this.router.getShardForKey(userId);
    const result = await this.router.executeRead(userId, async (client) => {
      const [profile, items] = await Promise.all([
        client.userProfile.findUnique({ where: { id: userId }, select: { id: true } }),
        client.wishlistItem.findMany({
          where: { userId },
          orderBy: { addedAt: "desc" },
        }),
      ]);
      return { hasProfile: Boolean(profile), items };
    });

    if (result.hasProfile || result.items.length > 0) {
      return result.items;
    }

    const legacyShard = this.router.getLegacyOriginShard();
    if (targetShard.id !== legacyShard.id && env.SHARD_FALLBACK_TO_PRIMARY_SHARD) {
      return this.router
        .executeReadOnShard(legacyShard, (client) =>
          client.wishlistItem.findMany({
            where: { userId },
            orderBy: { addedAt: "desc" },
          }),
        )
        .catch(() => []);
    }

    return [];
  }

  async addToWishlist(userId: string, data: any) {
    await this.ensureMigratedToTargetShard(userId);
    return this.router.executeWrite(userId, (client) =>
      client.wishlistItem.upsert({
        where: { userId_hotelId: { userId, hotelId: data.hotelId } },
        create: { userId, ...data },
        update: data,
      }),
    );
  }

  async removeFromWishlist(userId: string, hotelId: string) {
    await this.ensureMigratedToTargetShard(userId);
    return this.router.executeWrite(userId, (client) =>
      client.wishlistItem
        .delete({
          where: { userId_hotelId: { userId, hotelId } },
        })
        .catch(() => null),
    );
  }

  async getTopologyHealth() {
    return this.router.getTopologyHealth();
  }

  async deleteProfileEverywhere(userId: string) {
    const results = await Promise.all(this.router.getAllShards().map(async (shard) => {
      const deleted = await shard.primaryClient.userProfile.deleteMany({ where: { id: userId } });
      await shard.primaryClient.wishlistItem.deleteMany({ where: { userId } });
      await shard.primaryClient.userPreference.deleteMany({ where: { userId } });
      return deleted.count;
    }));
    return { deletedProfiles: results.reduce((sum, count) => sum + count, 0) };
  }
}

