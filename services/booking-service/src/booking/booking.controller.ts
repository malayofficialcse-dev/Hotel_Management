import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import {
  AuthGuard,
  AuthenticatedRequest,
  OptionalAuthGuard,
  BookingPermissionGuard,
  RequireBookingPermission,
} from "../auth/auth.guards";
import { AuthenticatedUser } from "../auth/auth.service";
import { BookingService } from "./booking.service";
import { Booking } from "./booking.types";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SERVICE_REQUEST_TYPES = new Set([
  "EXTRA_TOWELS",
  "HOUSEKEEPING",
  "MAINTENANCE",
  "LATE_CHECKOUT",
  "ACCESSIBILITY",
  "OTHER",
]);
const SERVICE_REQUEST_STATUSES = new Set([
  "ACKNOWLEDGED",
  "IN_PROGRESS",
  "COMPLETED",
  "DECLINED",
]);

function success<T>(data: T): { success: true; data: T } {
  return { success: true, data };
}

function requireUuid(value: string, label: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new BadRequestException(`Invalid ${label} UUID`);
  }
  return value;
}

function userFrom(request: AuthenticatedRequest): AuthenticatedUser {
  if (!request.user) throw new UnauthorizedException("Authentication required");
  return request.user;
}

function bodyRecord(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("Invalid request");
  }
  return body as Record<string, unknown>;
}

function mayAccess(user: AuthenticatedUser | undefined, booking: Booking): boolean {
  if (!user) return false;
  const role = user.role.trim().toUpperCase();
  if (role === "ADMIN" || role === "SUPER_ADMIN") return true;
  if (role !== "CUSTOMER") return user.hotelId !== "" && user.hotelId === booking.hotel_id;
  return booking.user_id !== undefined && booking.user_id === user.id;
}

function internalSecretMatches(provided: string | undefined): boolean {
  const expected = (process.env.INTERNAL_SERVICE_SECRET ?? "").trim();
  if (!expected || !provided || Buffer.byteLength(expected) !== Buffer.byteLength(provided)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

@Controller()
export class BookingController {
  constructor(@Inject(BookingService) private readonly bookingService: BookingService) {}

  @Get("health")
  health(): Record<string, string | number> {
    return {
      status: "UP",
      service: "booking-service",
      engine: "NestJS + PostgreSQL",
      port: Number(process.env.PORT ?? 8005),
    };
  }

  @Delete("internal/users/:userId/anonymize")
  async anonymizeUser(@Param("userId") userId: string, @Headers("x-internal-service-secret") secret?: string) {
    if (!internalSecretMatches(secret)) throw new ForbiddenException("Internal service access required");
    return this.bookingService.anonymizeUser(userId);
  }

  @Get("api/v1/bookings/availability")
  async availability(
    @Query("roomTypeId") roomTypeId: string,
    @Query("startDate") startDate: string,
    @Query("endDate") endDate: string,
  ) {
    return success(
      await this.bookingService.getAvailabilityCalendar(
        roomTypeId,
        startDate,
        endDate,
      ),
    );
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("rooms", "view")
  @Get("api/v1/bookings/admin/room-occupancy")
  async adminRoomOccupancy(
    @Query("roomTypeIds") roomTypeIdsQuery: unknown,
    @Query("startDate") startDate: string,
    @Query("endDate") endDate: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const rawRoomTypeIds: unknown[] = (Array.isArray(roomTypeIdsQuery)
      ? roomTypeIdsQuery
      : typeof roomTypeIdsQuery === "string"
        ? roomTypeIdsQuery.split(",")
        : []);
    if (rawRoomTypeIds.length === 0 || rawRoomTypeIds.length > 100) {
      throw new BadRequestException("Provide 1 to 100 unique room type IDs");
    }
    const roomTypeIds = rawRoomTypeIds.map((id) => {
      if (typeof id !== "string") {
        throw new BadRequestException("Room type IDs must be strings");
      }
      return id.trim();
    });
    if (
      roomTypeIds.some((id) => !id || id.length > 128) ||
      new Set(roomTypeIds).size !== roomTypeIds.length
    ) {
      throw new BadRequestException("Provide 1 to 100 unique room type IDs");
    }

    const user = userFrom(request);
    const role = user.role.trim().toUpperCase();
    const isGlobalAdmin = ["ADMIN", "SUPER_ADMIN"].includes(role);
    const hotelId = isGlobalAdmin ? "" : user.hotelId.trim();
    if (!hotelId && !isGlobalAdmin) {
      throw new ForbiddenException("Your staff account is not assigned to a hotel");
    }
    return success(
      await this.bookingService.getRoomOccupancyCalendar(
        roomTypeIds,
        startDate,
        endDate,
        hotelId,
      ),
    );
  }

  @Get("internal/rooms/:roomTypeId/availability")
  async internalAvailability(
    @Param("roomTypeId") roomTypeId: string,
    @Query("startDate") startDate: string,
    @Query("endDate") endDate: string,
  ) {
    return success(
      await this.bookingService.getAvailabilityCalendar(
        roomTypeId,
        startDate,
        endDate,
      ),
    );
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/notifications/mine")
  async myNotifications(@Req() request: AuthenticatedRequest) {
    return success(
      await this.bookingService.getGuestNotifications(userFrom(request).id),
    );
  }

  @UseGuards(AuthGuard)
  @Patch("api/v1/bookings/notifications/:notificationId/read")
  async markNotificationRead(
    @Param("notificationId") notificationId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.bookingService.markGuestNotificationRead(
      requireUuid(notificationId, "notification"),
      userFrom(request).id,
    );
    return { success: true };
  }

  @UseGuards(OptionalAuthGuard)
  @Post("api/v1/bookings/hold")
  @HttpCode(HttpStatus.CREATED)
  async hold(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.bookingService.holdRoom(body, request.user));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/mine")
  async myBookings(@Req() request: AuthenticatedRequest) {
    const bookings = await this.bookingService.getUserBookings(userFrom(request).id);
    return success({ bookings, total: bookings.length });
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("reservations", "edit")
  @Patch("api/v1/bookings/admin/:id")
  async updateAdminBooking(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(
      await this.bookingService.updateBooking(
        requireUuid(id, "booking"),
        userFrom(request),
        body,
        true,
      ),
    );
  }

  @UseGuards(AuthGuard)
  @Patch("api/v1/bookings/:id")
  async updateMyBooking(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(
      await this.bookingService.updateBooking(
        requireUuid(id, "booking"),
        userFrom(request),
        body,
      ),
    );
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("housekeeping", "view")
  @Get("api/v1/bookings/service-requests/admin")
  async adminServiceRequests(@Req() request: AuthenticatedRequest) {
    const user = userFrom(request);
    const role = user.role.trim().toUpperCase();
    const hotelId = ["ADMIN", "SUPER_ADMIN"].includes(role) ? "" : user.hotelId;
    if (!hotelId && !["ADMIN", "SUPER_ADMIN"].includes(role)) {
      throw new ForbiddenException("Your staff account is not assigned to a hotel");
    }
    return success(await this.bookingService.listAllGuestServiceRequests(hotelId));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("housekeeping", "edit")
  @Patch("api/v1/bookings/service-requests/:requestId")
  async updateServiceRequest(
    @Param("requestId") requestId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const id = requireUuid(requestId, "request");
    const payload = bodyRecord(body);
    const status = typeof payload.status === "string" ? payload.status : "";
    if (!SERVICE_REQUEST_STATUSES.has(status)) {
      throw new BadRequestException("Invalid request status");
    }
    const user = userFrom(request);
    const role = user.role.trim().toUpperCase();
    const hotelId = ["ADMIN", "SUPER_ADMIN"].includes(role) ? "" : user.hotelId;
    if (!hotelId && !["ADMIN", "SUPER_ADMIN"].includes(role)) {
      throw new ForbiddenException("Your staff account is not assigned to a hotel");
    }
    return success(
      await this.bookingService.updateGuestServiceRequestStatus(id, status, hotelId),
    );
  }

  @UseGuards(AuthGuard)
  @Post("api/v1/bookings/:id/service-requests")
  @HttpCode(HttpStatus.CREATED)
  async createServiceRequest(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const bookingId = requireUuid(id, "booking");
    const payload = bodyRecord(body);
    const requestType =
      typeof payload.requestType === "string" ? payload.requestType.trim() : "";
    const details = typeof payload.details === "string" ? payload.details.trim() : "";
    if (!SERVICE_REQUEST_TYPES.has(requestType) || details.length > 500) {
      throw new BadRequestException(
        "Choose a valid request type and keep details under 500 characters",
      );
    }
    return success(
      await this.bookingService.createGuestServiceRequest(
        bookingId,
        userFrom(request).id,
        requestType,
        details,
      ),
    );
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/:id/service-requests")
  async listServiceRequests(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(
      await this.bookingService.listGuestServiceRequests(
        requireUuid(id, "booking"),
        userFrom(request).id,
      ),
    );
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("reservations", "view")
  @Get("api/v1/bookings/admin")
  async adminBookings(
    @Query("page") pageText: string,
    @Query("limit") limitText: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const user = userFrom(request);
    const role = user.role.trim().toUpperCase();
    const hotelId = ["ADMIN", "SUPER_ADMIN"].includes(role) ? "" : user.hotelId;
    if (!hotelId && !["ADMIN", "SUPER_ADMIN"].includes(role)) {
      throw new ForbiddenException("Your staff account is not assigned to a hotel");
    }
    return success(
      await this.bookingService.getAdminBookings(
        Number.parseInt(pageText, 10) || 0,
        Number.parseInt(limitText, 10) || 0,
        hotelId,
      ),
    );
  }

  @UseGuards(OptionalAuthGuard)
  @Post("api/v1/bookings/:id/confirm")
  @HttpCode(HttpStatus.OK)
  async confirm(
    @Param("id") id: string,
    @Headers("x-internal-service-secret") internalSecret: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const bookingId = requireUuid(id, "booking");
    const role = request.user?.role.trim().toUpperCase() ?? "";
    const isStaff = [
      "ADMIN",
      "SUPER_ADMIN",
      "HOTEL_HEAD",
      "HOTEL_MANAGER",
      "STAFF",
      "HOTEL_STAFF",
    ].includes(role);
    if (!internalSecretMatches(internalSecret) && !isStaff) {
      throw new ForbiddenException(
        "Only payment confirmation or authorized staff may confirm a reservation",
      );
    }
    const current = await this.bookingService.getBookingById(bookingId);
    if (!mayAccess(request.user, current)) throw new NotFoundException("Booking not found");
    const booking = await this.bookingService.confirmBooking(bookingId);
    return {
      success: true,
      message: "Booking confirmed successfully",
      data: booking,
    };
  }

  @UseGuards(AuthGuard)
  @Post("api/v1/bookings/:id/extend-hold")
  @HttpCode(HttpStatus.OK)
  async extendHold(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const bookingId = requireUuid(id, "booking");
    const current = await this.bookingService.getBookingById(bookingId);
    if (!mayAccess(request.user, current)) throw new NotFoundException("Booking not found");
    return {
      success: true,
      data: await this.bookingService.extendPaymentHold(bookingId),
    };
  }

  @UseGuards(AuthGuard)
  @Post("api/v1/bookings/:id/cancel")
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      success: true,
      message: "Booking cancelled successfully",
      data: await this.bookingService.cancelBooking(
        requireUuid(id, "booking"),
        userFrom(request),
      ),
    };
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("reservations", "edit")
  @Post("api/v1/bookings/verify-qr")
  @HttpCode(HttpStatus.OK)
  async verifyQr(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    const payload = bodyRecord(body);
    const token = typeof payload.token === "string" ? payload.token.trim() : "";
    if (!token) throw new BadRequestException("Valid token required in body");
    const user = userFrom(request);
    const role = user.role.trim().toUpperCase();
    const hotelId = ["ADMIN", "SUPER_ADMIN"].includes(role) ? "" : user.hotelId;
    if (!hotelId && !["ADMIN", "SUPER_ADMIN"].includes(role)) {
      throw new BadRequestException("Your staff account is not assigned to a hotel");
    }
    const result = await this.bookingService.checkInByQr(token, hotelId);
    return {
      success: true,
      message: result.alreadyCheckedIn
        ? "Guest is already checked in. Pass is active and valid."
        : "Guest checked in successfully. Digital Room Pass validated.",
      alreadyCheckedIn: result.alreadyCheckedIn,
      data: result.booking,
    };
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/code")
  async bookingByCodeQuery(
    @Query("code") code: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.bookingByCode(code, request.user));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/code/:code")
  async bookingByCodePath(
    @Param("code") code: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.bookingByCode(code, request.user));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/qr-pass")
  async qrPassQuery(
    @Query("id") id: string,
    @Query("code") code: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.qrPass(id || code, request.user);
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/:id/qr-pass")
  async qrPassById(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.qrPass(id, request.user);
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/:id")
  async bookingById(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const booking = await this.bookingService.getBookingById(
      requireUuid(id, "booking"),
    );
    if (!mayAccess(request.user, booking)) throw new NotFoundException("Booking not found");
    return success(booking);
  }

  @Get("internal/rooms/:roomTypeId/booked-count")
  async bookedRoomCount(
    @Param("roomTypeId") roomTypeId: string,
    @Query("checkIn") checkIn: string,
    @Query("checkOut") checkOut: string,
  ) {
    return {
      success: true,
      count: await this.bookingService.getOverlappingCount(
        roomTypeId,
        checkIn,
        checkOut,
      ),
    };
  }

  private async bookingByCode(code: string, user?: AuthenticatedUser) {
    if (!code) throw new BadRequestException("Booking code is required");
    let booking = await this.bookingService.getBookingByCode(code);
    if (
      user &&
      user.role.trim().toUpperCase() === "CUSTOMER" &&
      !booking.user_id &&
      user.email.trim()
    ) {
      booking =
        (await this.bookingService.claimUnlinkedBookingByEmail(
          code,
          user.id,
          user.email,
        )) ?? booking;
    }
    if (!mayAccess(user, booking)) throw new NotFoundException("Booking not found");
    return booking;
  }

  private async qrPass(idOrCode: string, user?: AuthenticatedUser) {
    if (!idOrCode) throw new BadRequestException("Booking id or code is required");
    let booking: Booking;
    if (UUID_PATTERN.test(idOrCode)) {
      booking = await this.bookingService.getBookingById(idOrCode);
    } else {
      booking = await this.bookingService.getBookingByCode(idOrCode);
    }
    if (!mayAccess(user, booking)) throw new NotFoundException("Booking not found");
    const pass = await this.bookingService.generateQrPass(booking.id);
    return success({
      token: pass.token,
      booking: pass.booking,
      digitalPass: {
        wifiSsid: `StayEase_${booking.hotel_name.replaceAll(" ", "")}`,
        wifiPassword: `StayEase@${new Date(booking.check_in_date).getUTCFullYear()}`,
        hotelPhone: "+91 832 245 6789",
        emergencyPhone: "+91 832 245 9999",
        frontDesk: "Dial 9 / Lobby Tower A",
        digitalPassMode: "HMAC-SHA256 Signed FastPass",
        roomAssigned: booking.room_type_name,
      },
    });
  }
}
