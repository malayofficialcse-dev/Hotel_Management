import { createHash } from "node:crypto";
import { Injectable, Inject } from "@nestjs/common";
import { PrismaService } from "../config/prisma.service.js";

function hashRefreshToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

@Injectable()
export class AuthRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) { }

  async findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  async createSupabaseUser(data: { id: string; email: string; name: string; phone?: string; avatarUrl?: string; emailVerified: boolean; authProvider: string; role?: string }) {
    return this.prisma.user.create({ data: {
      id: data.id, email: data.email, name: data.name, phone: data.phone || null,
      avatarUrl: data.avatarUrl || null, emailVerified: data.emailVerified,
      authProvider: data.authProvider, role: data.role || "CUSTOMER", passwordHash: null,
    } });
  }

  async updateSupabaseIdentity(id: string, data: { name: string; phone?: string; avatarUrl?: string; emailVerified: boolean; authProvider: string; role?: string }) {
    return this.prisma.user.update({ where: { id }, data: {
      name: data.name, phone: data.phone, avatarUrl: data.avatarUrl,
      emailVerified: data.emailVerified, authProvider: data.authProvider, role: data.role,
    } });
  }

  async findByGoogleId(googleId: string) {
    return this.prisma.user.findUnique({ where: { googleId } });
  }

  async findById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        role: true,
        googleId: true,
        authProvider: true,
        avatarUrl: true,
        emailVerified: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async findFullUserById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
    });
  }

  async updateProfile(id: string, data: { name?: string; phone?: string; passwordHash?: string }) {
    return this.prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        role: true,
        googleId: true,
        authProvider: true,
        avatarUrl: true,
        emailVerified: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async createUser(data: { email: string; passwordHash: string; name: string; phone?: string; role?: any }) {
    return this.prisma.user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        name: data.name,
        phone: data.phone,
        role: data.role || "CUSTOMER",
        authProvider: "LOCAL",
      },
    });
  }

  async createGoogleUser(data: {
    email: string;
    name: string;
    googleId: string;
    avatarUrl?: string;
    emailVerified: boolean;
    role?: string;
  }) {
    return this.prisma.user.create({
      data: {
        email: data.email,
        passwordHash: null,
        name: data.name,
        role: data.role || "CUSTOMER",
        googleId: data.googleId,
        authProvider: "GOOGLE",
        avatarUrl: data.avatarUrl,
        emailVerified: data.emailVerified,
      },
    });
  }

  async linkGoogleAccount(
    id: string,
    data: { googleId: string; avatarUrl?: string; authProvider: string; emailVerified: boolean; name?: string },
  ) {
    return this.prisma.user.update({
      where: { id },
      data: {
        googleId: data.googleId,
        avatarUrl: data.avatarUrl,
        authProvider: data.authProvider,
        emailVerified: data.emailVerified,
        ...(data.name ? { name: data.name } : {}),
      },
    });
  }

  async saveRefreshToken(userId: string, rawToken: string, expiresAt: Date) {
      return this.prisma.refreshToken.create({
        data: { userId, tokenHash: hashRefreshToken(rawToken), expiresAt },
      });
    }

  async findRefreshToken(rawToken: string) {
        return this.prisma.refreshToken.findUnique({
          where: { tokenHash: hashRefreshToken(rawToken) },
          include: { user: true },
        });
      }

  async deleteRefreshToken(rawToken: string) {
          return this.prisma.refreshToken.delete({ where: { tokenHash: hashRefreshToken(rawToken) } }).catch(() => null);
        }

  async deleteUser(id: string) {
    return this.prisma.user.deleteMany({ where: { id } });
  }
}

