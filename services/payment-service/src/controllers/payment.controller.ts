import { Controller, Post, Body, Get, Delete, Headers, Param, Req, ForbiddenException, UnauthorizedException, Inject } from "@nestjs/common";
import { PaymentService } from "../services/payment.service.js";
import { RestaurantPaymentService } from "../services/restaurant-payment.service.js";
import { CreatePaymentIntentDto, ConfirmPaymentDto, RefundDto } from "../models/payment.dto.js";
import type { AuthenticatedRequest } from "../middleware/auth.middleware.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

@Controller("api/v1/payments")
export class PaymentController {
  constructor(
    @Inject(PaymentService) private readonly paymentService: PaymentService,
    @Inject(RestaurantPaymentService) private readonly restaurantPaymentService: RestaurantPaymentService,
  ) { }


  private getAuthContext(request: AuthenticatedRequest) {
    const userId = request.user?.id;
    const authorization = request.headers["authorization"] as string | undefined;
    if (!userId || !authorization) {
      throw new UnauthorizedException("Authenticated session is required");
    }
    return {
      userId,
      role: String(request.user?.role || "CUSTOMER").toUpperCase(),
      hotelId: request.user?.hotelId,
      permissions: request.user?.permissions,
      authorization,
    };
  }

  private assertRestaurantPaymentAccess(role: string, permissions?: Record<string, unknown> | null) {
    if (["ADMIN", "SUPER_ADMIN", "HOTEL_HEAD"].includes(role)) return;
    if (permissions && Object.prototype.hasOwnProperty.call(permissions, "restaurantPayments")) {
      const modulePermissions = permissions.restaurantPayments;
      if (isRecord(modulePermissions) && modulePermissions.view === true) return;
      throw new ForbiddenException("Missing restaurantPayments.view permission");
    }
    if (["HOTEL_MANAGER", "RESTAURANT_MANAGER", "AUDITOR"].includes(role)) return;
    throw new ForbiddenException("Missing restaurantPayments.view permission");
  }

  @Get("health")
  healthCheck() {
    return { status: "UP", service: "payment-service", engine: "NestJS + PostgreSQL (Prisma)", port: 8006 };
  }

  @Post("intent")
  createIntent(@Body() dto: CreatePaymentIntentDto, @Req() request: AuthenticatedRequest) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.createIntent(dto, userId, role, authorization);
  }

  @Post("payment-links")
  createBookingPaymentLink(
    @Body() body: { bookingId?: string; bookingCode?: string },
    @Req() request: AuthenticatedRequest,
  ) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.createRazorpayPaymentLink(
      String(body.bookingId || ""),
      String(body.bookingCode || ""),
      userId,
      role,
      authorization,
    );
  }

  @Post("payment-links/:paymentLinkId/check")
  checkBookingPaymentLink(
    @Param("paymentLinkId") paymentLinkId: string,
    @Body() body: { paymentId?: string },
    @Req() request: AuthenticatedRequest,
  ) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.checkRazorpayPaymentLink(
      String(body.paymentId || ""),
      paymentLinkId,
      userId,
      role,
      authorization,
    );
  }

  @Post("restaurant-orders/intent")
  createRestaurantOrderIntent(
    @Body() body: { orderId?: string; paymentMethod?: string },
    @Req() request: AuthenticatedRequest,
  ) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.restaurantPaymentService.createIntent(
      String(body.orderId || ""),
      userId,
      role,
      authorization,
      body.paymentMethod,
    );
  }

  @Post("restaurant-orders/confirm")
  confirmRestaurantOrderPayment(
    @Body() body: {
      paymentId?: string;
      stripeIntentId?: string;
      paymentMethod?: string;
      razorpayOrderId?: string;
      razorpayPaymentId?: string;
      razorpaySignature?: string;
    },
    @Req() request: AuthenticatedRequest,
  ) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.restaurantPaymentService.confirmPayment(
      String(body.paymentId || ""),
      body.stripeIntentId,
      body.paymentMethod,
      userId,
      role,
      authorization,
      {
        orderId: body.razorpayOrderId,
        paymentId: body.razorpayPaymentId,
        signature: body.razorpaySignature,
      },
    );
  }

  @Get("restaurant-orders/:orderId/bill")
  getRestaurantOrderBill(
    @Param("orderId") orderId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.restaurantPaymentService.getOrderBill(orderId, userId, role, authorization);
  }

  @Get("restaurant-orders/admin")
  getAdminRestaurantOrderPayments(@Req() request: AuthenticatedRequest) {
    const { role, hotelId, authorization } = this.getAuthContext(request);
    if (role === "CUSTOMER") throw new ForbiddenException("Staff access required");
    if (role === "HOTEL_HEAD" && !hotelId) throw new ForbiddenException("Hotel assignment required");
    return this.restaurantPaymentService.getAdminPayments(authorization);
  }

  @Get("restaurant-orders/admin/ledger")
  getAdminRestaurantOrderPaymentLedger(@Req() request: AuthenticatedRequest) {
    const { role, hotelId, authorization, permissions } = this.getAuthContext(request);
    this.assertRestaurantPaymentAccess(role, permissions);
    if (role === "HOTEL_HEAD" && !hotelId) throw new ForbiddenException("Hotel assignment required");
    return this.restaurantPaymentService.getAdminPayments(authorization, true);
  }

  @Post("confirm")
  confirmPayment(@Body() dto: ConfirmPaymentDto, @Req() request: AuthenticatedRequest) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.confirmPayment(dto, userId, role, authorization);
  }

  @Post("refund")
  processRefund(@Body() dto: RefundDto, @Req() request: AuthenticatedRequest) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.processRefund(dto, userId, role, authorization);
  }

  @Get("booking/:bookingId")
  getByBooking(@Param("bookingId") bookingId: string, @Req() request: AuthenticatedRequest) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.getByBookingId(bookingId, userId, role, authorization);
  }

  @Get("booking/:bookingId/history")
  getBookingPaymentHistory(@Param("bookingId") bookingId: string, @Req() request: AuthenticatedRequest) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.getPaymentHistoryByBookingId(bookingId, userId, role, authorization);
  }

  @Get("lookup")
  lookupByCode(@Req() request: AuthenticatedRequest) {
    const { userId, role, authorization } = this.getAuthContext(request);
    const code = (request.query.code as string) || "";
    const invoice = (request.query.invoice as string) || undefined;
    return this.paymentService.getByBookingCode(code, userId, role, authorization, invoice);
  }

  @Get("code/:code")
  getByBookingCode(@Param("code") code: string, @Req() request: AuthenticatedRequest) {
    const { userId, role, authorization } = this.getAuthContext(request);
    return this.paymentService.getByBookingCode(code, userId, role, authorization);
  }

  @Get("admin")
  getAdminPayments(@Req() request: AuthenticatedRequest) {
    const { role, hotelId, authorization } = this.getAuthContext(request);
    if (role === "CUSTOMER") throw new ForbiddenException("Staff or administrator access required");
    if (role === "HOTEL_HEAD" && !hotelId) {
      throw new ForbiddenException("Hotel assignment required to view payments");
    }
    return this.paymentService.getAdminPayments(role === "HOTEL_HEAD" ? hotelId : undefined, authorization);
  }
}

@Controller()
export class InternalPaymentController {
  constructor(@Inject(PaymentService) private readonly paymentService: PaymentService) {}

  @Delete("internal/users/:userId/anonymize")
  anonymizeUser(@Param("userId") userId: string, @Headers("x-internal-service-secret") secret?: string) {
    if (!process.env.INTERNAL_SERVICE_SECRET || secret !== process.env.INTERNAL_SERVICE_SECRET) {
      throw new ForbiddenException("Internal service access required");
    }
    return this.paymentService.anonymizeUser(userId);
  }
}
