import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  ForbiddenException,
  Inject,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import axios from "axios";
import { AuthenticatedUser } from "../auth/auth.service";
import { verifyQrPass, signQrPass } from "../common/qr-pass";
import { DatabaseService } from "../database/database.service";
import { RabbitMqPublisherService } from "../infrastructure/rabbitmq-publisher.service";
import { RedisHoldService } from "../infrastructure/redis-hold.service";
import { BookingRepository } from "./booking.repository";
import {
  AvailabilityCalendar,
  Booking,
  BookingList,
  GuestNotification,
  GuestServiceRequest,
  HoldBookingInput,
  NormalizedHoldBooking,
  UpdateBookingInput,
} from "./booking.types";

interface InventoryResponse {
  inventory: number;
  capacity: number;
  pricePerNight: number;
  cancellationPolicy?: "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE";
  paymentPolicy?: "PAY_NOW" | "PAY_AT_PROPERTY";
}

function getCancellationDeadline(checkInDate: string, policy: InventoryResponse["cancellationPolicy"]): Date | null {
  if (policy === "NON_REFUNDABLE") return null;
  const hours = policy === "FREE_48_HOURS" ? 48 : 24;
  const deadline = new Date(`${checkInDate}T15:00:00+05:30`);
  deadline.setTime(deadline.getTime() - hours * 60 * 60 * 1000);
  return deadline;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function firstText(...values: unknown[]): string {
  return values.map(text).find((value) => value.length > 0) ?? "";
}

function countValue(primary: unknown, alternative: unknown, fallback: number): number {
  if (typeof primary === "number" && Number.isInteger(primary) && primary >= 1) {
    return primary;
  }
  if (
    typeof alternative === "number" &&
    Number.isInteger(alternative) &&
    alternative >= 1
  ) {
    return alternative;
  }
  return fallback;
}

function parseDate(value: string, label: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${label} must use YYYY-MM-DD`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${label} must use YYYY-MM-DD`);
  }
  return parsed;
}

function dateOnly(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function formatBookingDate(value: Date): string {
  return value.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function nightsBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function hotelShortCode(name: string, id: string): string {
  const clean = (name || id).trim();
  if (!clean) return "HTL";
  const words = clean.split(/[ _-]+/).filter(Boolean);
  if (words.length > 1) {
    const initials = words.map((word) => Array.from(word)[0]?.toUpperCase()).join("");
    if (initials.length >= 2) return Array.from(initials).slice(0, 4).join("");
  }
  const letters = Array.from(clean.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase());
  return letters.length >= 3 ? letters.slice(0, 3).join("") : letters.join("") || "HTL";
}

function roomNumber(name: string, id: string): string {
  const fromName = name.match(/\d/g)?.join("") ?? "";
  if (fromName.length >= 2) return fromName.slice(0, 4);
  const fromId = id.match(/\d/g)?.join("") ?? "";
  return fromId.length >= 3 ? fromId.slice(0, 3) : "101";
}

export function normalizeHoldBooking(input: unknown): NormalizedHoldBooking {
  if (!isRecord(input)) {
    throw new BadRequestException("Invalid payload: expected a JSON object");
  }
  const body = input as HoldBookingInput;
  const rawCheckIn = firstText(body.check_in_date, body.check_in, body.checkInDate);
  const rawCheckOut = firstText(body.check_out_date, body.check_out, body.checkOutDate);
  const checkInDate = rawCheckIn.split("T")[0] ?? "";
  const checkOutDate = rawCheckOut.split("T")[0] ?? "";
  let guestFirstName = firstText(body.guest_first_name, body.guestFirstName);
  let guestLastName = firstText(body.guest_last_name, body.guestLastName);
  const legacyGuestName = firstText(body.guest_name, body.guestName);
  if (!guestFirstName && legacyGuestName) {
    const [first, ...rest] = legacyGuestName.split(/\s+/);
    guestFirstName = first ?? "";
    if (!guestLastName) guestLastName = rest.join(" ");
  }

  const normalized: NormalizedHoldBooking = {
    hotelId: firstText(body.hotel_id, body.hotelId),
    hotelName: firstText(body.hotel_name, body.hotelName),
    roomTypeId: firstText(body.room_type_id, body.room_id, body.roomTypeId),
    roomTypeName: firstText(body.room_type_name, body.roomTypeName),
    checkInDate,
    checkOutDate,
    guestsCount: countValue(body.guests_count, body.guestsCount, 0),
    roomCount: countValue(body.room_count, body.roomCount, 1),
    guestFirstName,
    guestLastName,
    guestEmail: firstText(body.guest_email, body.guestEmail),
    guestPhone: firstText(body.guest_phone, body.guestPhone),
    specialRequests: firstText(body.special_requests, body.specialRequests),
  };

  if (!normalized.hotelId || !normalized.roomTypeId) {
    throw new BadRequestException("hotel_id and room_type_id are required");
  }
  if (normalized.roomCount < 1 || normalized.roomCount > 20 || normalized.guestsCount > 100) {
    throw new BadRequestException("room_count or guests_count exceeds the supported limit");
  }
  return normalized;
}

@Injectable()
export class BookingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingService.name);
  private readonly operationsUrl = (
    process.env.ROOM_SERVICE_URL ??
    process.env.HOTEL_SERVICE_URL ??
    "http://localhost:8020"
  ).replace(/\/+$/, "");
  private expiryTimer?: NodeJS.Timeout;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(BookingRepository) private readonly repository: BookingRepository,
    @Inject(RedisHoldService) private readonly redis: RedisHoldService,
    @Inject(RabbitMqPublisherService) private readonly publisher: RabbitMqPublisherService,
  ) {}

  onModuleInit(): void {
    this.expiryTimer = setInterval(() => {
      void this.expireStaleBookings();
    }, 30_000);
    this.expiryTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.expiryTimer) clearInterval(this.expiryTimer);
  }

  async anonymizeUser(userId: string) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM guest_notifications WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM guest_service_requests WHERE user_id = $1", [userId]);
      const bookings = await client.query("UPDATE bookings SET user_id = NULL, guest_first_name = 'Deleted', guest_last_name = 'account', guest_email = 'deleted@account.invalid', guest_phone = '', special_requests = NULL, updated_at = NOW() WHERE user_id = $1", [userId]);
      await client.query("UPDATE restaurant_dining_reservations SET user_id = NULL, guest_name = 'Deleted account', guest_email = 'deleted@account.invalid', guest_phone = '', note = '' WHERE user_id = $1", [userId]);
      await client.query("UPDATE restaurant_dining_orders SET user_id = NULL WHERE user_id = $1", [userId]);
      await client.query("COMMIT");
      return { success: true, anonymizedBookings: bookings.rowCount || 0 };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  private async fetchInventory(roomTypeId: string): Promise<InventoryResponse> {
    try {
      const response = await axios.get<InventoryResponse>(
        `${this.operationsUrl}/internal/rooms/${encodeURIComponent(roomTypeId)}/inventory`,
        { timeout: 5000 },
      );
      if (
        !Number.isFinite(response.data?.inventory) ||
        !Number.isFinite(response.data?.pricePerNight) ||
        !Number.isFinite(response.data?.capacity)
      ) {
        throw new Error("Operations service returned incomplete inventory data");
      }
      return response.data;
    } catch (error) {
      const reason = axios.isAxiosError(error)
        ? error.response
          ? `Operations service returned HTTP ${error.response.status}`
          : error.message
        : error instanceof Error
          ? error.message
          : "inventory request failed";
      throw new ServiceUnavailableException(`Inventory check failed: ${reason}`);
    }
  }

  private async recordBookingChange(
    eventType: string,
    title: string,
    message: string,
    booking: Booking,
  ): Promise<void> {
    if (booking.user_id) {
      try {
        await this.repository.createGuestNotification(
          booking.user_id,
          booking.id,
          eventType,
          title,
          message,
        );
        await this.publisher.publishGuestNotificationUpdate(booking.user_id);
      } catch (error) {
        this.logger.error(
          `Could not persist guest booking notification for ${booking.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    const qrToken = booking.status === "CONFIRMED"
      ? (await this.generateQrPass(booking.id)).token
      : undefined;
    await this.publisher.publish(eventType, {
      event_type: eventType,
      booking_id: booking.id,
      booking_code: booking.booking_code,
      ...(booking.user_id ? { user_id: booking.user_id } : {}),
      guest_email: booking.guest_email,
      guest_phone: booking.guest_phone,
      guest_name: `${booking.guest_first_name} ${booking.guest_last_name}`.trim(),
      hotel_name: booking.hotel_name,
      room_type: booking.room_type_name,
      check_in: dateOnly(booking.check_in_date),
      check_out: dateOnly(booking.check_out_date),
      guests_count: booking.guests_count,
      room_count: booking.room_count,
      total_price: booking.total_price,
      status: booking.status,
      ...(qrToken ? { qrToken } : {}),
      message,
    });
  }

  async holdRoom(input: unknown, user?: AuthenticatedUser): Promise<{
    booking: Booking;
    expires_in_seconds: number;
  }> {
    const request = normalizeHoldBooking(input);
    if (!request.guestEmail && user?.email) request.guestEmail = user.email;
    const checkIn = parseDate(request.checkInDate, "check_in_date");
    const checkOut = parseDate(request.checkOutDate, "check_out_date");
    const nights = nightsBetween(checkIn, checkOut);
    if (nights <= 0) {
      throw new BadRequestException("check_out_date must be after check_in_date");
    }
    if (nights > 365) {
      throw new BadRequestException("A booking cannot exceed 365 nights");
    }

    const client = await this.database.connect();
    let booking: Booking;
    try {
      await client.query("BEGIN");
      await this.repository.lockRoomType(client, request.roomTypeId);
      await this.repository.expireStaleBookingsForRoomType(client, request.roomTypeId);
      const overlapping = await this.repository.getOverlappingCount(
        request.roomTypeId,
        request.checkInDate,
        request.checkOutDate,
        undefined,
        client,
      );
      const inventory = await this.fetchInventory(request.roomTypeId);
      if (inventory.inventory - overlapping < request.roomCount) {
        throw new ConflictException("No rooms available for the requested dates and count");
      }
      if (request.guestsCount < 1) {
        throw new BadRequestException("guests_count must be at least 1");
      }
      if (
        inventory.capacity > 0 &&
        request.guestsCount > inventory.capacity * request.roomCount
      ) {
        throw new BadRequestException("Guest count exceeds this room's capacity");
      }

      const now = new Date();
      const hotelCode = hotelShortCode(request.hotelName, request.hotelId);
      const roomCode = roomNumber(request.roomTypeName, request.roomTypeId);
      const prefix = `${hotelCode}/${now.getUTCFullYear()}/${roomCode}/`;
      await this.repository.lockBookingCodePrefix(client, prefix);
      let sequence =
        (await this.repository.countBookingCodePrefix(client, prefix)) + 1;
      let bookingCode = `${prefix}${String(sequence).padStart(4, "0")}`;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const candidate = `${prefix}${String(sequence + attempt).padStart(4, "0")}`;
        if (!(await this.repository.bookingCodeExists(client, candidate))) {
          bookingCode = candidate;
          break;
        }
      }

      const subtotal =
        inventory.pricePerNight * nights * request.roomCount;
      const taxesAndFees = roundCurrency(subtotal * 0.12);
      const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);
      booking = {
        id: randomUUID(),
        booking_code: bookingCode,
        ...(user ? { user_id: user.id } : {}),
        hotel_id: request.hotelId,
        hotel_name: request.hotelName,
        room_type_id: request.roomTypeId,
        room_type_name: request.roomTypeName,
        check_in_date: request.checkInDate,
        check_out_date: request.checkOutDate,
        total_nights: nights,
        guests_count: request.guestsCount,
        room_count: request.roomCount,
        room_price_per_night: inventory.pricePerNight,
        taxes_and_fees: taxesAndFees,
        total_price: subtotal + taxesAndFees,
        cancellation_policy: inventory.cancellationPolicy || "FREE_24_HOURS",
        payment_policy: inventory.paymentPolicy || "PAY_NOW",
        cancellation_deadline: getCancellationDeadline(request.checkInDate, inventory.cancellationPolicy || "FREE_24_HOURS"),
        status: "PENDING_PAYMENT",
        guest_first_name: request.guestFirstName,
        guest_last_name: request.guestLastName,
        guest_email: request.guestEmail,
        guest_phone: request.guestPhone,
        special_requests: request.specialRequests,
        expires_at: expiresAt,
        created_at: now,
        updated_at: now,
      };
      await this.repository.createBooking(client, booking);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    await this.recordBookingChange(
      "booking.held",
      "Reservation created",
      `Your reservation ${booking.booking_code} was created and is awaiting payment.`,
      booking,
    );
    try {
      await this.redis.setHold(booking.id, booking.booking_code);
    } catch (error) {
      this.logger.error(
        `Failed to set booking hold in Redis for ${booking.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
    return {
      booking,
      expires_in_seconds: Math.max(
        0,
        Math.floor((new Date(booking.expires_at).getTime() - Date.now()) / 1000),
      ),
    };
  }

  async getAvailabilityCalendar(
    roomTypeId: string,
    startDate: string,
    endDate: string,
  ): Promise<AvailabilityCalendar> {
    const start = parseDate(startDate, "startDate");
    const end = parseDate(endDate, "endDate");
    const range = nightsBetween(start, end);
    if (range < 0) {
      throw new BadRequestException("endDate must be on or after startDate");
    }
    if (range > 62) {
      throw new BadRequestException("Availability calendar range cannot exceed 63 days");
    }
    if (!roomTypeId.trim()) {
      throw new BadRequestException("roomTypeId is required");
    }

    const { inventory } = await this.fetchInventory(roomTypeId);
    const rows = await this.repository.getAvailabilityDays(roomTypeId, startDate, endDate);
    const days = rows.map((day) => {
      const availableInventory = Math.max(0, inventory - day.booked_inventory);
      let status: AvailabilityCalendar["days"][number]["status"] = "AVAILABLE";
      if (availableInventory === 0) {
        status = "FULL";
      } else if (availableInventory <= Math.ceil(inventory * 0.3)) {
        status = "LIMITED";
      } else if (day.booked_inventory > 0) {
        status = "PARTIALLY_BOOKED";
      }
      return {
        date: dateOnly(day.date),
        bookedInventory: day.booked_inventory,
        availableInventory,
        isAvailable: availableInventory > 0,
        status,
      };
    });
    return { roomTypeId, startDate, endDate, totalInventory: inventory, days };
  }

  async getRoomOccupancyCalendar(
    roomTypeIds: string[],
    startDate: string,
    endDate: string,
    hotelId: string,
  ): Promise<Array<{ roomTypeId: string; date: string; bookedInventory: number }>> {
    const uniqueRoomTypeIds = [...new Set(roomTypeIds.map((id) => id.trim()).filter(Boolean))];
    if (uniqueRoomTypeIds.length === 0 || uniqueRoomTypeIds.length > 100) {
      throw new BadRequestException("Provide between 1 and 100 room type IDs");
    }

    const start = parseDate(startDate, "startDate");
    const end = parseDate(endDate, "endDate");
    const range = nightsBetween(start, end);
    if (range < 0) {
      throw new BadRequestException("endDate must be on or after startDate");
    }
    if (range > 62) {
      throw new BadRequestException("Availability calendar range cannot exceed 63 days");
    }
    const days = await this.repository.getRoomOccupancyDays(
      uniqueRoomTypeIds,
      startDate,
      endDate,
      hotelId,
    );
    return days.map((day) => ({
      roomTypeId: day.room_type_id,
      date: day.date,
      bookedInventory: day.booked_inventory,
    }));
  }

  async getOverlappingCount(
    roomTypeId: string,
    checkIn: string,
    checkOut: string,
  ): Promise<number> {
    const start = parseDate(checkIn, "check_in");
    const end = parseDate(checkOut, "check_out");
    const nights = nightsBetween(start, end);
    if (nights <= 0 || nights > 365) {
      throw new BadRequestException("Availability range must be between 1 and 365 nights");
    }
    return this.repository.getOverlappingCount(roomTypeId, checkIn, checkOut);
  }

  async getBookingById(id: string): Promise<Booking> {
    const booking = await this.repository.getBookingById(id);
    if (!booking) throw new NotFoundException("Booking not found");
    return booking;
  }

  async getBookingByCode(code: string): Promise<Booking> {
    const booking = await this.repository.getBookingByCode(code);
    if (!booking) throw new NotFoundException("Booking not found");
    return booking;
  }

  async claimUnlinkedBookingByEmail(
    code: string,
    userId: string,
    email: string,
  ): Promise<Booking | null> {
    if (!email.trim()) return null;
    return this.repository.claimUnlinkedBookingByEmail(code, userId, email);
  }

  async confirmBooking(id: string): Promise<Booking> {
    const booking = await this.getBookingById(id);
    if (booking.status === "CONFIRMED") return booking;
    if (booking.status !== "PENDING_PAYMENT") {
      throw new BadRequestException(`Cannot confirm booking in status "${booking.status}"`);
    }

    const confirmed = await this.repository.confirmPendingBooking(id);
    if (!confirmed) {
      const latest = await this.getBookingById(id);
      if (latest.status === "CONFIRMED") return latest;
      throw new BadRequestException("Booking hold has expired and can no longer be confirmed");
    }

    booking.status = "CONFIRMED";
    try {
      await this.redis.removeHold(id);
    } catch (error) {
      this.logger.warn(
        `Failed to remove booking hold from Redis for ${id}: ${error instanceof Error ? error.message : "Redis error"}`,
      );
    }
    await this.recordBookingChange(
      "booking.confirmed",
      "Reservation confirmed",
      `Your reservation ${booking.booking_code} is confirmed.`,
      booking,
    );
    return booking;
  }

  async extendPaymentHold(id: string): Promise<Booking> {
    const booking = await this.getBookingById(id);
    if (booking.status !== "PENDING_PAYMENT") {
      throw new BadRequestException("Only pending reservations can have their payment hold extended");
    }
    const extended = await this.repository.extendPendingBookingHold(id, 30);
    if (!extended) {
      throw new ConflictException("The room hold has expired. Please reserve the room again.");
    }
    const ttlSeconds = Math.ceil((new Date(extended.expires_at).getTime() - Date.now()) / 1000);
    try {
      await this.redis.setHold(extended.id, extended.booking_code, ttlSeconds);
    } catch (error) {
      this.logger.warn(`Failed to refresh Redis hold for ${id}: ${error instanceof Error ? error.message : "Redis error"}`);
    }
    return extended;
  }

  async cancelBooking(
    id: string,
    requester: AuthenticatedUser,
  ): Promise<Booking> {
    const booking = await this.getBookingById(id);
    const role = requester.role.trim().toUpperCase();
    const isStaff = role !== "CUSTOMER";
    if (isStaff) {
      if (!requester.hotelId && !["ADMIN", "SUPER_ADMIN"].includes(role)) {
        throw new ForbiddenException("Your staff account is not assigned to a hotel");
      }
      if (requester.hotelId && booking.hotel_id !== requester.hotelId) {
        throw new ForbiddenException("Not authorised to perform this action");
      }
    } else if (booking.user_id !== requester.id) {
      throw new ForbiddenException("Not authorised to perform this action");
    }

    if (["CANCELLED", "EXPIRED", "CHECKED_OUT"].includes(booking.status)) {
      throw new BadRequestException(
        `Booking with status "${booking.status}" cannot be cancelled`,
      );
    }
    if (booking.status === "CHECKED_IN") {
      throw new BadRequestException("Cannot cancel a booking that is already checked-in");
    }

    const cancelled = await this.repository.cancelBooking(
      id,
      isStaff ? null : requester.id,
      requester.hotelId,
    );
    if (!cancelled) throw new NotFoundException("Booking not found");
    try {
      await this.redis.removeHold(id);
    } catch (error) {
      this.logger.warn(
        `Failed to remove booking hold from Redis for ${id}: ${error instanceof Error ? error.message : "Redis error"}`,
      );
    }
    await this.recordBookingChange(
      "booking.cancelled",
      "Reservation cancelled",
      `Your reservation ${cancelled.booking_code} has been cancelled.`,
      cancelled,
    );
    return cancelled;
  }

  async updateBooking(
    id: string,
    requester: AuthenticatedUser,
    input: unknown,
    staffAuthorized = false,
  ): Promise<Booking> {
    if (!isRecord(input)) {
      throw new BadRequestException("Invalid reservation update");
    }
    const fields = input as UpdateBookingInput;
    const booking = await this.getBookingById(id);
    const role = requester.role.trim().toUpperCase();
    const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
    const isStaff =
      isAdmin ||
      staffAuthorized ||
      ["HOTEL_HEAD", "HOTEL_MANAGER", "STAFF", "HOTEL_STAFF"].includes(role);

    if (!isAdmin && isStaff) {
      if (!requester.hotelId) {
        throw new ForbiddenException("Your staff account is not assigned to a hotel");
      }
      if (booking.hotel_id !== requester.hotelId) {
        throw new ForbiddenException("Not authorised to perform this action");
      }
    } else if (!isAdmin && booking.user_id !== requester.id) {
      throw new ForbiddenException("Not authorised to perform this action");
    }
    if (!["CONFIRMED", "CHECKED_IN"].includes(booking.status)) {
      throw new BadRequestException(
        "Only confirmed or checked-in reservations can be updated",
      );
    }

    const checkIn = fields.checkInDate
      ? parseDate(text(fields.checkInDate), "checkInDate")
      : parseDate(dateOnly(booking.check_in_date), "checkInDate");
    const checkOut = fields.checkOutDate
      ? parseDate(text(fields.checkOutDate), "checkOutDate")
      : parseDate(dateOnly(booking.check_out_date), "checkOutDate");
    const nights = nightsBetween(checkIn, checkOut);
    if (nights <= 0 || nights > 365) {
      throw new BadRequestException("Stay dates must be valid and no longer than 365 nights");
    }

    const roomCount = fields.roomCount ?? booking.room_count;
    const guestsCount = fields.guestsCount ?? booking.guests_count;
    if (
      !Number.isInteger(roomCount) ||
      !Number.isInteger(guestsCount) ||
      roomCount < 1 ||
      roomCount > 20 ||
      guestsCount < 1 ||
      guestsCount > 100
    ) {
      throw new BadRequestException("Room or guest count is outside the supported range");
    }
    const guestFirstName =
      fields.guestFirstName === undefined
        ? booking.guest_first_name
        : text(fields.guestFirstName);
    const guestLastName =
      fields.guestLastName === undefined
        ? booking.guest_last_name
        : text(fields.guestLastName);
    const guestPhone =
      fields.guestPhone === undefined ? booking.guest_phone : text(fields.guestPhone);
    const specialRequests =
      fields.specialRequests === undefined
        ? booking.special_requests ?? ""
        : text(fields.specialRequests);
    if (
      guestFirstName.length > 64 ||
      guestLastName.length > 64 ||
      guestPhone.length > 32 ||
      specialRequests.length > 2000
    ) {
      throw new BadRequestException("One or more reservation fields are too long");
    }

    const inventory = await this.fetchInventory(booking.room_type_id);
    if (
      inventory.capacity > 0 &&
      guestsCount > inventory.capacity * roomCount
    ) {
      throw new BadRequestException("Guest count exceeds this room's capacity");
    }
    const subtotal = booking.room_price_per_night * nights * roomCount;
    const taxesAndFees = roundCurrency(subtotal * 0.12);
    Object.assign(booking, {
      check_in_date: dateOnly(checkIn),
      check_out_date: dateOnly(checkOut),
      total_nights: nights,
      guests_count: guestsCount,
      room_count: roomCount,
      guest_first_name: guestFirstName,
      guest_last_name: guestLastName,
      guest_phone: guestPhone,
      special_requests: specialRequests,
      taxes_and_fees: taxesAndFees,
      total_price: subtotal + taxesAndFees,
    });
    const updateResult = await this.repository.updateBooking(
      booking,
      requester.id,
      isStaff,
      inventory.inventory,
    );
    if (updateResult === "not-found") {
      throw new NotFoundException("Booking not found");
    }
    if (updateResult === "no-rooms") {
      throw new ConflictException("No rooms available for the requested dates and count");
    }

    await this.recordBookingChange(
      "booking.updated",
      "Reservation updated",
      `Your reservation ${booking.booking_code} was updated to ${formatBookingDate(checkIn)} – ${formatBookingDate(checkOut)}.`,
      booking,
    );
    return booking;
  }

  async getAdminBookings(pageValue: number, limitValue: number, hotelId: string): Promise<BookingList> {
    const bookings = await this.repository.getAdminBookings(hotelId);
    const total = bookings.length;
    if (limitValue <= 0) {
      return {
        bookings,
        total,
        page: 1,
        limit: total,
        total_pages: 1,
      };
    }
    const page = pageValue > 0 ? pageValue : 1;
    const totalPages = Math.max(1, Math.ceil(total / limitValue));
    const start = Math.min((page - 1) * limitValue, total);
    return {
      bookings: bookings.slice(start, Math.min(start + limitValue, total)),
      total,
      page,
      limit: limitValue,
      total_pages: totalPages,
    };
  }

  async getUserBookings(userId: string): Promise<Booking[]> {
    return this.repository.getBookingsByUser(userId);
  }

  async createGuestServiceRequest(
    bookingId: string,
    userId: string,
    requestType: string,
    details: string,
  ): Promise<GuestServiceRequest> {
    const request = await this.repository.createGuestServiceRequest(
      bookingId,
      userId,
      requestType,
      details,
    );
    if (!request) {
      throw new NotFoundException("Booking not found, unavailable, or not yours");
    }
    return request;
  }

  async listGuestServiceRequests(
    bookingId: string,
    userId: string,
  ): Promise<GuestServiceRequest[]> {
    return this.repository.listGuestServiceRequests(bookingId, userId);
  }

  async listAllGuestServiceRequests(hotelId: string): Promise<GuestServiceRequest[]> {
    return this.repository.listAllGuestServiceRequests(hotelId);
  }

  async updateGuestServiceRequestStatus(
    id: string,
    status: string,
    hotelId: string,
  ): Promise<GuestServiceRequest> {
    const request = await this.repository.updateGuestServiceRequestStatus(
      id,
      status,
      hotelId,
    );
    if (!request) throw new NotFoundException("Request not found for your property");
    return request;
  }

  async getGuestNotifications(userId: string): Promise<GuestNotification[]> {
    return this.repository.listGuestNotifications(userId);
  }

  async markGuestNotificationRead(id: string, userId: string): Promise<void> {
    await this.repository.markGuestNotificationRead(id, userId);
  }

  async expireStaleBookings(): Promise<void> {
    try {
      const count = await this.repository.expireStaleBookings();
      if (count > 0) this.logger.log(`Expired ${count} stale booking hold(s)`);
    } catch (error) {
      this.logger.error(
        "Expire stale bookings failed",
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private qrSecret(): string {
    return (process.env.QR_PASS_SECRET ?? process.env.JWT_ACCESS_SECRET ?? "").trim();
  }

  async generateQrPass(id: string): Promise<{ token: string; booking: Booking }> {
    const booking = await this.getBookingById(id);
    if (!["CONFIRMED", "CHECKED_IN"].includes(booking.status)) {
      throw new BadRequestException(
        `QR pass is only available for CONFIRMED or CHECKED_IN bookings (current: ${booking.status})`,
      );
    }
    const now = new Date();
    let expiresAt = new Date(`${dateOnly(booking.check_in_date)}T00:00:00.000Z`);
    expiresAt = new Date(expiresAt.getTime() + 48 * 60 * 60 * 1000);
    if (expiresAt.getTime() < now.getTime()) {
      expiresAt = new Date(now.getTime() + 60 * 60 * 1000);
    }
    const token = signQrPass(this.qrSecret(), {
      sub: booking.id,
      code: booking.booking_code,
      hotel_id: booking.hotel_id,
      hotel_name: booking.hotel_name,
      room_type_id: booking.room_type_id,
      room_type_name: booking.room_type_name,
      guest_name: `${booking.guest_first_name} ${booking.guest_last_name}`.trim(),
      guest_email: booking.guest_email,
      check_in_date: dateOnly(booking.check_in_date),
      check_out_date: dateOnly(booking.check_out_date),
      total_nights: booking.total_nights,
      room_count: booking.room_count,
      iat: Math.floor(now.getTime() / 1000),
      exp: Math.floor(expiresAt.getTime() / 1000),
    });
    return { token, booking };
  }

  async checkInByQr(
    token: string,
    hotelScope = "",
  ): Promise<{ booking: Booking; alreadyCheckedIn: boolean }> {
    let claims;
    try {
      claims = verifyQrPass(this.qrSecret(), token);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid QR pass";
      if (message.includes("expired")) {
        throw new BadRequestException(
          "QR pass has expired — please ask the guest to refresh their pass",
        );
      }
      throw new BadRequestException(`Invalid QR pass: ${message}`);
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub)) {
      throw new BadRequestException("Malformed booking ID in QR pass");
    }
    const booking = await this.getBookingById(claims.sub);
    if (hotelScope && booking.hotel_id !== hotelScope) {
      throw new ForbiddenException("Not authorized to check in guests for this property");
    }
    if (booking.status === "CHECKED_IN") {
      return { booking, alreadyCheckedIn: true };
    }
    if (booking.status !== "CONFIRMED") {
      throw new BadRequestException(
        `Cannot check in a booking with status "${booking.status}"`,
      );
    }
    await this.repository.updateStatus(booking.id, "CHECKED_IN");
    booking.status = "CHECKED_IN";
    await this.publisher.publish("booking.checked_in", {
      event_type: "booking.checked_in",
      booking_id: booking.id,
      booking_code: booking.booking_code,
      ...(booking.user_id ? { user_id: booking.user_id } : {}),
      guest_email: booking.guest_email,
      guest_name: `${booking.guest_first_name} ${booking.guest_last_name}`.trim(),
      hotel_name: booking.hotel_name,
      room_type: booking.room_type_name,
      check_in: dateOnly(booking.check_in_date),
      check_out: dateOnly(booking.check_out_date),
      total_price: booking.total_price,
    });
    return { booking, alreadyCheckedIn: false };
  }

}
