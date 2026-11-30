import { Controller, Post, Body, Get, Param, Req, ForbiddenException, Inject, UnauthorizedException, NotFoundException } from "@nestjs/common";
import type { Request } from "express";
import { PaymentService } from "../services/payment.service.js";
import { CreatePaymentIntentDto, ConfirmPaymentDto, RefundDto } from "../models/payment.dto.js";

@Controller("api/v1/payments")
export class PaymentController {
  constructor(@Inject(PaymentService) private readonly paymentService: PaymentService) { }

  @Get("health")
  healthCheck() {
    return { status: "UP", service: "payment-service", engine: "NestJS + PostgreSQL (Prisma)", port: 8006 };
  }

  @Post("intent")
  createIntent(@Body() dto: CreatePaymentIntentDto, @Req() request: Request & { user?: { id: string } }) {
    if (!request.user?.id) throw new UnauthorizedException();
    return this.paymentService.createIntent(dto, request.user.id, request.headers.authorization || "");
  }

  @Post("confirm")
  confirmPayment(@Body() dto: ConfirmPaymentDto, @Req() request: Request & { user?: { id: string } }) {
    if (!request.user?.id) throw new UnauthorizedException();
    return this.paymentService.confirmPayment(dto, request.user.id, request.headers.authorization || "");
  }

  @Post("refund")
  processRefund(@Body() dto: RefundDto, @Req() request: Request & { user?: { role?: string } }) {
    if (request.user?.role !== "ADMIN" && request.user?.role !== "SUPER_ADMIN") {
      throw new ForbiddenException("Administrator access required");
    }
    return this.paymentService.processRefund(dto);
  }

  @Get("booking/:bookingId")
  async getByBooking(@Param("bookingId") bookingId: string, @Req() request: Request & { user?: { id: string } }) {
    const payment = await this.paymentService.getByBookingId(bookingId);
    if (!payment || payment.userId !== request.user?.id) throw new NotFoundException("Payment not found");
    return payment;
  }

  @Get("lookup")
  async lookupByCode(@Req() request: Request & { user?: { id: string } }) {
    const code = (request.query.code as string) || "";
    const payment = await this.paymentService.getByBookingCode(code);
    if (!payment || payment.userId !== request.user?.id) throw new NotFoundException("Payment not found");
    return payment;
  }

  @Get("code/:code")
  async getByBookingCode(@Param("code") code: string, @Req() request: Request & { user?: { id: string } }) {
    const payment = await this.paymentService.getByBookingCode(code);
    if (!payment || payment.userId !== request.user?.id) throw new NotFoundException("Payment not found");
    return payment;
  }

  @Get("admin")
  getAdminPayments(@Req() request: Request & { user?: { role?: string } }) {
    if (request.user?.role !== "ADMIN" && request.user?.role !== "SUPER_ADMIN") throw new ForbiddenException("Administrator access required");
    return this.paymentService.getAdminPayments();
  }
}

