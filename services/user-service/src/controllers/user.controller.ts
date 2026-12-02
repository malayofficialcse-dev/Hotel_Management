import { Controller, Get, Patch, Post, Delete, Body, Param, Req, Headers, UnauthorizedException } from "@nestjs/common";
import { UserService } from "../services/user.service.js";
import { UpdateProfileDto, AddWishlistDto, SyncUserProfileDto } from "../models/user.dto.js";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";
import { env } from "../config/env.js";

@Controller("api/v1/users")
export class UserController {
  constructor(private readonly userService: UserService) { }

  private requireUserId(req: AuthenticatedRequest): string {
    const id = req.user?.id;
    if (!id) {
      throw new UnauthorizedException("Authenticated user context is missing");
    }
    return id;
  }

  @Get("health")
  healthCheck() {
    return { status: "UP", service: "user-service", engine: "NestJS + PostgreSQL (Prisma)", port: 8002 };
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
  constructor(private readonly userService: UserService) {}

  @Post("sync")
  syncProfile(@Headers("x-internal-token") internalToken: string | undefined, @Body() dto: SyncUserProfileDto) {
    if (env.INTERNAL_SERVICE_TOKEN && internalToken !== env.INTERNAL_SERVICE_TOKEN) {
      throw new UnauthorizedException("Invalid internal service token");
    }
    return this.userService.syncProfile(dto);
  }
}
