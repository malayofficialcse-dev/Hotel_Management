import { Controller, Post, Body, Get, Patch, Delete, Headers, Query, Res, UnauthorizedException, HttpCode, HttpStatus, Inject, ServiceUnavailableException } from "@nestjs/common";
import type { Response } from "express";
import { AuthService } from "../services/auth.service.js";
import { RegisterDto, LoginDto, RefreshTokenDto, UpdateProfileDto, GoogleCallbackDto, GoogleTokenDto } from "../models/auth.dto.js";
import { env } from "../config/env.js";
import { SupabaseAuthService } from "../services/supabase-auth.service.js";

@Controller()
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService, @Inject(SupabaseAuthService) private readonly supabase: SupabaseAuthService) { }

  private bearer(value?: string) {
    if (!value?.startsWith("Bearer ")) throw new UnauthorizedException("Missing Bearer token");
    return value.slice(7);
  }

  @Post("api/v1/auth/supabase/signup") signUp(@Body() body: any) { return this.supabase.signUp(body); }
  @Post("api/v1/auth/supabase/login") signIn(@Body() body: any) { return this.supabase.signIn(body); }
  @Post("api/v1/auth/supabase/otp") sendOtp(@Body() body: any) { return this.supabase.sendOtp(body.email, body.redirectTo); }
  @Post("api/v1/auth/supabase/verify-otp") verifyOtp(@Body() body: any) { return this.supabase.verifyOtp(body); }
  @Post("api/v1/auth/supabase/exchange-code") exchangeCode(@Body("code") code: string) { return this.supabase.exchangeCode(code); }
  @Post("api/v1/auth/supabase/session") syncSession(@Body() body: any) { return this.supabase.syncSession(body.accessToken, body.refreshToken); }
  @Post("api/v1/auth/supabase/oauth") oauth(@Body() body: any) { return this.supabase.oauthUrl(body.provider, body.redirectTo); }
  @Post("api/v1/auth/supabase/password-reset") passwordReset(@Body() body: any) { return this.supabase.sendPasswordReset(body.email, body.redirectTo); }
  @Post("api/v1/auth/supabase/password") updatePassword(@Headers("authorization") header: string, @Body("password") password: string) { return this.supabase.updatePassword(this.bearer(header), password); }
  @Post("api/v1/auth/supabase/refresh") refreshSupabase(@Body("refreshToken") token: string) { return this.supabase.refresh(token); }
  @Post("api/v1/auth/supabase/logout") logoutSupabase(@Headers("authorization") header: string) { return this.supabase.signOut(this.bearer(header)); }
  @Get("api/v1/auth/supabase/mfa/factors") listMfa(@Headers("authorization") header: string) { return this.supabase.listFactors(this.bearer(header)); }
  @Post("api/v1/auth/supabase/mfa/enroll") enrollMfa(@Headers("authorization") header: string) { return this.supabase.enrollTotp(this.bearer(header)); }
  @Post("api/v1/auth/supabase/mfa/challenge") challengeMfa(@Headers("authorization") header: string, @Body("factorId") factorId: string) { return this.supabase.challengeFactor(this.bearer(header), factorId); }
  @Post("api/v1/auth/supabase/mfa/verify") verifyMfa(@Headers("authorization") header: string, @Body() body: any) { return this.supabase.verifyFactor(this.bearer(header), body.factorId, body.challengeId, body.code); }
  @Post("api/v1/auth/supabase/mfa/unenroll") unenrollMfa(@Headers("authorization") header: string, @Body("factorId") factorId: string) { return this.supabase.unenrollFactor(this.bearer(header), factorId); }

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
    return this.supabase.validate(token).then((user) => user ? { valid: true, user } : this.authService.validateToken(token));
  }

  // Public/Gateway validation endpoint via POST
  @Post("api/v1/auth/validate")
  @HttpCode(HttpStatus.OK)
  validatePost(@Body("token") bodyToken?: string, @Headers("authorization") authHeader?: string) {
    const token = bodyToken || (authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null);
    if (!token) {
      throw new UnauthorizedException("Missing token in body or Authorization header");
    }
    return this.supabase.validate(token).then((user) => user ? { valid: true, user } : this.authService.validateToken(token));
  }

  // Inter-service internal token validation endpoint
  @Post("internal/auth/validate")
  @HttpCode(HttpStatus.OK)
  async internalValidate(@Body("token") bodyToken?: string, @Headers("authorization") authHeader?: string) {
    const token = bodyToken || (authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null);
    if (!token) {
      throw new UnauthorizedException("Missing token");
    }
    const supabaseUser = await this.supabase.validate(token);
    if (supabaseUser) return { valid: true, user: supabaseUser };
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
    const supabaseUser = await this.supabase.validate(token);
    if (supabaseUser) return this.authService.getProfile(supabaseUser.id);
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

  @Delete("api/v1/auth/me")
  async deleteMyAccount(@Headers("authorization") authHeader?: string) {
    const token = this.bearer(authHeader);
    const supabaseUser = await this.supabase.validate(token);
    const validation = supabaseUser ? { valid: true, user: supabaseUser } : await this.authService.validateToken(token);
    if (!validation.valid || !validation.user) throw new UnauthorizedException("Session expired. Sign in again to delete your account.");
    const user = validation.user as any;
    const userId = String(user.id);
    const headers = { "x-internal-token": env.INTERNAL_SERVICE_TOKEN };
    const cleanup = [
      { base: env.USER_SERVICE_URL, path: `/internal/users/${encodeURIComponent(userId)}`, headers },
      { base: env.OPERATIONS_SERVICE_URL, path: `/internal/users/${encodeURIComponent(userId)}`, headers },
      { base: env.BOOKING_SERVICE_URL, path: `/internal/users/${encodeURIComponent(userId)}/anonymize`, headers: { "x-internal-service-secret": env.INTERNAL_SERVICE_SECRET } },
      { base: env.PAYMENT_SERVICE_URL, path: `/internal/users/${encodeURIComponent(userId)}/anonymize`, headers: { "x-internal-service-secret": env.INTERNAL_SERVICE_SECRET } },
    ];
    for (const { base, path, headers: serviceHeaders } of cleanup) {
      try {
        const response = await fetch(`${base.replace(/\/$/, "")}${path}`, { method: "DELETE", headers: serviceHeaders, signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error(`service returned ${response.status}`);
      } catch {
        throw new ServiceUnavailableException("Account data cleanup could not finish. Your sign-in account is still active; retry deletion shortly.");
      }
    }
    if (supabaseUser) await this.supabase.deleteIdentity(userId);
    await this.authService.deleteAccountIdentity(userId);
    return { success: true, message: "Account deleted. Booking and payment records were retained with personal details anonymized." };
  }
}
