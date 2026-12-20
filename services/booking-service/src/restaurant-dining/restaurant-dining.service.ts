import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import axios from "axios";
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { QueryResultRow } from "pg";
import { AuthenticatedUser } from "../auth/auth.service";
import { DatabaseService } from "../database/database.service";
import { BookingService } from "../booking/booking.service";
import { RabbitMqPublisherService } from "../infrastructure/rabbitmq-publisher.service";
import { newRestaurantQrNonce, signRestaurantQr, verifyRestaurantQr } from "./restaurant-qr";

const ACTIVE_RESERVATION_STATES = ["CONFIRMED", "CHECKED_IN"];
const FLOOR_SETTINGS = ["INDOOR", "ROOFTOP", "TERRACE", "GARDEN", "OUTDOOR", "BASEMENT"];
const FLOOR_FEATURE_TYPES = ["ENTRANCE", "FRONT_DESK", "RESTROOM", "KITCHEN", "WINDOW", "WAYPOINT", "EXIT", "STAIRS", "ELEVATOR", "BAR"];
const DEFAULT_FLOOR_FEATURES = [
  { id: "main-entrance", type: "ENTRANCE", label: "Entrance", x: 50, y: 91 },
  { id: "front-desk", type: "FRONT_DESK", label: "Front desk", x: 14, y: 18 },
  { id: "restrooms", type: "RESTROOM", label: "Restrooms", x: 87, y: 18 },
  { id: "kitchen", type: "KITCHEN", label: "Kitchen", x: 88, y: 83 },
  { id: "windows", type: "WINDOW", label: "Window view", x: 18, y: 55 },
];
const ORDER_TRANSITIONS: Record<string, string[]> = {
  NEW: ["ACCEPTED"],
  ACCEPTED: ["PREPARING"],
  PREPARING: ["READY"],
  READY: ["SERVED"],
  SERVED: ["COMPLETED"],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, label: string, maxLength: number): string {
  const result = typeof value === "string" ? value.trim() : "";
  if (!result || result.length > maxLength) {
    throw new BadRequestException(`${label} is required and must be under ${maxLength} characters`);
  }
  return result;
}

function requiredUuid(value: unknown, label: string): string {
  const result = requiredText(value, label, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result)) {
    throw new BadRequestException(`Invalid ${label}`);
  }
  return result;
}

function parseInstant(value: unknown, label: string): Date {
  if (typeof value !== "string" || !/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new BadRequestException(`${label} must be an ISO timestamp with a timezone`);
  }
  const result = new Date(value);
  if (!Number.isFinite(result.getTime())) throw new BadRequestException(`Invalid ${label}`);
  return result;
}

function boundedInteger(value: unknown, label: string, min: number, max: number): number {
  const result = Number(value);
  if (!Number.isInteger(result) || result < min || result > max) {
    throw new BadRequestException(`${label} must be between ${min} and ${max}`);
  }
  return result;
}

function isSystemAdmin(role: string): boolean {
  return ["ADMIN", "SUPER_ADMIN"].includes(role.trim().toUpperCase());
}

function internalSecretMatches(provided: string | undefined): boolean {
  const expected = (process.env.INTERNAL_SERVICE_SECRET ?? "").trim();
  if (!expected || !provided || Buffer.byteLength(expected) !== Buffer.byteLength(provided)) return false;
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

@Injectable()
export class RestaurantDiningService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(BookingService) private readonly bookings: BookingService,
    @Inject(RabbitMqPublisherService) private readonly publisher: RabbitMqPublisherService,
  ) {}

  private get qrSecret(): string {
    return process.env.QR_PASS_SECRET ?? process.env.JWT_ACCESS_SECRET ?? "";
  }

  private async getTable(tableId: string, restaurantId?: string) {
    const result = await this.database.query(
      `SELECT * FROM restaurant_dining_tables
       WHERE id = $1 AND active = TRUE AND ($2::text IS NULL OR restaurant_id = $2)`,
      [tableId, restaurantId ?? null],
    );
    if (!result.rows[0]) throw new NotFoundException("Restaurant table not found");
    return result.rows[0];
  }

  private assertStaffHotel(user: AuthenticatedUser, hotelId: string): void {
    if (isSystemAdmin(user.role)) return;
    if (!user.hotelId || user.hotelId !== hotelId) {
      throw new ForbiddenException("This restaurant belongs to another hotel");
    }
  }

  private assertRestaurantView(user: AuthenticatedUser): void {
    const role = user.role.trim().toUpperCase();
    if (isSystemAdmin(role) || role === "HOTEL_HEAD") return;
    const permissions = user.permissions;
    if (isRecord(permissions) && Object.keys(permissions).length > 0) {
      const restaurantPermissions = permissions.restaurants;
      const frontDeskPermissions = permissions.restaurantFrontDesk;
      const orderPermissions = permissions.restaurantOrders;
      if (
        (isRecord(restaurantPermissions) && restaurantPermissions.view === true) ||
        (isRecord(frontDeskPermissions) && frontDeskPermissions.view === true) ||
        (isRecord(orderPermissions) && orderPermissions.view === true)
      ) return;
      throw new ForbiddenException("Missing restaurants.view permission");
    }
    if (["HOTEL_MANAGER", "FRONT_DESK", "RESTAURANT_MANAGER", "RESTAURANT_STAFF", "AUDITOR"].includes(role)) return;
    throw new ForbiddenException("Missing restaurants.view permission");
  }

  private async fetchRestaurant(
    restaurantId: string,
    hotelId: string,
    authorization: string,
  ): Promise<Record<string, any>> {
    const operationsUrl = (process.env.OPERATIONS_SERVICE_URL ?? "http://localhost:8020").replace(/\/+$/, "");
    let restaurant: Record<string, any>;
    try {
      const response = await axios.get(
        `${operationsUrl}/api/v1/restaurants/${encodeURIComponent(restaurantId)}`,
        { headers: { Authorization: authorization }, timeout: 5000 },
      );
      restaurant = response.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        throw new NotFoundException("Restaurant not found or not accessible");
      }
      throw new ServiceUnavailableException("Could not verify restaurant details");
    }
    if (restaurant.isActive !== true || String(restaurant.hotelId) !== hotelId) {
      throw new ForbiddenException("The restaurant must be active and assigned to the selected hotel");
    }
    return restaurant;
  }

  async listAvailableTables(
    restaurantId: string,
    startsAtValue: unknown,
    durationValue: unknown,
    partySizeValue: unknown,
    excludeReservationId?: string,
  ) {
    const startsAt = parseInstant(startsAtValue, "start time");
    const durationMinutes = boundedInteger(durationValue, "Duration", 60, 180);
    const partySize = boundedInteger(partySizeValue, "Party size", 1, 24);
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
    const now = Date.now();
    if (startsAt.getTime() < now + 15 * 60_000 || startsAt.getTime() > now + 90 * 86_400_000) {
      throw new BadRequestException("Choose a time at least 15 minutes from now and within 90 days");
    }

    const result = await this.database.query(
      `SELECT t.id, t.restaurant_id, t.hotel_id, t.table_number, t.capacity, t.shape,
              t.layout_x, t.layout_y,
              CASE WHEN EXISTS (
                SELECT 1 FROM restaurant_dining_reservations r
                WHERE r.table_id = t.id
                  AND r.status = ANY($4::text[])
                  AND r.starts_at < $3::timestamptz
                  AND r.ends_at > $2::timestamptz
                  AND ($6::uuid IS NULL OR r.id <> $6::uuid)
              ) THEN FALSE ELSE TRUE END AS available
       FROM restaurant_dining_tables t
       WHERE t.restaurant_id = $1 AND t.active = TRUE AND t.capacity >= $5
       ORDER BY t.table_number`,
      [restaurantId, startsAt.toISOString(), endsAt.toISOString(), ACTIVE_RESERVATION_STATES, partySize, excludeReservationId ?? null],
    );
    return result.rows;
  }

  async getDiningFloorPlan(restaurantId: string) {
    const result = await this.database.query(
      `SELECT restaurant_id, hotel_id, floor_label, setting, view_label,
              width_m, length_m, walkway_start_x, walkway_start_y, walkway_end_x, walkway_end_y,
              features, updated_at
       FROM restaurant_dining_floor_plans WHERE restaurant_id = $1`,
      [restaurantId],
    );
    return result.rows[0] ?? {
      restaurant_id: restaurantId,
      hotel_id: "",
      floor_label: "Ground floor",
      setting: "INDOOR",
      view_label: "Dining room view",
      width_m: 12,
      length_m: 8,
      walkway_start_x: 50,
      walkway_start_y: 91,
      walkway_end_x: 50,
      walkway_end_y: 50,
      features: DEFAULT_FLOOR_FEATURES,
      updated_at: null,
    };
  }

  async getAdminDiningFloorPlan(restaurantId: string, user: AuthenticatedUser) {
    const hotelId = this.adminHotelId(user);
    const result = await this.database.query(
      `SELECT restaurant_id, hotel_id, floor_label, setting, view_label,
              width_m, length_m, walkway_start_x, walkway_start_y, walkway_end_x, walkway_end_y,
              features, updated_at
       FROM restaurant_dining_floor_plans
       WHERE restaurant_id = $1 AND ($2::text IS NULL OR hotel_id = $2)`,
      [restaurantId, hotelId],
    );
    return result.rows[0] ?? {
      restaurant_id: restaurantId,
      hotel_id: hotelId ?? "",
      floor_label: "Ground floor",
      setting: "INDOOR",
      view_label: "Dining room view",
      width_m: 12,
      length_m: 8,
      walkway_start_x: 50,
      walkway_start_y: 91,
      walkway_end_x: 50,
      walkway_end_y: 50,
      features: DEFAULT_FLOOR_FEATURES,
      updated_at: null,
    };
  }

  async saveDiningFloorPlan(input: unknown, user: AuthenticatedUser, authorization: string) {
    if (!isRecord(input)) throw new BadRequestException("Invalid restaurant floor plan");
    const restaurantId = requiredText(input.restaurantId, "Restaurant ID", 64);
    const hotelId = isSystemAdmin(user.role)
      ? requiredText(input.hotelId, "Hotel ID", 64)
      : requiredText(user.hotelId, "Assigned hotel", 64);
    await this.fetchRestaurant(restaurantId, hotelId, authorization);

    const floorLabel = requiredText(input.floorLabel, "Floor", 40);
    const setting = typeof input.setting === "string" ? input.setting.toUpperCase() : "";
    if (!FLOOR_SETTINGS.includes(setting)) throw new BadRequestException("Choose a valid restaurant setting");
    const viewLabel = requiredText(input.viewLabel, "View description", 64);
    const width = Number(input.widthM);
    const length = Number(input.lengthM);
    if (!Number.isFinite(width) || width < 4 || width > 60 || !Number.isFinite(length) || length < 4 || length > 60) {
      throw new BadRequestException("Floor width and length must be between 4 and 60 metres");
    }
    if (!isRecord(input.walkwayStart) || !isRecord(input.walkwayEnd)) {
      throw new BadRequestException("Both walkway endpoints are required");
    }
    const walkwayStartX = Number(input.walkwayStart.x);
    const walkwayStartY = Number(input.walkwayStart.y);
    const walkwayEndX = Number(input.walkwayEnd.x);
    const walkwayEndY = Number(input.walkwayEnd.y);
    if ([walkwayStartX, walkwayStartY, walkwayEndX, walkwayEndY].some((coordinate) =>
      !Number.isFinite(coordinate) || coordinate < 0 || coordinate > 100,
    )) {
      throw new BadRequestException("Walkway endpoints must be within the 0–100 floor plan");
    }
    if (!Array.isArray(input.features) || input.features.length > 30) {
      throw new BadRequestException("A floor plan can contain up to 30 labeled features");
    }

    const featureIds = new Set<string>();
    const features = input.features.map((feature) => {
      if (!isRecord(feature)) throw new BadRequestException("Invalid floor-plan feature");
      const id = requiredText(feature.id, "Feature ID", 80);
      if (featureIds.has(id)) throw new BadRequestException("Floor-plan feature IDs must be unique");
      featureIds.add(id);
      const type = typeof feature.type === "string" ? feature.type.toUpperCase() : "";
      if (!FLOOR_FEATURE_TYPES.includes(type)) throw new BadRequestException("Choose a valid floor-plan feature type");
      const label = requiredText(feature.label, "Feature label", 32);
      const x = Number(feature.x);
      const y = Number(feature.y);
      if (!Number.isFinite(x) || x < 4 || x > 96 || !Number.isFinite(y) || y < 6 || y > 94) {
        throw new BadRequestException("Floor-plan features must stay inside the restaurant canvas");
      }
      return { id, type, label, x, y };
    });

    const result = await this.database.query(
      `INSERT INTO restaurant_dining_floor_plans
         (restaurant_id, hotel_id, floor_label, setting, view_label, width_m, length_m,
          walkway_start_x, walkway_start_y, walkway_end_x, walkway_end_y, features)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
       ON CONFLICT (restaurant_id) DO UPDATE SET
         hotel_id = EXCLUDED.hotel_id,
         floor_label = EXCLUDED.floor_label,
         setting = EXCLUDED.setting,
         view_label = EXCLUDED.view_label,
         width_m = EXCLUDED.width_m,
         length_m = EXCLUDED.length_m,
         walkway_start_x = EXCLUDED.walkway_start_x,
         walkway_start_y = EXCLUDED.walkway_start_y,
         walkway_end_x = EXCLUDED.walkway_end_x,
         walkway_end_y = EXCLUDED.walkway_end_y,
         features = EXCLUDED.features,
         updated_at = NOW()
       RETURNING restaurant_id, hotel_id, floor_label, setting, view_label,
                 width_m, length_m, walkway_start_x, walkway_start_y, walkway_end_x, walkway_end_y,
                 features, updated_at`,
      [
        restaurantId, hotelId, floorLabel, setting, viewLabel, width, length,
        walkwayStartX, walkwayStartY, walkwayEndX, walkwayEndY, JSON.stringify(features),
      ],
    );
    return result.rows[0];
  }

  async listAdminTables(restaurantId: string | undefined, user: AuthenticatedUser) {
    const hotelId = this.adminHotelId(user);
    const result = await this.database.query(
      `SELECT * FROM restaurant_dining_tables
       WHERE ($1::text IS NULL OR restaurant_id = $1)
         AND ($2::text IS NULL OR hotel_id = $2)
       ORDER BY restaurant_id, table_number`,
      [restaurantId ?? null, hotelId],
    );
    return result.rows;
  }

  private adminHotelId(user: AuthenticatedUser): string | null {
    if (isSystemAdmin(user.role)) return null;
    if (!user.hotelId) throw new ForbiddenException("Your staff account is not assigned to a hotel");
    return user.hotelId;
  }

  async saveTable(
    input: unknown,
    user: AuthenticatedUser,
    authorization: string,
    tableId?: string,
  ) {
    if (!isRecord(input)) throw new BadRequestException("Invalid table payload");
    const restaurantId = requiredText(input.restaurantId, "Restaurant ID", 64);
    const hotelId = isSystemAdmin(user.role)
      ? requiredText(input.hotelId, "Hotel ID", 64)
      : requiredText(user.hotelId, "Assigned hotel", 64);
    await this.fetchRestaurant(restaurantId, hotelId, authorization);
    const tableNumber = requiredText(input.tableNumber, "Table number", 32);
    const capacity = boundedInteger(input.capacity, "Capacity", 1, 24);
    const shape = input.shape === "ROUND" ? "ROUND" : input.shape === "SQUARE" ? "SQUARE" : "";
    if (!shape) throw new BadRequestException("Table shape must be ROUND or SQUARE");
    const layoutX = Number(input.layoutX);
    const layoutY = Number(input.layoutY);
    if (!Number.isFinite(layoutX) || layoutX < 0 || layoutX > 100 || !Number.isFinite(layoutY) || layoutY < 0 || layoutY > 100) {
      throw new BadRequestException("Table position must be within the 0–100 layout");
    }
    if (tableId) {
      const current = await this.getTable(tableId);
      this.assertStaffHotel(user, current.hotel_id);
      if (current.restaurant_id !== restaurantId || current.hotel_id !== hotelId) {
        throw new BadRequestException("A table cannot be moved to another restaurant or hotel");
      }
      const result = await this.database.query(
        `UPDATE restaurant_dining_tables
         SET table_number = $2, capacity = $3, shape = $4, layout_x = $5, layout_y = $6,
             active = COALESCE($7::boolean, active), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [tableId, tableNumber, capacity, shape, layoutX, layoutY, typeof input.active === "boolean" ? input.active : null],
      );
      return result.rows[0];
    }
    const result = await this.database.query(
      `INSERT INTO restaurant_dining_tables
         (id, hotel_id, restaurant_id, table_number, capacity, shape, layout_x, layout_y)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [randomUUID(), hotelId, restaurantId, tableNumber, capacity, shape, layoutX, layoutY],
    );
    return result.rows[0];
  }

  private async createReservation(
    input: unknown,
    user: AuthenticatedUser | undefined,
    staffCreated: boolean,
    authorization: string,
  ) {
    if (!isRecord(input)) throw new BadRequestException("Invalid reservation payload");
    const tableId = requiredUuid(input.tableId, "Table ID");
    let table = await this.getTable(tableId);
    const tableRestaurantId = table.restaurant_id;
    const tableHotelId = table.hotel_id;
    if (staffCreated) {
      if (user) this.assertStaffHotel(user, table.hotel_id);
      if (requiredText(input.restaurantId, "Restaurant ID", 64) !== table.restaurant_id) {
        throw new NotFoundException("Restaurant table not found");
      }
    }
    const restaurant = await this.fetchRestaurant(table.restaurant_id, table.hotel_id, authorization);
    const partySize = boundedInteger(input.partySize, "Party size", 1, Number(table.capacity));
    const startsAt = parseInstant(input.startsAt, "Start time");
    const durationMinutes = boundedInteger(input.durationMinutes ?? 90, "Duration", 60, 180);
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
    const now = Date.now();
    const earliestStart = staffCreated ? now - 5 * 60_000 : now + 15 * 60_000;
    const latestStart = staffCreated ? now + 30 * 60_000 : now + 90 * 86_400_000;
    if (startsAt.getTime() < earliestStart || startsAt.getTime() > latestStart) {
      throw new BadRequestException(
        staffCreated
          ? "Choose a walk-in time within the last 5 minutes or within the next 30 minutes"
          : "Choose a time at least 15 minutes from now and within 90 days",
      );
    }
    const guestName = requiredText(input.guestName, "Guest name", 120);
    const guestEmail = (typeof input.guestEmail === "string" ? input.guestEmail.trim() : user?.email || "").slice(0, 160);
    const guestPhone = requiredText(input.guestPhone, "Guest phone", 32);
    if (!/^[+()\d\s.-]{7,32}$/.test(guestPhone)) throw new BadRequestException("Enter a valid contact phone");

    let roomBookingId: string | null = null;
    let guestType = "EXTERNAL";
    if (input.roomBookingId) {
      if (!user) throw new ForbiddenException("Sign in to link a hotel room reservation");
      const stay = await this.bookings.getBookingById(requiredUuid(input.roomBookingId, "Room booking ID"));
      if (
        stay.user_id !== user.id ||
        stay.hotel_id !== table.hotel_id ||
        !["CONFIRMED", "CHECKED_IN"].includes(stay.status) ||
        startsAt < new Date(stay.check_in_date) ||
        startsAt >= new Date(stay.check_out_date)
      ) {
        throw new ForbiddenException("The selected room reservation is not an active stay at this hotel");
      }
      roomBookingId = stay.id;
      guestType = "INTERNAL";
    }
    if (!staffCreated && !user) throw new ForbiddenException("Sign in to reserve a restaurant table");

    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [tableId]);
      const lockedTable = await client.query(
        "SELECT * FROM restaurant_dining_tables WHERE id = $1 AND active = TRUE FOR UPDATE",
        [tableId],
      );
      if (!lockedTable.rows[0]) throw new NotFoundException("Restaurant table is no longer active");
      table = lockedTable.rows[0];
      if (table.restaurant_id !== tableRestaurantId || table.hotel_id !== tableHotelId) {
        throw new ConflictException("Restaurant table details changed. Refresh and try again.");
      }
      if (partySize > Number(table.capacity)) {
        throw new ConflictException("This table no longer has enough seats for your party");
      }
      const conflict = await client.query(
        `SELECT id FROM restaurant_dining_reservations
         WHERE table_id = $1 AND status = ANY($4::text[])
           AND starts_at < $3::timestamptz AND ends_at > $2::timestamptz
         LIMIT 1`,
        [tableId, startsAt.toISOString(), endsAt.toISOString(), ACTIVE_RESERVATION_STATES],
      );
      if (conflict.rows.length) throw new ConflictException("That table was just reserved for the selected time");

      const id = randomUUID();
      const nonce = newRestaurantQrNonce();
      const code = `RD-${startsAt.toISOString().slice(2, 10).replaceAll("-", "")}-${id.slice(0, 6).toUpperCase()}`;
      await client.query(
        `INSERT INTO restaurant_dining_reservations
          (id, reservation_code, restaurant_id, restaurant_name, hotel_id, table_id,
           user_id, room_booking_id, guest_type, guest_name, guest_email, guest_phone,
           party_size, starts_at, ends_at, status, qr_nonce, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
                 'CONFIRMED', $16, $17)
         RETURNING *`,
        [
          id, code, table.restaurant_id, requiredText(restaurant.name, "Restaurant name", 160),
          table.hotel_id, table.id, staffCreated ? null : user?.id ?? null,
          roomBookingId, guestType, guestName, guestEmail, guestPhone, partySize,
          startsAt.toISOString(), endsAt.toISOString(), nonce,
          typeof input.note === "string" ? input.note.trim().slice(0, 500) : "",
        ],
      );
      await client.query("COMMIT");
      const reservation = await this.getReservationById(id);
      await this.publisher.publish("restaurant.reservation.created", {
        event_type: "restaurant.reservation.created",
        reservationId: reservation.id,
        reservationCode: reservation.reservation_code,
        qrToken: this.qrToken(reservation),
        guest_email: reservation.guest_email,
        guest_phone: reservation.guest_phone,
        guest_name: reservation.guest_name,
        restaurant_name: reservation.restaurant_name,
        table_number: reservation.table_number,
        starts_at: reservation.starts_at,
        duration_minutes: Math.round((new Date(reservation.ends_at).getTime() - new Date(reservation.starts_at).getTime()) / 60_000),
        party_size: reservation.party_size,
      });
      return { reservation, qrToken: this.qrToken(reservation) };
    } catch (error) {
      await client.query("ROLLBACK");
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23P01") {
        throw new ConflictException("That table was just reserved for the selected time");
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async reserveTable(input: unknown, user: AuthenticatedUser, authorization: string) {
    return this.createReservation(input, user, false, authorization);
  }

  async createWalkIn(input: unknown, user: AuthenticatedUser, authorization: string) {
    return this.createReservation(input, user, true, authorization);
  }

  private qrToken(reservation: Record<string, any>): string {
    return signRestaurantQr(this.qrSecret, {
      typ: "restaurant-reservation",
      sub: reservation.id,
      hotelId: reservation.hotel_id,
      nonce: reservation.qr_nonce,
      exp: Math.floor(new Date(reservation.ends_at).getTime() / 1000),
    });
  }

  private async getReservationById(id: string) {
    const result = await this.database.query(
      `SELECT r.*, t.table_number, t.capacity, t.shape, t.layout_x, t.layout_y
       FROM restaurant_dining_reservations r
       JOIN restaurant_dining_tables t ON t.id = r.table_id
       WHERE r.id = $1`,
      [id],
    );
    if (!result.rows[0]) throw new NotFoundException("Restaurant reservation not found");
    return result.rows[0];
  }

  private async getReservationByReference(
    reference: string,
    restaurantId: string,
    user: AuthenticatedUser,
  ) {
    this.assertRestaurantView(user);
    if (!isSystemAdmin(user.role) && !user.hotelId) {
      throw new ForbiddenException("Hotel assignment required");
    }
    const result = await this.database.query(
      `SELECT r.*, t.table_number, t.capacity, t.shape, t.layout_x, t.layout_y
       FROM restaurant_dining_reservations r
       JOIN restaurant_dining_tables t ON t.id = r.table_id
       WHERE (UPPER(r.reservation_code) = UPPER($1) OR r.id::text = $1)
         AND ($2::text IS NULL OR r.hotel_id = $2)
         AND r.restaurant_id = $3
       LIMIT 1`,
      [reference, isSystemAdmin(user.role) ? null : user.hotelId, restaurantId],
    );
    if (!result.rows[0]) throw new NotFoundException("Restaurant reservation not found");
    return result.rows[0];
  }

  async listMyReservations(userId: string) {
    const result = await this.database.query(
      `SELECT r.*, t.table_number, t.capacity, t.shape, t.layout_x, t.layout_y
       FROM restaurant_dining_reservations r
       JOIN restaurant_dining_tables t ON t.id = r.table_id
       WHERE r.user_id = $1 ORDER BY r.starts_at DESC LIMIT 100`,
      [userId],
    );
    return result.rows;
  }

  async getReservation(id: string, user: AuthenticatedUser) {
    const reservation = await this.getReservationById(id);
    if (user.role.trim().toUpperCase() === "CUSTOMER") {
      if (reservation.user_id !== user.id) throw new NotFoundException("Restaurant reservation not found");
    } else {
      this.assertRestaurantView(user);
      this.assertStaffHotel(user, reservation.hotel_id);
    }
    return reservation;
  }

  async updateMyReservation(id: string, input: unknown, user: AuthenticatedUser, authorization: string) {
    if (user.role.trim().toUpperCase() !== "CUSTOMER") throw new ForbiddenException("Only the reservation owner can edit it");
    return this.updateReservation(id, input, user, authorization, user.id);
  }

  async updateAdminReservation(id: string, input: unknown, user: AuthenticatedUser, authorization: string) {
    if (!isRecord(input)) throw new BadRequestException("Invalid reservation payload");
    const restaurantId = requiredText(input.restaurantId, "Restaurant ID", 64);
    const current = await this.getReservationById(id);
    this.assertStaffHotel(user, current.hotel_id);
    if (current.restaurant_id !== restaurantId) throw new NotFoundException("Restaurant reservation not found");
    return this.updateReservation(id, input, user, authorization, null);
  }

  private async updateReservation(id: string, input: unknown, user: AuthenticatedUser, authorization: string, ownerId: string | null) {
    if (!isRecord(input)) throw new BadRequestException("Invalid reservation payload");
    const current = await this.getReservationById(id);
    if (ownerId && current.user_id !== ownerId) throw new NotFoundException("Restaurant reservation not found");
    if (current.status !== "CONFIRMED" || new Date(current.starts_at).getTime() <= Date.now()) {
      throw new ConflictException("Only a future confirmed reservation can be changed");
    }
    const tableId = requiredUuid(input.tableId, "Table ID");
    const table = await this.getTable(tableId, current.restaurant_id);
    if (table.hotel_id !== current.hotel_id) throw new NotFoundException("Restaurant table not found");
    await this.fetchRestaurant(current.restaurant_id, current.hotel_id, authorization);
    const partySize = boundedInteger(input.partySize, "Party size", 1, Number(table.capacity));
    const startsAt = parseInstant(input.startsAt, "Start time");
    if (startsAt.getTime() < Date.now() + 15 * 60_000 || startsAt.getTime() > Date.now() + 90 * 86_400_000) {
      throw new BadRequestException("Choose a time at least 15 minutes from now and within 90 days");
    }
    const endsAt = new Date(startsAt.getTime() + 90 * 60_000);
    const guestName = requiredText(input.guestName, "Guest name", 120);
    const guestEmail = typeof input.guestEmail === "string" ? input.guestEmail.trim().slice(0, 160) : "";
    const guestPhone = requiredText(input.guestPhone, "Guest phone", 32);
    if (!/^[+()\d\s.-]{7,32}$/.test(guestPhone)) throw new BadRequestException("Enter a valid contact phone");

    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [tableId]);
      const lockedTable = await client.query("SELECT * FROM restaurant_dining_tables WHERE id = $1 AND restaurant_id = $2 AND active = TRUE FOR UPDATE", [tableId, current.restaurant_id]);
      if (!lockedTable.rows[0] || partySize > Number(lockedTable.rows[0].capacity)) throw new ConflictException("This table is no longer available for your party");
      const conflict = await client.query(
        `SELECT id FROM restaurant_dining_reservations
         WHERE table_id = $1 AND id <> $5 AND status = ANY($4::text[])
           AND starts_at < $3::timestamptz AND ends_at > $2::timestamptz LIMIT 1`,
        [tableId, startsAt.toISOString(), endsAt.toISOString(), ACTIVE_RESERVATION_STATES, id],
      );
      if (conflict.rows.length) throw new ConflictException("That table was just reserved for the selected time");
      const result = await client.query(
        `UPDATE restaurant_dining_reservations
         SET table_id = $2, starts_at = $3, ends_at = $4, party_size = $5,
             guest_name = $6, guest_email = $7, guest_phone = $8, qr_nonce = $9, updated_at = NOW()
         WHERE id = $1 AND ($10::uuid IS NULL OR user_id = $10::uuid) AND status = 'CONFIRMED' AND starts_at > NOW()
         RETURNING id`,
        [id, tableId, startsAt.toISOString(), endsAt.toISOString(), partySize, guestName, guestEmail, guestPhone, newRestaurantQrNonce(), ownerId],
      );
      if (!result.rows[0]) throw new ConflictException("This reservation can no longer be changed");
      await client.query("COMMIT");
      return this.getReservationById(id);
    } catch (error) {
      await client.query("ROLLBACK");
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23P01") throw new ConflictException("That table was just reserved for the selected time");
      throw error;
    } finally {
      client.release();
    }
  }

  async cancelMyReservation(id: string, user: AuthenticatedUser) {
    if (user.role.trim().toUpperCase() !== "CUSTOMER") throw new ForbiddenException("Only the reservation owner can cancel it");
    const result = await this.database.query(
      `UPDATE restaurant_dining_reservations SET status = 'CANCELLED', qr_nonce = $3, updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status = 'CONFIRMED' AND starts_at > NOW() RETURNING id`,
      [id, user.id, newRestaurantQrNonce()],
    );
    if (!result.rows[0]) {
      const current = await this.database.query("SELECT id FROM restaurant_dining_reservations WHERE id = $1 AND user_id = $2", [id, user.id]);
      if (!current.rows[0]) throw new NotFoundException("Restaurant reservation not found");
      throw new ConflictException("Only a future confirmed reservation can be cancelled");
    }
    return this.getReservationById(id);
  }

  async cancelAdminReservation(id: string, input: unknown, user: AuthenticatedUser) {
    if (!isRecord(input)) throw new BadRequestException("A restaurant ID is required");
    const restaurantId = requiredText(input.restaurantId, "Restaurant ID", 64);
    const current = await this.getReservationById(id);
    this.assertStaffHotel(user, current.hotel_id);
    if (current.restaurant_id !== restaurantId) throw new NotFoundException("Restaurant reservation not found");
    const result = await this.database.query(
      `UPDATE restaurant_dining_reservations SET status = 'CANCELLED', qr_nonce = $3, updated_at = NOW()
       WHERE id = $1 AND restaurant_id = $2 AND status = 'CONFIRMED' AND starts_at > NOW() RETURNING id`,
      [id, restaurantId, newRestaurantQrNonce()],
    );
    if (!result.rows[0]) throw new ConflictException("Only a future confirmed reservation can be cancelled");
    return this.getReservationById(id);
  }

  async getReservationQr(id: string, user: AuthenticatedUser) {
    const reservation = await this.getReservation(id, user);
    if (reservation.status !== "CONFIRMED" && reservation.status !== "CHECKED_IN") {
      throw new ConflictException("This reservation does not have an active QR pass");
    }
    return { reservation, token: this.qrToken(reservation) };
  }

  async lookupAdminReservation(reference: unknown, restaurantId: string, user: AuthenticatedUser) {
    const normalizedReference = requiredText(reference, "Reservation code or ID", 80);
    const reservation = await this.getReservationByReference(normalizedReference, restaurantId, user);
    this.assertStaffHotel(user, reservation.hotel_id);
    return reservation;
  }

  private async checkInReservation(
    reservation: QueryResultRow,
    user: AuthenticatedUser,
    nonce: string,
    restaurantId: string,
  ) {
    this.assertRestaurantView(user);
    this.assertStaffHotel(user, reservation.hotel_id);
    if (reservation.restaurant_id !== restaurantId) {
      throw new NotFoundException("Restaurant reservation not found");
    }
    if (nonce !== reservation.qr_nonce) {
      throw new BadRequestException("Restaurant QR pass does not match this reservation");
    }
    const now = Date.now();
    const startsAt = new Date(reservation.starts_at).getTime();
    const endsAt = new Date(reservation.ends_at).getTime();
    if (now < startsAt - 30 * 60_000 || now > endsAt) {
      throw new ConflictException("Check-in is only available from 30 minutes before the booking until its end time");
    }
    if (reservation.status === "CHECKED_IN") {
      throw new ConflictException("This restaurant QR pass has already been checked in");
    }
    if (reservation.status !== "CONFIRMED") {
      throw new ConflictException("This reservation is not eligible for check-in");
    }
    const result = await this.database.query(
      `UPDATE restaurant_dining_reservations
       SET status = 'CHECKED_IN', checked_in_at = NOW(), checked_out_at = NULL, updated_at = NOW()
       WHERE id = $1 AND status = 'CONFIRMED' AND qr_nonce = $2
       RETURNING id`,
      [reservation.id, nonce],
    );
    if (!result.rows[0]) throw new ConflictException("Reservation was already checked in or changed");
    return this.getReservationById(result.rows[0].id);
  }

  async checkInAdminReservation(id: string, restaurantId: string, user: AuthenticatedUser) {
    const reservation = await this.getReservationById(id);
    return this.checkInReservation(reservation, user, reservation.qr_nonce, restaurantId);
  }

  async checkInByQr(token: string, restaurantId: string, user: AuthenticatedUser) {
    let claims;
    try {
      claims = verifyRestaurantQr(this.qrSecret, token);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : "Invalid restaurant QR pass");
    }
    const reservation = await this.getReservationById(claims.sub);
    if (claims.hotelId !== reservation.hotel_id) {
      throw new BadRequestException("Restaurant QR pass does not match this reservation");
    }
    return this.checkInReservation(reservation, user, claims.nonce, restaurantId);
  }

  async checkOutReservation(id: string, restaurantId: string, user: AuthenticatedUser) {
    const reservation = await this.getReservationById(id);
    this.assertRestaurantView(user);
    this.assertStaffHotel(user, reservation.hotel_id);
    if (reservation.restaurant_id !== restaurantId) {
      throw new NotFoundException("Restaurant reservation not found");
    }
    if (reservation.status !== "CHECKED_IN") {
      throw new ConflictException("Only a checked-in reservation can be checked out");
    }
    const result = await this.database.query(
      `UPDATE restaurant_dining_reservations
       SET status = 'COMPLETED', checked_out_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'CHECKED_IN'
       RETURNING id`,
      [reservation.id],
    );
    if (!result.rows[0]) throw new ConflictException("Reservation was already checked out or changed");
    return this.getReservationById(result.rows[0].id);
  }

  async createOrder(
    input: unknown,
    user: AuthenticatedUser,
    authorization: string,
    staffCreated = false,
  ) {
    if (!isRecord(input)) throw new BadRequestException("Invalid order payload");
    const reservationId = requiredText(input.reservationId, "Reservation ID", 64);
    const reservation = await this.getReservationById(reservationId);
    if (!staffCreated && user.role.trim().toUpperCase() === "CUSTOMER") {
      if (reservation.user_id !== user.id) throw new NotFoundException("Restaurant reservation not found");
    } else if (staffCreated) {
      this.assertStaffHotel(user, reservation.hotel_id);
    } else {
      throw new ForbiddenException("Use the restaurant staff order workflow");
    }
    if (reservation.status !== "CHECKED_IN") {
      throw new ConflictException("The restaurant must check in your reservation before ordering");
    }
    if (new Date(reservation.ends_at).getTime() < Date.now()) {
      throw new ConflictException("This restaurant reservation has ended");
    }
    const rawItems = input.items;
    if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 40) {
      throw new BadRequestException("Choose between 1 and 40 menu items");
    }
    const requested = new Map<string, number>();
    for (const rawItem of rawItems) {
      if (!isRecord(rawItem)) throw new BadRequestException("Invalid menu item");
      const id = requiredText(rawItem.menuItemId, "Menu item ID", 64);
      const quantity = boundedInteger(rawItem.quantity, "Quantity", 1, 20);
      if (requested.has(id)) throw new BadRequestException("Menu items must not be duplicated");
      requested.set(id, quantity);
    }

    const restaurant = await this.fetchRestaurant(
      reservation.restaurant_id,
      reservation.hotel_id,
      authorization,
    );
    const menuItems = Array.isArray(restaurant.menuItems) ? restaurant.menuItems : [];
    const items = [...requested].map(([menuItemId, quantity]) => {
      const item = menuItems.find((candidate: Record<string, any>) => String(candidate._id) === menuItemId);
      if (!item || item.isAvailable !== true) throw new ConflictException("A selected menu item is unavailable");
      const price = Number(item.price);
      if (!Number.isFinite(price) || price <= 0) throw new ConflictException("A selected menu item has an invalid price");
      return {
        menuItemId,
        name: requiredText(item.name, "Menu item name", 120),
        quantity,
        unitPrice: price,
        lineTotal: Math.round(price * quantity * 100) / 100,
      };
    });
    const total = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const id = randomUUID();
    const orderCode = `FO-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${id.slice(0, 6).toUpperCase()}`;
    const result = await this.database.query(
      `INSERT INTO restaurant_dining_orders
         (id, order_code, reservation_id, restaurant_id, hotel_id, user_id, items, total, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, 'NEW')
       RETURNING *`,
      [
        id, orderCode, reservation.id, reservation.restaurant_id, reservation.hotel_id,
        user.id, JSON.stringify(items), total,
      ],
    );
    const order = result.rows[0];
    await this.publisher.publish("restaurant.order.created", {
      event_type: "restaurant.order.created",
      orderCode: order.order_code,
      guest_email: reservation.guest_email,
      guest_name: reservation.guest_name,
      restaurant_name: reservation.restaurant_name,
      items,
      total,
      currency: "INR",
    });
    return order;
  }

  async getOrder(id: string, user: AuthenticatedUser) {
    const result = await this.database.query(
      `SELECT o.*, r.guest_email, r.guest_name, r.guest_phone, r.restaurant_name
       FROM restaurant_dining_orders o
       JOIN restaurant_dining_reservations r ON r.id = o.reservation_id
       WHERE o.id = $1`,
      [id],
    );
    const order = result.rows[0];
    if (!order || (user.role.trim().toUpperCase() === "CUSTOMER" && order.user_id !== user.id)) {
      throw new NotFoundException("Restaurant order not found");
    }
    if (user.role.trim().toUpperCase() !== "CUSTOMER") {
      this.assertRestaurantView(user);
      this.assertStaffHotel(user, order.hotel_id);
    }
    return order;
  }

  async listMyOrders(userId: string) {
    const result = await this.database.query(
      "SELECT * FROM restaurant_dining_orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100",
      [userId],
    );
    return result.rows.map((order) => ({
      ...order,
      status: order.status === "PENDING_PAYMENT" ? "NEW" : order.status,
    }));
  }

  async getOrderPaymentDetails(id: string, user: AuthenticatedUser) {
    const order = await this.getOrder(id, user);
    const alreadyPaidCompletion = order.status === "COMPLETED" && Boolean(order.paid_at);
    if (order.status !== "SERVED" && !alreadyPaidCompletion) {
      throw new ConflictException("This restaurant order is not eligible for payment");
    }
    return order;
  }

  async markOrderPaid(id: string, providedSecret: string | undefined) {
    if (!internalSecretMatches(providedSecret)) throw new ForbiddenException("Internal service access required");
    const result = await this.database.query(
      `UPDATE restaurant_dining_orders
       SET paid_at = COALESCE(paid_at, NOW()), updated_at = NOW()
       WHERE id = $1 AND status = 'SERVED'
       RETURNING *`,
      [id],
    );
    if (result.rows[0]) return result.rows[0];
    const existing = await this.database.query(
      "SELECT * FROM restaurant_dining_orders WHERE id = $1 AND status IN ('SERVED', 'COMPLETED') AND paid_at IS NOT NULL",
      [id],
    );
    if (existing.rows[0]) return existing.rows[0];
    throw new ConflictException("Only a served restaurant order can be marked paid");
  }

  async listAdminOverview(restaurantId: string | undefined, user: AuthenticatedUser) {
    const hotelId = this.adminHotelId(user);
    const reservations = await this.database.query(
      `SELECT r.*, t.table_number, t.capacity, t.shape
       FROM restaurant_dining_reservations r
       JOIN restaurant_dining_tables t ON t.id = r.table_id
       WHERE ($1::text IS NULL OR r.restaurant_id = $1)
         AND ($2::text IS NULL OR r.hotel_id = $2)
       ORDER BY r.starts_at DESC LIMIT 300`,
      [restaurantId ?? null, hotelId],
    );
    const orders = await this.database.query(
      `SELECT * FROM restaurant_dining_orders
       WHERE ($1::text IS NULL OR restaurant_id = $1)
         AND ($2::text IS NULL OR hotel_id = $2)
       ORDER BY created_at DESC LIMIT 300`,
      [restaurantId ?? null, hotelId],
    );
    return {
      reservations: reservations.rows,
      orders: orders.rows.map((order) => ({
        ...order,
        status: order.status === "PENDING_PAYMENT" ? "NEW" : order.status,
      })),
    };
  }

  async listAdminRestaurantPaymentOrders(user: AuthenticatedUser) {
    const hotelId = this.adminHotelId(user);
    const result = await this.database.query(
      `SELECT o.id, o.order_code, o.hotel_id, o.restaurant_id, r.restaurant_name,
              o.items, o.total, o.status AS order_status, o.paid_at, o.created_at,
              r.reservation_code, r.guest_name, r.guest_email, r.guest_phone,
              t.table_number
       FROM restaurant_dining_orders o
       JOIN restaurant_dining_reservations r ON r.id = o.reservation_id
       JOIN restaurant_dining_tables t ON t.id = r.table_id
       WHERE ($1::text IS NULL OR o.hotel_id = $1)
         AND o.status = ANY($2::text[])
       ORDER BY o.created_at DESC LIMIT 500`,
      [hotelId, ["SERVED", "COMPLETED"]],
    );
    return result.rows.map((order) => ({
      ...order,
      order_status: order.order_status === "PENDING_PAYMENT" ? "NEW" : order.order_status,
    }));
  }

  async listAdminDiningOrders(restaurantId: string, user: AuthenticatedUser) {
    this.assertRestaurantView(user);
    const hotelId = this.adminHotelId(user);
    const result = await this.database.query(
      `SELECT o.*, r.guest_name, r.guest_phone, r.reservation_code,
              r.starts_at AS reservation_starts_at, r.ends_at AS reservation_ends_at,
              r.guest_type, r.party_size, t.table_number
       FROM restaurant_dining_orders o
       JOIN restaurant_dining_reservations r ON r.id = o.reservation_id
       JOIN restaurant_dining_tables t ON t.id = r.table_id
       WHERE o.restaurant_id = $1 AND ($2::text IS NULL OR o.hotel_id = $2)
       ORDER BY o.created_at DESC LIMIT 300`,
      [restaurantId, hotelId],
    );
    return result.rows.map((order) => ({
      ...order,
      status: order.status === "PENDING_PAYMENT" ? "NEW" : order.status,
    }));
  }

  async updateOrderStatus(id: string, restaurantId: string, status: string, user: AuthenticatedUser) {
    const order = await this.getOrder(id, user);
    if (order.restaurant_id !== restaurantId) {
      throw new NotFoundException("Restaurant order not found");
    }
    const currentStatus = order.status === "PENDING_PAYMENT" ? "NEW" : order.status;
    if (!ORDER_TRANSITIONS[currentStatus]?.includes(status)) {
      throw new ConflictException(`Cannot move order from ${currentStatus} to ${status}`);
    }
    if (status === "COMPLETED" && !order.paid_at) {
      throw new ConflictException("The guest must pay for the served order before it can be completed");
    }
    const result = await this.database.query(
      "UPDATE restaurant_dining_orders SET status = $2, updated_at = NOW() WHERE id = $1 AND restaurant_id = $3 AND status = $4 RETURNING *",
      [id, status, restaurantId, order.status],
    );
    if (!result.rows[0]) throw new ConflictException("Order status changed while this action was processing");
    return result.rows[0];
  }
}
