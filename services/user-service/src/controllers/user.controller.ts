import { Controller, Get, Patch, Post, Delete, Body, Param, Req, Headers, UnauthorizedException, Inject } from "@nestjs/common";
import { UserService } from "../services/user.service.js";
import { UpdateProfileDto, AddWishlistDto, SyncUserProfileDto } from "../models/user.dto.js";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { env } from "../config/env.js";

@Controller("api/v1/users")
export class UserController {
  constructor(@Inject(UserService) private readonly userService: UserService) { }

  private requireUserId(req: AuthenticatedRequest): string {
    const id = req.user?.id;
    if (!id) {
      throw new UnauthorizedException("Authenticated user context is missing");
    }
    return id;
  }

  @Get("health")
  async healthCheck() {
    const topology = await this.userService.getTopologyHealth();
    return {
      status: topology.shards.every((s) => s.primary.status === "UP") ? "UP" : "DEGRADED",
      service: "user-service",
      engine: "NestJS + Sharded PostgreSQL + Read Replicas (Prisma)",
      port: env.PORT,
      topology: {
        strategy: topology.strategy,
        totalShards: topology.totalShards,
        totalReplicas: topology.totalReplicas,
        zeroDataLoss: topology.zeroDataLoss,
        shards: topology.shards,
      },
    };
  }

  @Get("me")
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.userService.getProfile(this.requireUserId(req));
  }

  @Patch("me")
  updateProfile(@Req() req: AuthenticatedRequest, @Body() dto: UpdateProfileDto) {
    return this.userService.updateProfile(this.requireUserId(req), dto);
  }

  @Get("me/wishlist")
  getWishlist(@Req() req: AuthenticatedRequest) {
    return this.userService.getWishlist(this.requireUserId(req));
  }

  @Post("me/wishlist")
  addToWishlist(@Req() req: AuthenticatedRequest, @Body() dto: AddWishlistDto) {
    return this.userService.addToWishlist(this.requireUserId(req), dto);
  }

  @Delete("me/wishlist/:hotelId")
  removeFromWishlist(@Req() req: AuthenticatedRequest, @Param("hotelId") hotelId: string) {
    return this.userService.removeFromWishlist(this.requireUserId(req), hotelId);
  }
}

@Controller("internal/users")
export class InternalUserController {
  constructor(@Inject(UserService) private readonly userService: UserService) {}

  private assertInternalAuth(internalToken: string | undefined) {
    if (env.INTERNAL_SERVICE_TOKEN && internalToken !== env.INTERNAL_SERVICE_TOKEN) {
      throw new UnauthorizedException("Invalid internal service token");
    }
  }

  @Post("sync")
  syncProfile(@Headers("x-internal-token") internalToken: string | undefined, @Body() dto: SyncUserProfileDto) {
    this.assertInternalAuth(internalToken);
    return this.userService.syncProfile(dto);
  }

  @Delete(":userId")
  deleteAccount(@Headers("x-internal-token") internalToken: string | undefined, @Param("userId") userId: string) {
    this.assertInternalAuth(internalToken);
    return this.userService.deleteAccountProfile(userId);
  }

  @Get("topology")
  getTopology(@Headers("x-internal-token") internalToken: string | undefined) {
    this.assertInternalAuth(internalToken);
    return this.userService.getTopologyHealth();
  }

  @Post("migrate/:userId")
  migrateUser(
    @Headers("x-internal-token") internalToken: string | undefined,
    @Param("userId") userId: string,
  ) {
    this.assertInternalAuth(internalToken);
    return this.userService.migrateUser(userId);
  }
}
