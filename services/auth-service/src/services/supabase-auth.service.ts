import { BadRequestException, Inject, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AuthRepository } from "../repository/auth.repository.js";
import { env } from "../config/env.js";
import { AuthService } from "./auth.service.js";

@Injectable()
export class SupabaseAuthService {
  private readonly logger = new Logger(SupabaseAuthService.name);
  private readonly configured = Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);
  private identityAdmin?: SupabaseClient;
  private readonly mappedRealtimeUsers = new Set<string>();
  private client(accessToken?: string): SupabaseClient {
    if (!this.configured) throw new BadRequestException("Supabase auth is not configured on the auth service");
    return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      ...(accessToken ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } } : {}),
    });
  }

  constructor(
    @Inject(AuthRepository) private readonly repo: AuthRepository,
    @Inject(AuthService) private readonly authService: AuthService,
  ) {}

  private needsMfa(accessToken: string, user: any) {
    const parts = accessToken.split(".");
    let assurance = "aal1";
    try { assurance = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).aal || "aal1"; } catch { throw new UnauthorizedException("Malformed access token"); }
    if (assurance === "aal2") return false;
    return (user?.factors || []).some((factor: { status?: string }) => factor.status === "verified");
  }

  private async localUser(supabaseUser: any) {
    const email = String(supabaseUser.email || "").trim().toLowerCase();
    if (!email) throw new UnauthorizedException("Supabase identity has no email address");
    const metadata = supabaseUser.user_metadata || {};
    const existing = await this.repo.findByEmail(email);
    const employee = await this.authService.findEmployeeByEmail(email);
    const name = String(metadata.full_name || metadata.name || existing?.name || email.split("@")[0]).slice(0, 120);
    const providers = (supabaseUser.app_metadata?.providers || [supabaseUser.app_metadata?.provider || "email"])
      .map((provider: string) => provider.toUpperCase()).join(",");
    const localUser = existing
      ? await this.repo.updateSupabaseIdentity(existing.id, {
        name, phone: metadata.phone || existing.phone || undefined,
        avatarUrl: metadata.avatar_url || existing.avatarUrl || undefined,
        emailVerified: Boolean(supabaseUser.email_confirmed_at || supabaseUser.confirmed_at),
        authProvider: providers || existing.authProvider || "EMAIL",
        role: employee?.role || existing.role,
      })
      : await this.repo.createSupabaseUser({
        id: supabaseUser.id, email, name, phone: metadata.phone, avatarUrl: metadata.avatar_url,
        emailVerified: Boolean(supabaseUser.email_confirmed_at || supabaseUser.confirmed_at), authProvider: providers || "EMAIL", role: employee?.role || "CUSTOMER",
      });

    // Existing StayEase accounts can keep a different UUID from their Supabase
    // Auth identity. Store the mapping so Realtime RLS can authorize their channel.
    const identityCacheKey = `${localUser.id}:${supabaseUser.id}`;
    if (env.SUPABASE_SECRET_KEY && !this.mappedRealtimeUsers.has(identityCacheKey)) {
      this.identityAdmin ||= createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      });
      try {
        const { error } = await this.identityAdmin.from("stayease_realtime_identities").upsert(
          { app_user_id: localUser.id, supabase_user_id: supabaseUser.id },
          { onConflict: "app_user_id" },
        );
        if (error) throw error;
        this.mappedRealtimeUsers.add(identityCacheKey);
      } catch (error) {
        this.logger.error(`Could not sync Realtime identity for user ${localUser.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return localUser;
  }

  private async payload(user: any, session?: any, extra: Record<string, unknown> = {}) {
    const employee = await this.repo.findById(user.id);
    const employeeData = await this.authService.findEmployeeByEmail(user.email);
    return {
      success: true,
      user: {
        id: user.id, email: user.email, name: user.name, phone: user.phone || undefined,
        role: employeeData?.role || employee?.role || "CUSTOMER", avatarUrl: user.avatarUrl || undefined,
        authProvider: user.authProvider || "EMAIL", emailVerified: Boolean(user.emailVerified),
        hasPassword: Boolean(user.passwordHash),
        employeeCode: employeeData?.employeeCode || undefined,
        hotelId: employeeData?.hotelId || employeeData?.department?.hotelId || undefined,
        departmentId: employeeData?.departmentId || employeeData?.department?.id || undefined,
        department: employeeData?.department || null, permissions: employeeData?.permissions || null,
      },
      ...(session ? { tokens: { accessToken: session.access_token, refreshToken: session.refresh_token, expiresAt: session.expires_at } } : {}),
      ...extra,
    };
  }

  async signUp(input: { email: string; password: string; name: string; phone?: string; redirectTo?: string }) {
    const { data, error } = await this.client().auth.signUp({
      email: input.email.trim().toLowerCase(), password: input.password,
      options: { emailRedirectTo: input.redirectTo || `${env.CLIENT_URL}/auth/callback`, data: { full_name: input.name.trim(), phone: input.phone || "" } },
    });
    if (error) throw new BadRequestException(error.message);
    if (!data.user) throw new BadRequestException("Supabase did not return a user");
    const user = await this.localUser(data.user);
    return this.payload(user, data.session, { confirmationRequired: !data.session, message: data.session ? "Account created" : "Check your email to confirm your account" });
  }

  async signIn(input: { email: string; password: string }) {
    const client = this.client();
    const { data, error } = await client.auth.signInWithPassword({ email: input.email.trim().toLowerCase(), password: input.password });
    if (error || !data.user || !data.session) throw new UnauthorizedException(error?.message || "Unable to sign in");
    const { data: currentUser, error: userError } = await client.auth.getUser(data.session.access_token);
    if (userError || !currentUser.user) throw new UnauthorizedException("Unable to load the signed-in user");
    const mfaRequired = this.needsMfa(data.session.access_token, currentUser.user);
    return this.payload(await this.localUser(data.user), data.session, { mfaRequired });
  }

  async sendOtp(email: string, redirectTo?: string) {
    const { error } = await this.client().auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: redirectTo || `${env.CLIENT_URL}/auth/callback`, shouldCreateUser: false } });
    if (error) throw new BadRequestException(error.message);
    return { success: true, message: "If an account exists, a sign-in link has been sent" };
  }

  async verifyOtp(input: { email: string; token: string; type: "email" | "signup" | "recovery" }) {
    const { data, error } = await this.client().auth.verifyOtp({ email: input.email.trim().toLowerCase(), token: input.token, type: input.type });
    if (error || !data.user || !data.session) throw new UnauthorizedException(error?.message || "Invalid or expired code");
    return this.payload(await this.localUser(data.user), data.session);
  }

  async exchangeCode(code: string) {
    const { data, error } = await this.client().auth.exchangeCodeForSession(code);
    if (error || !data.user || !data.session) throw new UnauthorizedException(error?.message || "Unable to complete sign-in");
    return this.payload(await this.localUser(data.user), data.session);
  }

  async syncSession(accessToken: string, refreshToken?: string) {
    if (!this.configured) throw new UnauthorizedException("Supabase is not configured");
    const client = this.client();
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) throw new UnauthorizedException("Invalid or expired Supabase session");
    const mfaRequired = this.needsMfa(accessToken, data.user);
    const profile = await this.localUser(data.user);
    return this.payload(profile, { access_token: accessToken, refresh_token: refreshToken }, { mfaRequired });
  }

  async oauthUrl(provider: string, redirectTo?: string) {
    const allowed = ["google", "spotify", "azure", "apple", "facebook", "github", "discord", "gitlab", "linkedin_oidc", "slack_oidc", "twitter", "twitch", "figma", "workos", "keycloak", "bitbucket", "kakao", "notion", "zoom"];
    const normalized = provider.toLowerCase();
    if (!allowed.includes(normalized)) throw new BadRequestException("Unsupported Supabase OAuth provider");
    const { data, error } = await this.client().auth.signInWithOAuth({ provider: normalized as any, options: { redirectTo: redirectTo || `${env.CLIENT_URL}/auth/callback`, skipBrowserRedirect: true } });
    if (error) throw new BadRequestException(error.message);
    return { success: true, provider: normalized, url: data.url };
  }

  async sendPasswordReset(email: string, redirectTo?: string) {
    const { error } = await this.client().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: redirectTo || `${env.CLIENT_URL}/auth/reset-password` });
    if (error) throw new BadRequestException(error.message);
    return { success: true, message: "If an account exists, a recovery link has been sent" };
  }

  async updatePassword(accessToken: string, password: string) {
    const { data, error } = await this.client(accessToken).auth.updateUser({ password });
    if (error || !data.user) throw new BadRequestException(error?.message || "Unable to update password");
    return { success: true };
  }

  async refresh(refreshToken: string) {
    const { data, error } = await this.client().auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) throw new UnauthorizedException(error?.message || "Invalid refresh token");
    return this.payload(await this.localUser(data.user), data.session);
  }

  async validate(accessToken: string) {
    if (!this.configured) return null;
    const { data, error } = await this.client().auth.getUser(accessToken);
    if (error || !data.user) return null;
    if (this.needsMfa(accessToken, data.user)) return null;
    const user = await this.localUser(data.user);
    const local = await this.repo.findById(user.id);
    if (!local || local.isActive === false) return null;
    return { id: user.id, email: user.email, name: user.name, role: local.role, avatarUrl: local.avatarUrl || undefined, sub: user.id };
  }

  async listFactors(accessToken: string) { const { data, error } = await this.client(accessToken).auth.mfa.listFactors(); if (error) throw new BadRequestException(error.message); return data; }
  async enrollTotp(accessToken: string) { const { data, error } = await this.client(accessToken).auth.mfa.enroll({ factorType: "totp" }); if (error) throw new BadRequestException(error.message); return data; }
  async challengeFactor(accessToken: string, factorId: string) { const { data, error } = await this.client(accessToken).auth.mfa.challenge({ factorId }); if (error) throw new BadRequestException(error.message); return data; }
  async verifyFactor(accessToken: string, factorId: string, challengeId: string, code: string) { const { data, error } = await this.client(accessToken).auth.mfa.verify({ factorId, challengeId, code }); if (error) throw new UnauthorizedException(error.message); return { success: true, accessToken: data.access_token, refreshToken: data.refresh_token }; }
  async unenrollFactor(accessToken: string, factorId: string) { const { error } = await this.client(accessToken).auth.mfa.unenroll({ factorId }); if (error) throw new BadRequestException(error.message); return { success: true }; }
  async signOut(accessToken: string) { const { error } = await this.client(accessToken).auth.signOut({ scope: "global" }); if (error) throw new BadRequestException(error.message); return { success: true }; }

  async deleteIdentity(userId: string) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return { deleted: false };
    const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error && !/not found|user.*missing/i.test(error.message)) throw new BadRequestException(`Could not delete Supabase identity: ${error.message}`);
    return { deleted: true };
  }
}
