import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import {
  PaymentEntity,
  RefundEntity,
  CreatePaymentData,
  UpdatePaymentStatusData,
  CreateRefundData,
  PaymentStatus,
} from '../models/payment.entity';

@Injectable()
export class PaymentRepository extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentRepository.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    // Keep historical invoice rows: one booking may have a successful initial
    // payment and any number of separately paid reservation changes.
    await this.$executeRawUnsafe(`ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_booking_id_key`);
    await this.$executeRawUnsafe(`DROP INDEX IF EXISTS payments_booking_id_key`);
    await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS idx_payments_booking_created_at ON payments (booking_id, created_at DESC)`);
    await this.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS payment_invoice_sequences (
        year INTEGER PRIMARY KEY,
        last_value INTEGER NOT NULL DEFAULT 0 CHECK (last_value >= 0)
      )
    `);
    await this.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS restaurant_payments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id UUID NOT NULL UNIQUE,
        order_code VARCHAR(40) NOT NULL,
        user_id UUID,
        amount NUMERIC(10, 2) NOT NULL,
        currency VARCHAR(8) NOT NULL DEFAULT 'INR',
        status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
        provider VARCHAR(32) NOT NULL DEFAULT 'STRIPE',
        stripe_intent_id VARCHAR(128) UNIQUE,
        payment_method VARCHAR(64),
        receipt_url TEXT,
        metadata JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    this.logger.log('Database connected');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Database disconnected');
  }

  async findById(id: string): Promise<PaymentEntity | null> {
    return this.payment.findUnique({
      where: { id },
      include: { refunds: true },
    }) as Promise<PaymentEntity | null>;
  }

  async anonymizeUser(userId: string) {
    const [bookings, restaurants] = await Promise.all([
      this.$executeRaw`UPDATE payments SET user_id = NULL, receipt_url = NULL, metadata = NULL WHERE user_id = ${userId}::uuid`,
      this.$executeRaw`UPDATE restaurant_payments SET user_id = NULL, receipt_url = NULL, metadata = NULL WHERE user_id = ${userId}::uuid`,
    ]);
    return { anonymizedPayments: Number(bookings) + Number(restaurants) };
  }

  async findByBookingId(bookingId: string): Promise<PaymentEntity | null> {
    return this.payment.findFirst({
      where: { bookingId },
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
    }) as Promise<PaymentEntity | null>;
  }

  async findManyByBookingId(bookingId: string): Promise<PaymentEntity[]> {
    return this.payment.findMany({
      where: { bookingId },
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
    }) as Promise<PaymentEntity[]>;
  }

  async findByBookingCode(bookingCode: string): Promise<PaymentEntity | null> {
    return this.payment.findFirst({
      where: { bookingCode },
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
    }) as Promise<PaymentEntity | null>;
  }

  async findManyByBookingCode(bookingCode: string): Promise<PaymentEntity[]> {
    return this.payment.findMany({
      where: { bookingCode },
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
    }) as Promise<PaymentEntity[]>;
  }

  async nextInvoiceSequence(year: number): Promise<number> {
    const startOfYear = new Date(`${year}-01-01T00:00:00.000Z`);
    const endOfYear = new Date(`${year + 1}-01-01T00:00:00.000Z`);
    const rows = await this.$queryRawUnsafe<Array<{ last_value: number }>>(
      `
        INSERT INTO payment_invoice_sequences (year, last_value)
        SELECT $1, COUNT(*)::INTEGER + 1
        FROM payments
        WHERE status = 'SUCCESS' AND created_at >= $2 AND created_at < $3
        ON CONFLICT (year) DO UPDATE
          SET last_value = payment_invoice_sequences.last_value + 1
        RETURNING last_value
      `,
      year,
      startOfYear,
      endOfYear,
    );
    return Number(rows[0]?.last_value ?? 1);
  }

  async findByStripeIntentId(stripeIntentId: string): Promise<PaymentEntity | null> {
    return this.payment.findUnique({
      where: { stripeIntentId },
      include: { refunds: true },
    }) as Promise<PaymentEntity | null>;
  }

  async findByUserId(userId: string): Promise<PaymentEntity[]> {
    return this.payment.findMany({
      where: { userId },
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
    }) as Promise<PaymentEntity[]>;
  }

  async findAll(): Promise<PaymentEntity[]> {
    return this.payment.findMany({
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
    }) as Promise<PaymentEntity[]>;
  }

  async createPayment(data: CreatePaymentData): Promise<PaymentEntity> {
    return this.payment.create({
      data: {
        bookingId: data.bookingId,
        bookingCode: data.bookingCode,
        userId: data.userId,
        amount: data.amount,
        currency: data.currency,
        stripeIntentId: data.stripeIntentId,
        provider: data.provider || 'STRIPE',
        status: PaymentStatus.PENDING,
        metadata: data.metadata as any,
      },
      include: { refunds: true },
    }) as Promise<PaymentEntity>;
  }

  async updateStatus(id: string, data: UpdatePaymentStatusData): Promise<PaymentEntity> {
    return this.payment.update({
      where: { id },
      data: {
        status: data.status,
        ...(data.amount != null && { amount: data.amount }),
        ...(data.paymentMethod && { paymentMethod: data.paymentMethod }),
        ...(data.receiptUrl && { receiptUrl: data.receiptUrl }),
        ...(data.metadata && { metadata: data.metadata as any }),
      },
      include: { refunds: true },
    }) as Promise<PaymentEntity>;
  }

  async updatePaymentIntent(id: string, data: { amount: number; stripeIntentId: string; provider?: string; paymentMethod?: string; status: PaymentStatus; metadata?: Record<string, unknown> }): Promise<PaymentEntity> {
    return this.payment.update({
      where: { id },
      data: {
        amount: data.amount,
        stripeIntentId: data.stripeIntentId,
        ...(data.provider && { provider: data.provider }),
        ...(data.paymentMethod && { paymentMethod: data.paymentMethod }),
        status: data.status,
        ...(data.metadata && { metadata: data.metadata as any }),
      },
      include: { refunds: true },
    }) as Promise<PaymentEntity>;
  }

  async updateStatusByStripeIntentId(
    stripeIntentId: string,
    data: UpdatePaymentStatusData,
  ): Promise<PaymentEntity> {
    return this.payment.update({
      where: { stripeIntentId },
      data: {
        status: data.status,
        ...(data.paymentMethod && { paymentMethod: data.paymentMethod }),
        ...(data.receiptUrl && { receiptUrl: data.receiptUrl }),
        ...(data.metadata && { metadata: data.metadata as any }),
      },
      include: { refunds: true },
    }) as Promise<PaymentEntity>;
  }

  async createRefund(data: CreateRefundData): Promise<RefundEntity> {
    return this.refund.create({
      data: {
        paymentId: data.paymentId,
        amount: data.amount,
        reason: data.reason,
        stripeRefundId: data.stripeRefundId,
        status: data.status || 'SUCCESS',
      },
    }) as Promise<RefundEntity>;
  }

  async getRefundsByPaymentId(paymentId: string): Promise<RefundEntity[]> {
    return this.refund.findMany({
      where: { paymentId },
      orderBy: { createdAt: 'desc' },
    }) as Promise<RefundEntity[]>;
  }
}
