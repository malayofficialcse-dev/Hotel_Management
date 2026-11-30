import { Controller, Get, Patch, Post, Delete, Body, Param, Req } from "@nestjs/common";
import type { Request } from "express";
import { UserService } from "../services/user.service.js";
import { UpdateProfileDto, AddWishlistDto } from "../models/user.dto.js";

@Controller("api/v1/users")
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get("health")
  healthCheck() {
    return { status: "UP", service: "user-service", engine: "NestJS + PostgreSQL (Prisma)", port: 8002 };
  }

  @Get("me")
  getProfile(@Req() request: Request & { user?: { id: string } }) {
    const id = request.user!.id;
    return this.userService.getProfile(id);
  }

  @Patch("me")
  updateProfile(@Req() request: Request & { user?: { id: string } }, @Body() dto: UpdateProfileDto) {
    const id = request.user!.id;
    return this.userService.updateProfile(id, dto);
  }

  @Get("me/wishlist")
  getWishlist(@Req() request: Request & { user?: { id: string } }) {
    const id = request.user!.id;
    return this.userService.getWishlist(id);
  }

  @Post("me/wishlist")
  addToWishlist(@Req() request: Request & { user?: { id: string } }, @Body() dto: AddWishlistDto) {
    const id = request.user!.id;
    return this.userService.addToWishlist(id, dto);
  }

  @Delete("me/wishlist/:hotelId")
  removeFromWishlist(@Req() request: Request & { user?: { id: string } }, @Param("hotelId") hotelId: string) {
    const id = request.user!.id;
    return this.userService.removeFromWishlist(id, hotelId);
  }
}

