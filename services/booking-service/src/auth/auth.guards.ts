import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request } from "express";
import { AuthService, AuthenticatedUser } from "./auth.service";

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export type BookingPermissionModule =
  | "reservations"
  | "housekeeping"
  | "rooms"
  | "restaurants"
  | "restaurantFrontDesk"
  | "restaurantOrders"
  | "restaurantPayments"
  | "payments";
export type BookingPermissionAction = "view" | "edit";

export interface RequiredBookingPermission {
  module: BookingPermissionModule;
  action: BookingPermissionAction;
}

interface AnyBookingPermission {
  any: RequiredBookingPermission[];
}

const REQUIRED_BOOKING_PERMISSION = "booking:required-permission";
const ROLE_PERMISSION_PRESETS: Record<
  string,
  Partial<Record<BookingPermissionModule, Partial<Record<BookingPermissionAction, boolean>>>>
> = {
  HOTEL_MANAGER: {
    reservations: { view: true, edit: true },
    housekeeping: { view: true, edit: true },
    rooms: { view: true },
    restaurants: { view: true, edit: true },
    restaurantFrontDesk: { view: true, edit: true },
    restaurantOrders: { view: true, edit: true },
    restaurantPayments: { view: true },
    payments: { view: true },
  },
  FRONT_DESK: {
    reservations: { view: true, edit: true },
    housekeeping: { view: true, edit: true },
    rooms: { view: true },
    restaurants: { view: true },
    restaurantFrontDesk: { view: true, edit: true },
    restaurantOrders: { view: false, edit: false },
    restaurantPayments: { view: false },
    payments: { view: true },
  },
  RESTAURANT_MANAGER: {
    restaurants: { view: true, edit: true },
    restaurantFrontDesk: { view: true, edit: true },
    restaurantOrders: { view: true, edit: true },
    restaurantPayments: { view: true },
  },
  RESTAURANT_STAFF: {
    restaurants: { view: true, edit: true },
    restaurantFrontDesk: { view: true, edit: true },
    restaurantOrders: { view: true, edit: true },
    restaurantPayments: { view: false },
  },
  HOUSEKEEPING_SUPERVISOR: {
    housekeeping: { view: true, edit: true },
    rooms: { view: true },
  },
  STAFF: {
    housekeeping: { view: true, edit: true },
    rooms: { view: true },
  },
  AUDITOR: {
    reservations: { view: true },
    rooms: { view: true },
    restaurants: { view: true },
    payments: { view: true },
    restaurantPayments: { view: true },
  },
};

export function RequireBookingPermission(
  module: BookingPermissionModule,
  action: BookingPermissionAction,
) {
  return SetMetadata(REQUIRED_BOOKING_PERMISSION, { module, action });
}

export function RequireAnyBookingPermission(...permissions: RequiredBookingPermission[]) {
  return SetMetadata(REQUIRED_BOOKING_PERMISSION, { any: permissions } satisfies AnyBookingPermission);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bearerToken(request: Request): string | null {
  const header = request.header("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = bearerToken(request);
    if (!token) {
      throw new UnauthorizedException("Missing or invalid token");
    }
    request.user = await this.authService.validateToken(token);
    return true;
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = bearerToken(request);
    request.user = token
      ? (await this.authService.validateOptionalToken(token)) ?? undefined
      : undefined;
    return true;
  }
}

@Injectable()
export class BookingPermissionGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    const role = user?.role.trim().toUpperCase() ?? "";
    const requirement = this.reflector.get<RequiredBookingPermission | AnyBookingPermission>(
      REQUIRED_BOOKING_PERMISSION,
      context.getHandler(),
    );
    if (!requirement) {
      throw new ForbiddenException("Booking permission requirement is not configured");
    }
    const requiredPermissions = "any" in requirement ? requirement.any : [requirement];

    if (["ADMIN", "SUPER_ADMIN", "HOTEL_HEAD"].includes(role)) return true;
    if (!role || role === "CUSTOMER") {
      throw new ForbiddenException("Staff access required");
    }

    const directPermissions = user?.permissions;
    const hasPermission = (permission: RequiredBookingPermission) => {
      if (isRecord(directPermissions) && Object.keys(directPermissions).length > 0) {
        const modulePermissions = directPermissions[permission.module];
        if (isRecord(modulePermissions) && modulePermissions[permission.action] === true) return true;
        return (permission.module === "restaurantFrontDesk" || permission.module === "restaurantOrders" || permission.module === "restaurantPayments") &&
          !Object.prototype.hasOwnProperty.call(directPermissions, permission.module) &&
          ROLE_PERMISSION_PRESETS[role]?.[permission.module]?.[permission.action] === true;
      }
      return ROLE_PERMISSION_PRESETS[role]?.[permission.module]?.[permission.action] === true;
    };
    if (requiredPermissions.some(hasPermission)) return true;

    throw new ForbiddenException(
      `Missing ${requiredPermissions.map(({ module, action }) => `${module}.${action}`).join(" or ")} permission`,
    );
  }
}
