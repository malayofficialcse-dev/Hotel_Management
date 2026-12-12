import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import {
  AuthGuard,
  AuthenticatedRequest,
  BookingPermissionGuard,
  OptionalAuthGuard,
  RequireAnyBookingPermission,
  RequireBookingPermission,
} from "../auth/auth.guards";
import { AuthenticatedUser } from "../auth/auth.service";
import { RestaurantDiningService } from "./restaurant-dining.service";

function userFrom(request: AuthenticatedRequest): AuthenticatedUser {
  if (!request.user) throw new UnauthorizedException("Authentication required");
  return request.user;
}

function validId(value: string, label: string): string {
  const trimmed = value.trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed);
  const isMongoId = /^[0-9a-f]{24}$/i.test(trimmed);
  if (!isUuid && !isMongoId) throw new BadRequestException(`Invalid ${label}`);
  return trimmed;
}

function bodyRestaurantId(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("A restaurant ID is required");
  }
  const restaurantId = (body as Record<string, unknown>).restaurantId;
  if (typeof restaurantId !== "string") throw new BadRequestException("A restaurant ID is required");
  return validId(restaurantId, "restaurant ID");
}

function success<T>(data: T): { success: true; data: T } {
  return { success: true, data };
}

@Controller()
export class RestaurantDiningController {
  constructor(
    @Inject(RestaurantDiningService)
    private readonly dining: RestaurantDiningService,
  ) {}

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/restaurant-dining/tables")
  async tables(
    @Query("restaurantId") restaurantId: string,
    @Query("startsAt") startsAt: string,
    @Query("durationMinutes") durationMinutes: string,
    @Query("partySize") partySize: string,
    @Query("excludeReservationId") excludeReservationId: string | undefined,
  ) {
    return success(await this.dining.listAvailableTables(
      validId(restaurantId ?? "", "restaurant ID"),
      startsAt,
      durationMinutes,
      partySize,
      excludeReservationId ? validId(excludeReservationId, "reservation ID") : undefined,
    ));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/restaurant-dining/floor-plan")
  async diningFloorPlan(@Query("restaurantId") restaurantId: string) {
    return success(await this.dining.getDiningFloorPlan(
      validId(restaurantId ?? "", "restaurant ID"),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurants", "edit")
  @Patch("api/v1/bookings/restaurant-dining/admin/floor-plan")
  async saveDiningFloorPlan(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.saveDiningFloorPlan(
      body,
      userFrom(request),
      request.header("authorization") ?? "",
    ));
  }

  @UseGuards(AuthGuard)
  @Post("api/v1/bookings/restaurant-dining/reservations")
  @HttpCode(HttpStatus.CREATED)
  async reserve(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.reserveTable(
      body,
      userFrom(request),
      request.header("authorization") ?? "",
    ));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/restaurant-dining/reservations/mine")
  async myReservations(@Req() request: AuthenticatedRequest) {
    return success(await this.dining.listMyReservations(userFrom(request).id));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/restaurant-dining/reservations/:id/qr")
  async reservationQr(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.getReservationQr(validId(id, "reservation ID"), userFrom(request)));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/restaurant-dining/reservations/:id")
  async reservation(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.getReservation(validId(id, "reservation ID"), userFrom(request)));
  }

  @UseGuards(AuthGuard)
  @Patch("api/v1/bookings/restaurant-dining/reservations/:id")
  async updateMyReservation(@Param("id") id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.updateMyReservation(validId(id, "reservation ID"), body, userFrom(request), request.header("authorization") ?? ""));
  }

  @UseGuards(AuthGuard)
  @Post("api/v1/bookings/restaurant-dining/reservations/:id/cancel")
  @HttpCode(HttpStatus.OK)
  async cancelMyReservation(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.cancelMyReservation(validId(id, "reservation ID"), userFrom(request)));
  }

  @UseGuards(AuthGuard)
  @Post("api/v1/bookings/restaurant-dining/orders")
  @HttpCode(HttpStatus.CREATED)
  async createOrder(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const authorization = request.header("authorization") ?? "";
    return success(await this.dining.createOrder(body, userFrom(request), authorization));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurants", "edit")
  @Post("api/v1/bookings/restaurant-dining/admin/orders")
  @HttpCode(HttpStatus.CREATED)
  async createAdminOrder(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const authorization = request.header("authorization") ?? "";
    return success(await this.dining.createOrder(body, userFrom(request), authorization, true));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/restaurant-dining/orders/mine")
  async myOrders(@Req() request: AuthenticatedRequest) {
    return success(await this.dining.listMyOrders(userFrom(request).id));
  }

  @UseGuards(AuthGuard)
  @Get("api/v1/bookings/restaurant-dining/orders/:id")
  async getOrder(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.getOrderPaymentDetails(validId(id, "order ID"), userFrom(request)));
  }

  @UseGuards(OptionalAuthGuard)
  @Post("api/v1/bookings/restaurant-dining/orders/:id/paid")
  @HttpCode(HttpStatus.OK)
  async markOrderPaid(
    @Param("id") id: string,
    @Headers("x-internal-service-secret") internalSecret: string | undefined,
  ) {
    return success(await this.dining.markOrderPaid(validId(id, "order ID"), internalSecret));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("payments", "view")
  @Get("api/v1/bookings/restaurant-dining/admin/payments")
  async adminPaymentReferences(
    @Query("restaurantId") restaurantId: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.listAdminOverview(restaurantId, userFrom(request)));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurantPayments", "view")
  @Get("api/v1/bookings/restaurant-dining/admin/payment-orders")
  async adminRestaurantPaymentOrders(@Req() request: AuthenticatedRequest) {
    return success(await this.dining.listAdminRestaurantPaymentOrders(userFrom(request)));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurants", action: "view" },
    { module: "restaurantFrontDesk", action: "view" },
  )
  @Get("api/v1/bookings/restaurant-dining/admin")
  async adminOverview(
    @Query("restaurantId") restaurantId: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.listAdminOverview(restaurantId, userFrom(request)));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurantOrders", action: "view" },
    { module: "restaurants", action: "view" },
  )
  @Get("api/v1/bookings/restaurant-dining/admin/orders")
  async adminDiningOrders(
    @Query("restaurantId") restaurantId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.listAdminDiningOrders(
      validId(restaurantId ?? "", "restaurant ID"),
      userFrom(request),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurants", action: "view" },
    { module: "restaurantFrontDesk", action: "view" },
  )
  @Get("api/v1/bookings/restaurant-dining/admin/tables")
  async adminTables(
    @Query("restaurantId") restaurantId: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.listAdminTables(restaurantId, userFrom(request)));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurants", action: "view" },
    { module: "restaurantFrontDesk", action: "view" },
  )
  @Get("api/v1/bookings/restaurant-dining/admin/floor-plan")
  async adminFloorPlan(
    @Query("restaurantId") restaurantId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.getAdminDiningFloorPlan(
      validId(restaurantId ?? "", "restaurant ID"),
      userFrom(request),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurants", "edit")
  @Post("api/v1/bookings/restaurant-dining/admin/tables")
  @HttpCode(HttpStatus.CREATED)
  async createTable(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.saveTable(body, userFrom(request), request.header("authorization") ?? ""));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurants", "edit")
  @Patch("api/v1/bookings/restaurant-dining/admin/tables/:id")
  async updateTable(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.saveTable(
      body,
      userFrom(request),
      request.header("authorization") ?? "",
      validId(id, "table ID"),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurants", action: "edit" },
    { module: "restaurantFrontDesk", action: "edit" },
  )
  @Post("api/v1/bookings/restaurant-dining/admin/walk-ins")
  @HttpCode(HttpStatus.CREATED)
  async createWalkIn(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.createWalkIn(
      body,
      userFrom(request),
      request.header("authorization") ?? "",
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurantFrontDesk", "edit")
  @Post("api/v1/bookings/restaurant-dining/admin/verify-qr")
  @HttpCode(HttpStatus.OK)
  async verifyQr(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new BadRequestException("A QR token is required");
    }
    const token = (body as Record<string, unknown>).token;
    if (typeof token !== "string" || !token.trim()) throw new BadRequestException("A QR token is required");
    return success(await this.dining.checkInByQr(
      token.trim(),
      bodyRestaurantId(body),
      userFrom(request),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurantFrontDesk", "view")
  @Post("api/v1/bookings/restaurant-dining/admin/reservations/lookup")
  @HttpCode(HttpStatus.OK)
  async lookupAdminReservation(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new BadRequestException("A reservation code or ID is required");
    }
    return success(await this.dining.lookupAdminReservation(
      (body as Record<string, unknown>).reference,
      bodyRestaurantId(body),
      userFrom(request),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurants", action: "edit" },
    { module: "restaurantFrontDesk", action: "edit" },
  )
  @Patch("api/v1/bookings/restaurant-dining/admin/reservations/:id")
  async updateAdminReservation(@Param("id") id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.updateAdminReservation(validId(id, "reservation ID"), body, userFrom(request), request.header("authorization") ?? ""));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurants", action: "edit" },
    { module: "restaurantFrontDesk", action: "edit" },
  )
  @Post("api/v1/bookings/restaurant-dining/admin/reservations/:id/cancel")
  @HttpCode(HttpStatus.OK)
  async cancelAdminReservation(@Param("id") id: string, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return success(await this.dining.cancelAdminReservation(validId(id, "reservation ID"), body, userFrom(request)));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurantFrontDesk", "edit")
  @Post("api/v1/bookings/restaurant-dining/admin/reservations/:id/check-in")
  @HttpCode(HttpStatus.OK)
  async checkInAdminReservation(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.checkInAdminReservation(
      validId(id, "reservation ID"),
      bodyRestaurantId(body),
      userFrom(request),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireBookingPermission("restaurantFrontDesk", "edit")
  @Post("api/v1/bookings/restaurant-dining/admin/reservations/:id/check-out")
  @HttpCode(HttpStatus.OK)
  async checkOutReservation(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return success(await this.dining.checkOutReservation(
      validId(id, "reservation ID"),
      bodyRestaurantId(body),
      userFrom(request),
    ));
  }

  @UseGuards(AuthGuard, BookingPermissionGuard)
  @RequireAnyBookingPermission(
    { module: "restaurantOrders", action: "edit" },
    { module: "restaurants", action: "edit" },
  )
  @Patch("api/v1/bookings/restaurant-dining/admin/orders/:id/status")
  async updateOrderStatus(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new BadRequestException("An order status is required");
    }
    const status = (body as Record<string, unknown>).status;
    if (typeof status !== "string") throw new BadRequestException("An order status is required");
    return success(await this.dining.updateOrderStatus(
      validId(id, "order ID"),
      bodyRestaurantId(body),
      status,
      userFrom(request),
    ));
  }
}
