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

  async findById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, name: true, phone: true, role: true, isActive: true, createdAt: true, updatedAt: true },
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
      select: { id: true, email: true, name: true, phone: true, role: true, isActive: true, createdAt: true, updatedAt: true },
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
      }

