import { Controller, Post, Body, Get, Patch, Headers, Query, Res, UnauthorizedException, HttpCode, HttpStatus, Inject } from "@nestjs/common";
import type { Response } from "express";
import { AuthService } from "../services/auth.service.js";
import { RegisterDto, LoginDto, RefreshTokenDto, UpdateProfileDto, GoogleCallbackDto, GoogleTokenDto } from "../models/auth.dto.js";
import { env } from "../config/env.js";

@Controller()
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) { }

  @Get("health")
  healthCheck() {
    return { status: "UP", service: "auth-service", engine: "NestJS + Prisma + PostgreSQL", port: 8001 };
  }

  @Get("api/v1/auth/health")
  apiHealthCheck() {
    return { status: "UP", service: "auth-service", engine: "NestJS + Prisma + PostgreSQL", port: 8001 };
  }

  @Post("api/v1/auth/register")
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post("api/v1/auth/login")
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Get("api/v1/auth/google/url")
  getGoogleAuthUrl(@Query("returnUrl") returnUrl?: string) {
    return this.authService.getGoogleAuthUrl(returnUrl);
  }

  @Get("api/v1/auth/google")
  async redirectToGoogle(@Query("returnUrl") returnUrl: string | undefined, @Res() res: Response) {
    const result = await this.authService.getGoogleAuthUrl(returnUrl);
    if (!result.configured || !result.authUrl) {
      return res.redirect(
        `${env.CLIENT_URL}/auth/login?error=${encodeURIComponent(result.message || "Google OAuth is not configured")}`,
      );
    }
    return res.redirect(result.authUrl);
  }

  @Post("api/v1/auth/google/callback")
  @HttpCode(HttpStatus.OK)
  googleCallback(@Body() dto: GoogleCallbackDto) {
    return this.authService.loginWithGoogleCallback(dto.code, dto.state);
  }

  @Post("api/v1/auth/google/token")
  @HttpCode(HttpStatus.OK)
  googleToken(@Body() dto: GoogleTokenDto) {
    return this.authService.loginWithGoogleIdToken(dto.idToken, dto.returnUrl);
  }

  @Post("api/v1/auth/refresh")
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshToken(dto.refreshToken);
  }

  // Public/Gateway validation endpoint via GET
  @Get("api/v1/auth/validate")
  validateGet(@Headers("authorization") authHeader?: string) {
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException("Missing Bearer token");
    }
    const token = authHeader.split(" ")[1];
    return this.authService.validateToken(token);
  }

  // Public/Gateway validation endpoint via POST
  @Post("api/v1/auth/validate")
  @HttpCode(HttpStatus.OK)
  validatePost(@Body("token") bodyToken?: string, @Headers("authorization") authHeader?: string) {
    const token = bodyToken || (authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null);
    if (!token) {
      throw new UnauthorizedException("Missing token in body or Authorization header");
    }
    return this.authService.validateToken(token);
  }

  // Inter-service internal token validation endpoint
  @Post("internal/auth/validate")
  @HttpCode(HttpStatus.OK)
  async internalValidate(@Body("token") bodyToken?: string, @Headers("authorization") authHeader?: string) {
    const token = bodyToken || (authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null);
    if (!token) {
      throw new UnauthorizedException("Missing token");
    }
    const result = await this.authService.validateToken(token);
    if (!result.valid || !result.user) {
      throw new UnauthorizedException("Invalid or expired token");
    }
    return result;
  }

  @Get("api/v1/auth/me")
  async getProfile(@Headers("authorization") authHeader?: string) {
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException("Missing Bearer token");
    }
    const token = authHeader.split(" ")[1];
    const validation = await this.authService.validateToken(token);
    if (!validation.valid || !validation.user) {
      throw new UnauthorizedException("Invalid or expired token");
    }
    return this.authService.getProfile(validation.user.id);
  }

  @Patch("api/v1/auth/me")
  async updateProfile(
    @Headers("authorization") authHeader: string | undefined,
    @Body() dto: UpdateProfileDto
  ) {
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException("Missing Bearer token");
    }
    const token = authHeader.split(" ")[1];
    const validation = await this.authService.validateToken(token);
    if (!validation.valid || !validation.user) {
      throw new UnauthorizedException("Invalid or expired token");
    }
    return this.authService.updateProfile(validation.user.id, dto);
  }
}
