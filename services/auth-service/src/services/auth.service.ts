import { Injectable, UnauthorizedException, ConflictException, NotFoundException, BadRequestException, Inject } from "@nestjs/common";
import { AuthRepository } from "../repository/auth.repository.js";
import { RegisterDto, LoginDto } from "../models/auth.dto.js";
import { generateTokenPair, verifyAccessToken, verifyRefreshToken } from "../utils/token.util.js";
import { GoogleOAuthService, sanitizeReturnUrl, type VerifiedGoogleProfile } from "./google-oauth.service.js";
import { env } from "../config/env.js";
import bcrypt from "bcryptjs";

const EMPLOYEE_SERVICE_URL = process.env.EMPLOYEE_SERVICE_URL || "http://localhost:8020";

@Injectable()
export class AuthService {
  constructor(
    @Inject(AuthRepository) private readonly repo: AuthRepository,
    @Inject(GoogleOAuthService) private readonly googleOAuth: GoogleOAuthService,
  ) { }

  async deleteAccountIdentity(userId: string) {
    await this.repo.deleteUser(userId);
    return { success: true };
  }

  async findEmployeeByEmail(email: string): Promise<any | null> {
    try {
      const headers: Record<string, string> = {};
      if (env.INTERNAL_SERVICE_TOKEN) headers["x-internal-token"] = env.INTERNAL_SERVICE_TOKEN;
      const listRes = await fetch(`${EMPLOYEE_SERVICE_URL}/api/v1/employees`, { headers });
      if (!listRes.ok) return null;
      const list = await listRes.json();
      if (Array.isArray(list)) {
        return list.find((e: any) => e.email?.toLowerCase() === email.toLowerCase()) || null;
      }
    } catch {
      // Operations service unavailable; proceed with core auth DB role
    }
    return null;
  }

  private async syncUserProfile(user: { id: string; email: string; name: string; phone?: string | null; avatarUrl?: string | null }) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (env.INTERNAL_SERVICE_TOKEN) {
        headers["x-internal-token"] = env.INTERNAL_SERVICE_TOKEN;
      }
      await fetch(`${env.USER_SERVICE_URL}/internal/users/sync`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: user.id,
          email: user.email,
          name: user.name,
          phone: user.phone || undefined,
          avatarUrl: user.avatarUrl || undefined,
        }),
        signal: AbortSignal.timeout(2500),
      });
    } catch {
      // Non-fatal: user-service falls back cleanly if offline
    }
  }

  private buildAuthUserPayload(user: any, employeeData: any = null) {
    const effectiveRole = employeeData?.role || user.role;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone || undefined,
      role: effectiveRole,
      authProvider: user.authProvider || "LOCAL",
      avatarUrl: user.avatarUrl || undefined,
      emailVerified: Boolean(user.emailVerified),
      hasPassword: Boolean(user.passwordHash),
      employeeCode: employeeData?.employeeCode || undefined,
      hotelId: employeeData?.hotelId || employeeData?.department?.hotelId || undefined,
      departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id || undefined,
      department: employeeData?.department || null,
      permissions: employeeData?.permissions || null,
    };
  }

  async getGoogleAuthUrl(returnUrl?: string) {
    return this.googleOAuth.buildAuthUrl(returnUrl);
  }

  async loginWithGoogleCallback(code: string, state: string) {
    const googleProfile = await this.googleOAuth.exchangeCodeAndVerify(code, state);
    return this.authenticateGoogleProfile(googleProfile);
  }

  async loginWithGoogleIdToken(idToken: string, returnUrl?: string) {
    const googleProfile = await this.googleOAuth.verifyGoogleIdToken(idToken);
    return this.authenticateGoogleProfile({
      ...googleProfile,
      returnUrl: sanitizeReturnUrl(returnUrl),
    });
  }

  private async authenticateGoogleProfile(profile: VerifiedGoogleProfile) {
    let user: any = await this.repo.findByGoogleId(profile.googleId);
    let isNewUser = false;

    if (!user) {
      const existingByEmail = await this.repo.findByEmail(profile.email);
      if (existingByEmail) {
        if (existingByEmail.isActive === false) {
          throw new UnauthorizedException("This account has been deactivated");
        }
        const mergedProvider = existingByEmail.authProvider === "LOCAL" ? "LOCAL,GOOGLE" : existingByEmail.authProvider || "GOOGLE";
        user = await this.repo.linkGoogleAccount(existingByEmail.id, {
          googleId: profile.googleId,
          avatarUrl: profile.avatarUrl || existingByEmail.avatarUrl || undefined,
          authProvider: mergedProvider,
          emailVerified: true,
          name: existingByEmail.name || profile.name,
        });
      } else {
        user = await this.repo.createGoogleUser({
          email: profile.email,
          name: profile.name,
          googleId: profile.googleId,
          avatarUrl: profile.avatarUrl,
          emailVerified: true,
          role: "CUSTOMER",
        });
        isNewUser = true;
      }
    } else {
      if (user.isActive === false) {
        throw new UnauthorizedException("This account has been deactivated");
      }
      if (profile.avatarUrl && profile.avatarUrl !== user.avatarUrl) {
        user = await this.repo.linkGoogleAccount(user.id, {
          googleId: profile.googleId,
          avatarUrl: profile.avatarUrl,
          authProvider: user.authProvider || "GOOGLE",
          emailVerified: true,
        });
      }
    }

    const employeeData = await this.findEmployeeByEmail(user.email);
    const effectiveRole = employeeData?.role || user.role;

    const tokens = generateTokenPair({
      id: user.id,
      email: user.email,
      name: user.name,
      role: effectiveRole,
      hotelId: employeeData?.hotelId || employeeData?.department?.hotelId,
      departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id,
      permissions: employeeData?.permissions,
    });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await this.repo.saveRefreshToken(user.id, tokens.refreshToken, expiresAt);
    await this.syncUserProfile(user);

    return {
      success: true,
      isNewUser,
      returnUrl: profile.returnUrl,
      user: this.buildAuthUserPayload(user, employeeData),
      tokens,
    };
  }

  async register(dto: RegisterDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.repo.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictException("Email is already registered");
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const user = await this.repo.createUser({
      email: normalizedEmail,
      passwordHash,
      name: dto.name.trim(),
      phone: dto.phone?.trim(),
    });

    const tokens = generateTokenPair({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await this.repo.saveRefreshToken(user.id, tokens.refreshToken, expiresAt);
    await this.syncUserProfile(user);

    return {
      success: true,
      user: this.buildAuthUserPayload(user),
      tokens,
    };
  }

  async login(dto: LoginDto) {
    const input = dto.email.trim();
    let emailToLookup = input.toLowerCase();
    let employeeData: any = null;

    // 1. Look up staff metadata by employeeCode or email
    try {
      const headers: Record<string, string> = {};
      if (env.INTERNAL_SERVICE_TOKEN) headers["x-internal-token"] = env.INTERNAL_SERVICE_TOKEN;
      const empRes = await fetch(`${EMPLOYEE_SERVICE_URL}/api/v1/employees/${encodeURIComponent(input)}`, { headers });
      if (empRes.ok) {
        const emp = await empRes.json();
        if (emp && emp.email) {
          employeeData = emp;
          emailToLookup = emp.email.toLowerCase();
        }
      }
    } catch {
      // Operations Service unavailable
    }

    if (!employeeData && input.includes("@")) {
      employeeData = await this.findEmployeeByEmail(emailToLookup);
    }

    // Employee records live in Operations, while credentials live in Auth. Older
    // employee records may not yet have a corresponding Auth user. Allow an
    // active employee to bootstrap that account once with their employee code.
    let user: any = await this.repo.findByEmail(emailToLookup);
    if (!user && employeeData?.isActive !== false && employeeData?.employeeCode &&
        dto.password === employeeData.employeeCode) {
      const passwordHash = await bcrypt.hash(dto.password, await bcrypt.genSalt(10));
      try {
        user = await this.repo.createUser({
          email: emailToLookup,
          passwordHash,
          name: employeeData.name || emailToLookup,
          phone: employeeData.phone,
          role: employeeData.role || "STAFF",
        });
      } catch {
        // A concurrent first login may have created the account already.
        user = await this.repo.findByEmail(emailToLookup);
      }
    }

    if (!user || user.isActive === false) {
      throw new UnauthorizedException("Invalid email, employee ID, or password");
    }

    if (!user.passwordHash) {
      throw new UnauthorizedException(
        "This account uses Google Sign-In. Click 'Continue with Google' to access your account.",
      );
    }

    // 3. Strictly verify password hash
    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException("Invalid email, employee ID, or password");
    }

    const effectiveRole = employeeData?.role || user.role;

    const tokens = generateTokenPair({
      id: user.id,
      email: user.email,
      name: user.name,
      role: effectiveRole,
      hotelId: employeeData?.hotelId || employeeData?.department?.hotelId,
      departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id,
      permissions: employeeData?.permissions,
    });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await this.repo.saveRefreshToken(user.id, tokens.refreshToken, expiresAt);

    return {
      success: true,
      user: this.buildAuthUserPayload(user, employeeData),
      tokens,
    };
  }

  async refreshToken(refreshToken: string) {
    try {
      verifyRefreshToken(refreshToken);
      const savedToken = await this.repo.findRefreshToken(refreshToken);

      if (!savedToken || savedToken.expiresAt < new Date() || savedToken.user?.isActive === false) {
        throw new UnauthorizedException("Invalid or expired refresh token");
      }

      const user = savedToken.user;
      const employeeData = await this.findEmployeeByEmail(user.email);
      const effectiveRole = employeeData?.role || user.role;
      const tokens = generateTokenPair({
        id: user.id,
        email: user.email,
        name: user.name,
        role: effectiveRole,
        hotelId: employeeData?.hotelId || employeeData?.department?.hotelId,
        departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id,
        permissions: employeeData?.permissions,
      });

      await this.repo.deleteRefreshToken(refreshToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await this.repo.saveRefreshToken(user.id, tokens.refreshToken, expiresAt);

      return { success: true, tokens };
    } catch {
      throw new UnauthorizedException("Invalid refresh token");
    }
  }

  async validateToken(token: string) {
    try {
      const payload = verifyAccessToken(token) as any;
      if (!payload?.id) return { valid: false, user: null };
      const dbUser = await this.repo.findById(payload.id);
      if (!dbUser || dbUser.isActive === false) {
        return { valid: false, user: null };
      }
      return { valid: true, user: { ...payload, avatarUrl: dbUser.avatarUrl || payload.avatarUrl || undefined } };
    } catch {
      return { valid: false, user: null };
    }
  }

  async getProfile(userId: string) {
    const user = await this.repo.findById(userId);
    if (!user) {
      throw new NotFoundException("User profile not found");
    }
    const employeeData = await this.findEmployeeByEmail(user.email);
    const fullUser = await this.repo.findFullUserById(userId);
    return {
      success: true,
      user: this.buildAuthUserPayload({ ...user, passwordHash: fullUser?.passwordHash }, employeeData),
    };
  }

  async updateProfile(userId: string, dto: { name?: string; phone?: string; currentPassword?: string; newPassword?: string }) {
    const user = await this.repo.findFullUserById(userId);
    if (!user) {
      throw new NotFoundException("User not found");
    }

    const updateData: { name?: string; phone?: string; passwordHash?: string } = {};
    if (dto.name !== undefined && dto.name.trim()) {
      updateData.name = dto.name.trim();
    }
    if (dto.phone !== undefined) {
      updateData.phone = dto.phone.trim();
    }

    if (dto.newPassword) {
      if (user.passwordHash) {
        if (!dto.currentPassword) {
          throw new BadRequestException("Current password is required to change password");
        }
        const isMatch = await bcrypt.compare(dto.currentPassword, user.passwordHash);
        if (!isMatch) {
          throw new BadRequestException("Current password is incorrect");
        }
      }
      if (dto.newPassword.length < 8) {
        throw new BadRequestException("New password must be at least 8 characters");
      }
      const salt = await bcrypt.genSalt(10);
      updateData.passwordHash = await bcrypt.hash(dto.newPassword, salt);
    }

    const updated = await this.repo.updateProfile(userId, updateData);
    const employeeData = await this.findEmployeeByEmail(updated.email);
    await this.syncUserProfile(updated);
    return {
      success: true,
      message: "Profile updated successfully",
      user: this.buildAuthUserPayload({ ...updated, passwordHash: updateData.passwordHash ?? user.passwordHash }, employeeData),
    };
  }
}
