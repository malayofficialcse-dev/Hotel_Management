import { Module } from "@nestjs/common";
import { AuthController } from "./controllers/auth.controller.js";
import { AuthService } from "./services/auth.service.js";
import { GoogleOAuthService } from "./services/google-oauth.service.js";
import { AuthRepository } from "./repository/auth.repository.js";
import { PrismaService } from "./config/prisma.service.js";
import { SupabaseAuthService } from "./services/supabase-auth.service.js";

@Module({
  controllers: [AuthController],
  providers: [AuthService, SupabaseAuthService, GoogleOAuthService, AuthRepository, PrismaService],
})
export class AppModule {}

