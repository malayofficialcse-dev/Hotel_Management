import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { Injectable, BadRequestException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import Redis from "ioredis";
import { env } from "../config/env.js";

export interface VerifiedGoogleProfile {
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
  emailVerified: boolean;
  returnUrl: string;
}

interface OAuthStatePayload {
  nonce: string;
  codeVerifier: string;
  returnUrl: string;
  exp: number;
}

const STATE_TTL_SECONDS = 600; // 10 minutes
const STATE_KEY_PREFIX = "oauth:google:state:";

export function sanitizeReturnUrl(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/";
  }
  return trimmed;
}

@Injectable()
export class GoogleOAuthService {
  private redisClient: Redis | null = null;
  private redisAvailable = false;
  private readonly usedNonces = new Map<string, number>();

  constructor() {
    if (env.REDIS_URL) {
      try {
        this.redisClient = new Redis(env.REDIS_URL, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          retryStrategy: () => null,
        });
        this.redisClient.on("ready", () => {
          this.redisAvailable = true;
        });
        this.redisClient.on("error", () => {
          this.redisAvailable = false;
        });
        void this.redisClient.connect().catch(() => {
          this.redisAvailable = false;
        });
      } catch {
        this.redisAvailable = false;
      }
    }
  }

  isConfigured(): boolean {
    return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  }

  getClient(): OAuth2Client {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in services/auth-service/.env.",
      );
    }
    return new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REDIRECT_URI);
  }

  private getStateEncryptionKey(): Buffer {
    return createHash("sha256").update(`stayease-google-oauth:${env.JWT_ACCESS_SECRET}`).digest();
  }

  private sealState(payload: OAuthStatePayload): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.getStateEncryptionKey(), iv);
    const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]).toString("base64url");
  }

  private unsealState(token: string): OAuthStatePayload {
    try {
      const raw = Buffer.from(token, "base64url");
      if (raw.length < 29) {
        throw new Error("Malformed state");
      }
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const encrypted = raw.subarray(28);
      const decipher = createDecipheriv("aes-256-gcm", this.getStateEncryptionKey(), iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
      const parsed = JSON.parse(decrypted) as OAuthStatePayload;
      if (!parsed?.nonce || !parsed?.codeVerifier || typeof parsed.exp !== "number") {
        throw new Error("Invalid state payload");
      }
      if (Date.now() > parsed.exp) {
        throw new UnauthorizedException("Google sign-in session expired. Please try again.");
      }
      return parsed;
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException("Invalid Google OAuth state token. Please try again.");
    }
  }

  private pruneExpiredNonces() {
    const now = Date.now();
    for (const [key, exp] of this.usedNonces.entries()) {
      if (exp <= now) this.usedNonces.delete(key);
    }
  }

  private async storeNonce(nonce: string, expMs: number): Promise<void> {
    if (this.redisClient && this.redisAvailable) {
      try {
        await this.redisClient.set(`${STATE_KEY_PREFIX}${nonce}`, "1", "EX", STATE_TTL_SECONDS);
        return;
      } catch {
        // Fallback to sealed state + memory replay guard
      }
    }
    this.pruneExpiredNonces();
    if (this.usedNonces.size > 5000) {
      this.usedNonces.clear();
    }
    // Not consumed yet; tracked upon consumption
    void expMs;
  }

  private async consumeNonce(nonce: string, expMs: number): Promise<void> {
    if (this.redisClient && this.redisAvailable) {
      try {
        const deleted = await this.redisClient.del(`${STATE_KEY_PREFIX}${nonce}`);
        if (deleted !== 1) {
          throw new UnauthorizedException("Google OAuth state has already been used or expired.");
        }
        return;
      } catch (err) {
        if (err instanceof UnauthorizedException) throw err;
        // Fall through to in-memory check if Redis disconnected mid-request
      }
    }

    this.pruneExpiredNonces();
    if (this.usedNonces.has(nonce)) {
      throw new UnauthorizedException("Google OAuth state has already been used. Please sign in again.");
    }
    this.usedNonces.set(nonce, expMs);
  }

  async buildAuthUrl(rawReturnUrl?: string) {
    if (!this.isConfigured()) {
      return {
        configured: false,
        provider: "google",
        redirectUri: env.GOOGLE_REDIRECT_URI,
        message:
          "Google OAuth is not configured on auth-service yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to services/auth-service/.env.",
      };
    }

    const client = this.getClient();
    const safeReturnUrl = sanitizeReturnUrl(rawReturnUrl);
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
    const nonce = randomBytes(16).toString("base64url");
    const exp = Date.now() + STATE_TTL_SECONDS * 1000;

    await this.storeNonce(nonce, exp);

    const state = this.sealState({
      nonce,
      codeVerifier,
      returnUrl: safeReturnUrl,
      exp,
    });

    const authUrl = client.generateAuthUrl({
      access_type: "offline",
      scope: ["openid", "email", "profile"],
      state,
      prompt: "select_account",
      code_challenge: codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      redirect_uri: env.GOOGLE_REDIRECT_URI,
    });

    return {
      configured: true,
      provider: "google",
      authUrl,
      redirectUri: env.GOOGLE_REDIRECT_URI,
    };
  }

  async exchangeCodeAndVerify(code: string, stateToken: string): Promise<VerifiedGoogleProfile> {
    const client = this.getClient();
    const state = this.unsealState(stateToken);
    await this.consumeNonce(state.nonce, state.exp);

    let idToken: string | undefined | null;
    try {
      const { tokens } = await client.getToken({
        code,
        codeVerifier: state.codeVerifier,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
      });
      idToken = tokens.id_token;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to exchange Google authorization code";
      throw new BadRequestException(`Google authorization failed: ${detail}`);
    }

    if (!idToken) {
      throw new UnauthorizedException("Google did not return an OpenID Connect ID token.");
    }

    const profile = await this.verifyGoogleIdToken(idToken);
    return {
      ...profile,
      returnUrl: sanitizeReturnUrl(state.returnUrl),
    };
  }

  async verifyGoogleIdToken(idToken: string): Promise<Omit<VerifiedGoogleProfile, "returnUrl">> {
    const client = this.getClient();
    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: env.GOOGLE_CLIENT_ID,
      });
      const payload = ticket.getPayload();
      if (!payload?.sub || !payload.email) {
        throw new UnauthorizedException("Google token is missing required user identity claims.");
      }
      if (!payload.email_verified) {
        throw new UnauthorizedException("Your Google email address is not verified.");
      }

      return {
        googleId: payload.sub,
        email: payload.email.trim().toLowerCase(),
        name: payload.name?.trim() || payload.email.split("@")[0],
        avatarUrl: payload.picture || undefined,
        emailVerified: true,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException("Invalid or expired Google ID token.");
    }
  }
}
