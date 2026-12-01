import { Injectable, UnauthorizedException, ConflictException, NotFoundException, BadRequestException, Inject } from "@nestjs/common";
import { AuthRepository } from "../repository/auth.repository.js";
import { RegisterDto, LoginDto } from "../models/auth.dto.js";
import { generateTokenPair, verifyAccessToken, verifyRefreshToken } from "../utils/token.util.js";
import bcrypt from "bcryptjs";

const EMPLOYEE_SERVICE_URL = process.env.EMPLOYEE_SERVICE_URL || "http://localhost:8020";

@Injectable()
export class AuthService {
  constructor(@Inject(AuthRepository) private readonly repo: AuthRepository) { }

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

    return {
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        role: user.role,
      },
      tokens,
    };
  }

  async login(dto: LoginDto) {
    const input = dto.email.trim();
    let emailToLookup = input.toLowerCase();
    let employeeData: any = null;

    // 1. Look up staff metadata by employeeCode or email
    try {
      const empRes = await fetch(`${EMPLOYEE_SERVICE_URL}/api/v1/employees/${encodeURIComponent(input)}`);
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
      try {
        const listRes = await fetch(`${EMPLOYEE_SERVICE_URL}/api/v1/employees`);
        if (listRes.ok) {
          const list = await listRes.json();
          if (Array.isArray(list)) {
            const found = list.find((e: any) => e.email?.toLowerCase() === emailToLookup);
            if (found) {
              employeeData = found;
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // 2. Find active user in auth DB (no static fallback passwords or employeeCode backdoors)
    const user: any = await this.repo.findByEmail(emailToLookup);
    if (!user || user.isActive === false) {
      throw new UnauthorizedException("Invalid email, employee ID, or password");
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
    });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await this.repo.saveRefreshToken(user.id, tokens.refreshToken, expiresAt);

    return {
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: effectiveRole,
        employeeCode: employeeData?.employeeCode || undefined,
        hotelId: employeeData?.hotelId || employeeData?.department?.hotelId || undefined,
        departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id || undefined,
        department: employeeData?.department || null,
        permissions: employeeData?.permissions || null,
      },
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
      let employeeData: any = null;
      try {
        const listRes = await fetch(`${EMPLOYEE_SERVICE_URL}/api/v1/employees`);
        if (listRes.ok) {
          const list = await listRes.json();
          if (Array.isArray(list)) {
            employeeData = list.find((e: any) => e.email?.toLowerCase() === user.email.toLowerCase());
          }
        }
      } catch {
        // Fall back to DB role when employee service is offline.
      }

      const effectiveRole = employeeData?.role || user.role;
      const tokens = generateTokenPair({
        id: user.id,
        email: user.email,
        name: user.name,
        role: effectiveRole,
        hotelId: employeeData?.hotelId || employeeData?.department?.hotelId,
        departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id,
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
      return { valid: true, user: payload };
    } catch {
      return { valid: false, user: null };
    }
  }

  async getProfile(userId: string) {
    const user = await this.repo.findById(userId);
    if (!user) {
      throw new NotFoundException("User profile not found");
    }
    let employeeData: any = null;
    try {
      const listRes = await fetch(`${EMPLOYEE_SERVICE_URL}/api/v1/employees`);
      if (listRes.ok) {
        const list = await listRes.json();
        if (Array.isArray(list)) {
          employeeData = list.find((e: any) => e.email?.toLowerCase() === user.email.toLowerCase());
        }
      }
    } catch {
      // ignore
    }
    return {
      success: true,
      user: {
        ...user,
        role: employeeData?.role || user.role,
        employeeCode: employeeData?.employeeCode,
        hotelId: employeeData?.hotelId || employeeData?.department?.hotelId,
        departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id,
        department: employeeData?.department || null,
        permissions: employeeData?.permissions || null,
      },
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
      if (!dto.currentPassword) {
        throw new BadRequestException("Current password is required to change password");
      }
      const isMatch = await bcrypt.compare(dto.currentPassword, user.passwordHash);
      if (!isMatch) {
        throw new BadRequestException("Current password is incorrect");
      }
      if (dto.newPassword.length < 8) {
        throw new BadRequestException("New password must be at least 8 characters");
      }
      const salt = await bcrypt.genSalt(10);
      updateData.passwordHash = await bcrypt.hash(dto.newPassword, salt);
    }

    const updated = await this.repo.updateProfile(userId, updateData);
    let employeeData: any = null;
    try {
      const listRes = await fetch(`${EMPLOYEE_SERVICE_URL}/api/v1/employees`);
      if (listRes.ok) {
        const list = await listRes.json();
        if (Array.isArray(list)) {
          employeeData = list.find((employee: any) => employee.email?.toLowerCase() === updated.email.toLowerCase());
        }
      }
    } catch {
      // Employee scope remains unavailable when the employee service is offline.
    }
    return {
      success: true,
      message: "Profile updated successfully",
      user: {
        ...updated,
        role: employeeData?.role || updated.role,
        employeeCode: employeeData?.employeeCode,
        hotelId: employeeData?.hotelId || employeeData?.department?.hotelId,
        departmentId: employeeData?.departmentId || employeeData?.department?.id || employeeData?.department?._id,
        department: employeeData?.department || null,
        permissions: employeeData?.permissions || null,
      },
    };
  }
}
