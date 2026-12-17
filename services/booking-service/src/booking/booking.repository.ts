import { Inject, Injectable } from "@nestjs/common";
import { PoolClient, QueryResultRow } from "pg";
import { randomUUID } from "node:crypto";
import { DatabaseService } from "../database/database.service";
import {
  Booking,
  GuestNotification,
  GuestServiceRequest,
} from "./booking.types";

const BOOKING_COLUMNS = `
  id, booking_code, user_id,
  hotel_id, hotel_name, room_type_id, room_type_name,
  check_in_date::text AS check_in_date, check_out_date::text AS check_out_date, total_nights,
  guests_count, room_count,
  room_price_per_night, taxes_and_fees, total_price,
  cancellation_policy, payment_policy, cancellation_deadline,
  status,
  guest_first_name, guest_last_name, guest_email, guest_phone,
  special_requests, expires_at, created_at, updated_at`;

function dateAsIso(value: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  return `${value.slice(0, 10)}T00:00:00Z`;
}

function mapBooking(row: QueryResultRow): Booking {
  const { user_id, ...booking } = row;
  return {
    ...booking,
    ...(user_id ? { user_id } : {}),
    check_in_date: dateAsIso(row.check_in_date),
    check_out_date: dateAsIso(row.check_out_date),
    total_nights: Number(row.total_nights),
    guests_count: Number(row.guests_count),
    room_count: Number(row.room_count),
    room_price_per_night: Number(row.room_price_per_night),
    taxes_and_fees: Number(row.taxes_and_fees),
    total_price: Number(row.total_price),
  } as Booking;
}

function mapServiceRequest(row: QueryResultRow): GuestServiceRequest {
  return {
    id: row.id,
    bookingId: row.bookingId ?? row.booking_id,
    ...(row.user_id ? { userId: row.user_id } : {}),
    requestType: row.requestType ?? row.request_type,
    details: row.details,
    status: row.status,
    createdAt: row.createdAt ?? row.created_at,
    updatedAt: row.updatedAt ?? row.updated_at,
    ...(row.hotel_id ? { hotelId: row.hotel_id } : {}),
    ...(row.hotel_name ? { hotelName: row.hotel_name } : {}),
    ...(row.booking_code ? { bookingCode: row.booking_code } : {}),
    ...(row.guest_name ? { guestName: row.guest_name } : {}),
    ...(row.guest_email ? { guestEmail: row.guest_email } : {}),
    ...(row.check_in_date ? { checkIn: dateAsIso(row.check_in_date) } : {}),
    ...(row.check_out_date ? { checkOut: dateAsIso(row.check_out_date) } : {}),
  };
}

@Injectable()
export class BookingRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async lockRoomType(client: PoolClient, roomTypeId: string): Promise<void> {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      roomTypeId,
    ]);
  }

  async lockBookingCodePrefix(client: PoolClient, prefix: string): Promise<void> {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `booking-code:${prefix}`,
    ]);
  }

  async expireStaleBookingsForRoomType(
    client: PoolClient,
    roomTypeId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE bookings SET status = 'EXPIRED', updated_at = NOW()
       WHERE room_type_id = $1 AND status = 'PENDING_PAYMENT' AND expires_at <= NOW()`,
      [roomTypeId],
    );
  }

  async createBooking(client: PoolClient, booking: Booking): Promise<void> {
    await client.query(
      `INSERT INTO bookings (
        id, booking_code, user_id,
        hotel_id, hotel_name, room_type_id, room_type_name,
        check_in_date, check_out_date, total_nights,
        guests_count, room_count,
        room_price_per_night, taxes_and_fees, total_price,
        cancellation_policy, payment_policy, cancellation_deadline,
        status, guest_first_name, guest_last_name, guest_email, guest_phone,
        special_requests, expires_at, created_at, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
        $16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27
      )`,
      [
        booking.id,
        booking.booking_code,
        booking.user_id ?? null,
        booking.hotel_id,
        booking.hotel_name,
        booking.room_type_id,
        booking.room_type_name,
        booking.check_in_date,
        booking.check_out_date,
        booking.total_nights,
        booking.guests_count,
        booking.room_count,
        booking.room_price_per_night,
        booking.taxes_and_fees,
        booking.total_price,
        booking.cancellation_policy,
        booking.payment_policy,
        booking.cancellation_deadline,
        booking.status,
        booking.guest_first_name,
        booking.guest_last_name,
        booking.guest_email,
        booking.guest_phone,
        booking.special_requests ?? "",
        booking.expires_at,
        booking.created_at,
        booking.updated_at,
      ],
    );
  }

  async countBookingCodePrefix(client: PoolClient, prefix: string): Promise<number> {
    const result = await client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM bookings WHERE booking_code LIKE $1",
      [`${prefix}%`],
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async bookingCodeExists(client: PoolClient, code: string): Promise<boolean> {
    const result = await client.query<{ exists: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM bookings WHERE booking_code = $1) AS exists",
      [code],
    );
    return result.rows[0]?.exists ?? false;
  }

  async getOverlappingCount(
    roomTypeId: string,
    checkIn: string,
    checkOut: string,
    excludeId?: string,
    executor: Pick<PoolClient, "query"> = this.database.pool,
  ): Promise<number> {
    const result = await executor.query<{ count: number }>(
      `SELECT COALESCE(MAX(booked), 0)::int AS count
       FROM (
         SELECT day::date,
                COALESCE(SUM(b.room_count), 0)::int AS booked
         FROM generate_series($2::date, $3::date - 1, interval '1 day') AS dates(day)
         LEFT JOIN bookings b
           ON b.room_type_id = $1
          AND ($4::uuid IS NULL OR b.id <> $4::uuid)
          AND b.check_in_date <= day::date
          AND b.check_out_date > day::date
          AND (b.status IN ('CONFIRMED','CHECKED_IN') OR
               (b.status = 'PENDING_PAYMENT' AND b.expires_at > NOW()))
         GROUP BY day::date
       ) nightly_inventory`,
      [roomTypeId, checkIn, checkOut, excludeId ?? null],
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async getAvailabilityDays(
    roomTypeId: string,
    start: string,
    end: string,
  ): Promise<Array<{ date: string; booked_inventory: number }>> {
    const result = await this.database.query(
      `SELECT day::date::text AS date,
              COALESCE(SUM(b.room_count), 0)::int AS booked_inventory
       FROM generate_series($2::date, $3::date, interval '1 day') AS dates(day)
       LEFT JOIN bookings b
         ON b.room_type_id = $1
        AND b.check_in_date <= day::date
        AND b.check_out_date > day::date
        AND (b.status IN ('CONFIRMED','CHECKED_IN') OR
             (b.status = 'PENDING_PAYMENT' AND b.expires_at > NOW()))
       GROUP BY day::date
       ORDER BY day::date`,
      [roomTypeId, start, end],
    );
    return result.rows.map((row) => ({
      date: String(row.date),
      booked_inventory: Number(row.booked_inventory),
    }));
  }

  async getRoomOccupancyDays(
    roomTypeIds: string[],
    start: string,
    end: string,
    hotelId: string,
  ): Promise<Array<{ room_type_id: string; date: string; booked_inventory: number }>> {
    const result = await this.database.query(
      `SELECT requested.room_type_id,
              dates.day::date::text AS date,
              COALESCE(SUM(b.room_count), 0)::int AS booked_inventory
       FROM unnest($1::varchar[]) AS requested(room_type_id)
       CROSS JOIN generate_series($2::date, $3::date, interval '1 day') AS dates(day)
       LEFT JOIN bookings b
         ON b.room_type_id = requested.room_type_id
        AND ($4::varchar = '' OR b.hotel_id = $4)
        AND b.check_in_date <= dates.day::date
        AND b.check_out_date > dates.day::date
        AND (b.status IN ('CONFIRMED','CHECKED_IN') OR
             (b.status = 'PENDING_PAYMENT' AND b.expires_at > NOW()))
       GROUP BY requested.room_type_id, dates.day::date
       ORDER BY dates.day::date, requested.room_type_id`,
      [roomTypeIds, start, end, hotelId],
    );
    return result.rows.map((row) => ({
      room_type_id: String(row.room_type_id),
      date: String(row.date),
      booked_inventory: Number(row.booked_inventory),
    }));
  }

  async getBookingById(id: string): Promise<Booking | null> {
    const result = await this.database.query(
      `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = $1`,
      [id],
    );
    return result.rows[0] ? mapBooking(result.rows[0]) : null;
  }

  async getBookingByCode(code: string): Promise<Booking | null> {
    const result = await this.database.query(
      `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE booking_code = $1`,
      [code],
    );
    return result.rows[0] ? mapBooking(result.rows[0]) : null;
  }

  async claimUnlinkedBookingByEmail(
    code: string,
    userId: string,
    email: string,
  ): Promise<Booking | null> {
    const result = await this.database.query(
      `UPDATE bookings
       SET user_id = $2, updated_at = NOW()
       WHERE booking_code = $1
         AND user_id IS NULL
         AND lower(trim(guest_email)) = lower(trim($3))
       RETURNING ${BOOKING_COLUMNS}`,
      [code, userId, email],
    );
    return result.rows[0] ? mapBooking(result.rows[0]) : null;
  }

  async getBookingsByUser(userId: string): Promise<Booking[]> {
    const result = await this.database.query(
      `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId],
    );
    return result.rows.map(mapBooking);
  }

  async getAdminBookings(hotelId: string): Promise<Booking[]> {
    const result = await this.database.query(
      `SELECT ${BOOKING_COLUMNS} FROM bookings
       WHERE ($1 = '' OR hotel_id = $1) ORDER BY created_at DESC`,
      [hotelId],
    );
    return result.rows.map(mapBooking);
  }

  async confirmPendingBooking(id: string): Promise<boolean> {
    const result = await this.database.query(
      `UPDATE bookings SET status = 'CONFIRMED', updated_at = NOW()
       WHERE id = $1 AND status = 'PENDING_PAYMENT' AND expires_at > NOW()`,
      [id],
    );
    return result.rowCount === 1;
  }

  async extendPendingBookingHold(id: string, minutes: number): Promise<Booking | null> {
    const result = await this.database.query(
      `UPDATE bookings
       SET expires_at = GREATEST(expires_at, NOW() + ($2 * INTERVAL '1 minute')),
           updated_at = NOW()
       WHERE id = $1 AND status = 'PENDING_PAYMENT' AND expires_at > NOW()
       RETURNING ${BOOKING_COLUMNS}`,
      [id, minutes],
    );
    return result.rows[0] ? mapBooking(result.rows[0]) : null;
  }

  async cancelBooking(
    id: string,
    userId: string | null,
    hotelId: string,
  ): Promise<Booking | null> {
    const result = await this.database.query(
      `UPDATE bookings SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = $1 AND status IN ('PENDING_PAYMENT','CONFIRMED')
         AND ($2::uuid IS NULL OR user_id = $2)
         AND ($3 = '' OR hotel_id = $3)
       RETURNING ${BOOKING_COLUMNS}`,
      [id, userId, hotelId],
    );
    return result.rows[0] ? mapBooking(result.rows[0]) : null;
  }

  async updateBooking(
    booking: Booking,
    userId: string,
    isStaff: boolean,
    inventory: number,
  ): Promise<"updated" | "no-rooms" | "not-found"> {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      await this.lockRoomType(client, booking.room_type_id);
      const overlapResult = await client.query<{ count: number }>(
        `SELECT COALESCE(MAX(booked), 0)::int AS count
         FROM (
           SELECT day::date,
                  COALESCE(SUM(b.room_count), 0)::int AS booked
           FROM generate_series($2::date, $3::date - 1, interval '1 day') AS dates(day)
           LEFT JOIN bookings b
             ON b.room_type_id = $1 AND b.id <> $4
            AND b.check_in_date <= day::date AND b.check_out_date > day::date
            AND (b.status IN ('CONFIRMED','CHECKED_IN') OR
                 (b.status = 'PENDING_PAYMENT' AND b.expires_at > NOW()))
           GROUP BY day::date
         ) nightly_inventory`,
        [booking.room_type_id, booking.check_in_date, booking.check_out_date, booking.id],
      );
      if (inventory - Number(overlapResult.rows[0]?.count ?? 0) < booking.room_count) {
        await client.query("ROLLBACK");
        return "no-rooms";
      }

      const ownerClause = isStaff ? "" : "AND user_id = $14";
      const values = [
        booking.check_in_date,
        booking.check_out_date,
        booking.total_nights,
        booking.guests_count,
        booking.room_count,
        booking.guest_first_name,
        booking.guest_last_name,
        booking.guest_phone,
        booking.special_requests ?? "",
        booking.room_price_per_night,
        booking.taxes_and_fees,
        booking.total_price,
        booking.id,
      ];
      if (!isStaff) {
        values.push(userId);
      }
      const result = await client.query(
        `UPDATE bookings SET
           check_in_date=$1, check_out_date=$2, total_nights=$3, guests_count=$4,
           room_count=$5, guest_first_name=$6, guest_last_name=$7, guest_phone=$8,
           special_requests=$9, room_price_per_night=$10, taxes_and_fees=$11,
           total_price=$12, updated_at=NOW()
         WHERE id=$13 ${ownerClause}
           AND status IN ('CONFIRMED','CHECKED_IN')`,
        values,
      );
      if (result.rowCount !== 1) {
        await client.query("ROLLBACK");
        return "not-found";
      }
      await client.query("COMMIT");
      return "updated";
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async updateStatus(id: string, status: string): Promise<void> {
    await this.database.query(
      "UPDATE bookings SET status = $1, updated_at = NOW() WHERE id = $2",
      [status, id],
    );
  }

  async expireStaleBookings(): Promise<number> {
    const result = await this.database.query(
      `UPDATE bookings SET status = 'EXPIRED', updated_at = NOW()
       WHERE status = 'PENDING_PAYMENT' AND expires_at < NOW()`,
    );
    return result.rowCount ?? 0;
  }

  async createGuestServiceRequest(
    bookingId: string,
    userId: string,
    requestType: string,
    details: string,
  ): Promise<GuestServiceRequest | null> {
    const result = await this.database.query(
      `INSERT INTO guest_service_requests
         (id, booking_id, user_id, request_type, details, status)
       SELECT $5, b.id, $2, $3, $4, 'OPEN'
       FROM bookings b
       WHERE b.id = $1 AND b.user_id = $2 AND b.status IN ('CONFIRMED','CHECKED_IN')
       RETURNING id, booking_id, user_id, request_type, details, status, created_at, updated_at`,
      [bookingId, userId, requestType, details, randomUUID()],
    );
    return result.rows[0] ? mapServiceRequest(result.rows[0]) : null;
  }

  async listGuestServiceRequests(
    bookingId: string,
    userId: string,
  ): Promise<GuestServiceRequest[]> {
    const result = await this.database.query(
      `SELECT id, booking_id, user_id, request_type, details, status, created_at, updated_at
       FROM guest_service_requests WHERE booking_id = $1 AND user_id = $2
       ORDER BY created_at DESC`,
      [bookingId, userId],
    );
    return result.rows.map(mapServiceRequest);
  }

  async listAllGuestServiceRequests(hotelId: string): Promise<GuestServiceRequest[]> {
    const result = await this.database.query(
      `SELECT sr.id, sr.booking_id, sr.user_id, sr.request_type, sr.details, sr.status,
              sr.created_at, sr.updated_at, b.hotel_id, b.hotel_name, b.booking_code,
              concat_ws(' ', b.guest_first_name, b.guest_last_name) AS guest_name,
              b.guest_email, b.check_in_date::text AS check_in_date,
              b.check_out_date::text AS check_out_date
       FROM guest_service_requests sr JOIN bookings b ON b.id = sr.booking_id
       WHERE ($1 = '' OR b.hotel_id = $1) ORDER BY sr.created_at DESC`,
      [hotelId],
    );
    return result.rows.map(mapServiceRequest);
  }

  async updateGuestServiceRequestStatus(
    id: string,
    status: string,
    hotelId: string,
  ): Promise<GuestServiceRequest | null> {
    const result = await this.database.query(
      `UPDATE guest_service_requests sr SET status = $2, updated_at = NOW()
       FROM bookings b
       WHERE sr.id = $1 AND b.id = sr.booking_id AND ($3 = '' OR b.hotel_id = $3)
       RETURNING sr.id, sr.booking_id, sr.user_id, sr.request_type, sr.details,
                 sr.status, sr.created_at, sr.updated_at`,
      [id, status, hotelId],
    );
    return result.rows[0] ? mapServiceRequest(result.rows[0]) : null;
  }

  async createGuestNotification(
    userId: string,
    bookingId: string,
    eventType: string,
    title: string,
    message: string,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO guest_notifications
         (id, user_id, booking_id, event_type, title, message)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), userId, bookingId, eventType, title, message],
    );
  }

  async listGuestNotifications(userId: string): Promise<GuestNotification[]> {
    const result = await this.database.query(
      `SELECT id, booking_id, event_type, title, message, created_at, read_at
       FROM guest_notifications WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 100`,
      [userId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      ...(row.booking_id ? { bookingId: row.booking_id } : {}),
      eventType: row.event_type,
      title: row.title,
      message: row.message,
      createdAt: row.created_at,
      ...(row.read_at ? { readAt: row.read_at } : {}),
    }));
  }

  async markGuestNotificationRead(id: string, userId: string): Promise<void> {
    await this.database.query(
      `UPDATE guest_notifications SET read_at = COALESCE(read_at, NOW())
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
  }
}
