import { Controller, Get, Patch, Post, Delete, Body, Param, Req, UnauthorizedException } from "@nestjs/common";
import { UserService } from "../services/user.service.js";
import { UpdateProfileDto, AddWishlistDto } from "../models/user.dto.js";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";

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
