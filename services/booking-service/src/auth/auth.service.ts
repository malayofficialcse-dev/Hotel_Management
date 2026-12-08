import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import axios from "axios";

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: string;
  hotelId: string;
  permissions?: Record<string, unknown> | null;
}

interface AuthValidationResponse {
  valid?: boolean;
  user?: {
    id?: string;
    email?: string;
    role?: string;
    hotelId?: string;
    permissions?: Record<string, unknown> | null;
  } | null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly baseUrl = (
    process.env.AUTH_SERVICE_URL ?? "http://localhost:8001"
  ).replace(/\/+$/, "");

  async validateToken(token: string): Promise<AuthenticatedUser> {
    let response;
    try {
      response = await axios.post<AuthValidationResponse>(
        `${this.baseUrl}/internal/auth/validate`,
        { token },
        { timeout: 4000, validateStatus: () => true },
      );
    } catch (error) {
      throw new ServiceUnavailableException(
        `Booking service cannot reach the authentication service: ${error instanceof Error ? error.message : "request failed"}`,
      );
    }

    if (response.status !== 200) {
      if (response.status === 401) {
        throw new UnauthorizedException("Invalid or expired token");
      }
      throw new ServiceUnavailableException(
        `Authentication service returned HTTP ${response.status}`,
      );
    }

    const user = response.data?.user;
    if (!response.data?.valid || !user || !user.id || !UUID_PATTERN.test(user.id)) {
      throw new UnauthorizedException("Invalid or expired token");
    }

    return {
      id: user.id,
      email: user.email ?? "",
      role: user.role ?? "",
      hotelId: user.hotelId ?? "",
      permissions: user.permissions ?? null,
    };
  }

  async validateOptionalToken(token: string): Promise<AuthenticatedUser | null> {
    try {
      return await this.validateToken(token);
    } catch (error) {
      this.logger.warn(
        `Optional token was not accepted: ${error instanceof Error ? error.message : "validation failed"}`,
      );
      return null;
    }
  }
}
