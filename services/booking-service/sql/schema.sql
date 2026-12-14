-- ============================================================
-- Booking Service Schema (hotel_bookings_db)
-- Database: PostgreSQL 16
-- ============================================================

CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY,
    booking_code VARCHAR(32) NOT NULL UNIQUE,
    user_id UUID,
    hotel_id VARCHAR(64) NOT NULL,
    hotel_name VARCHAR(128) NOT NULL,
    room_type_id VARCHAR(64) NOT NULL,
    room_type_name VARCHAR(128) NOT NULL,
    check_in_date DATE NOT NULL,
    check_out_date DATE NOT NULL,
    total_nights INT NOT NULL,
    guests_count INT NOT NULL,
    room_count INT NOT NULL,
    room_price_per_night NUMERIC(10, 2) NOT NULL,
    taxes_and_fees NUMERIC(10, 2) NOT NULL,
    total_price NUMERIC(10, 2) NOT NULL,
    status VARCHAR(32) NOT NULL,
    guest_first_name VARCHAR(64) NOT NULL,
    guest_last_name VARCHAR(64) NOT NULL,
    guest_email VARCHAR(128) NOT NULL,
    guest_phone VARCHAR(32) NOT NULL,
    special_requests TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancellation_policy VARCHAR(32) NOT NULL DEFAULT 'FREE_24_HOURS';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_policy VARCHAR(32) NOT NULL DEFAULT 'PAY_NOW';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancellation_deadline TIMESTAMPTZ;

-- Compound index for fast overlapping availability queries during cart hold
CREATE INDEX IF NOT EXISTS idx_bookings_availability ON bookings (room_type_id, status, check_in_date, check_out_date);

-- Index for customer dashboard retrieval
CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON bookings (user_id);

-- Index for booking code lookup
CREATE INDEX IF NOT EXISTS idx_bookings_code ON bookings (booking_code);

-- Index for expired holds cron cleanup
CREATE INDEX IF NOT EXISTS idx_bookings_expires_at ON bookings (status, expires_at);

CREATE TABLE IF NOT EXISTS guest_service_requests (
    id UUID PRIMARY KEY,
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    request_type VARCHAR(40) NOT NULL,
    details VARCHAR(500) NOT NULL DEFAULT '',
    status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_guest_requests_booking ON guest_service_requests (booking_id, created_at DESC);

CREATE TABLE IF NOT EXISTS guest_notifications (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    booking_id UUID,
    event_type VARCHAR(40) NOT NULL,
    title VARCHAR(120) NOT NULL,
    message VARCHAR(500) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_guest_notifications_user ON guest_notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS restaurant_dining_tables (
    id UUID PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL,
    restaurant_id VARCHAR(64) NOT NULL,
    table_number VARCHAR(32) NOT NULL,
    capacity INT NOT NULL CHECK (capacity BETWEEN 1 AND 24),
    shape VARCHAR(16) NOT NULL CHECK (shape IN ('ROUND', 'SQUARE')),
    layout_x NUMERIC(5,2) NOT NULL CHECK (layout_x BETWEEN 0 AND 100),
    layout_y NUMERIC(5,2) NOT NULL CHECK (layout_y BETWEEN 0 AND 100),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (restaurant_id, table_number)
);

CREATE INDEX IF NOT EXISTS idx_restaurant_dining_tables_scope
    ON restaurant_dining_tables (hotel_id, restaurant_id, active);

CREATE TABLE IF NOT EXISTS restaurant_dining_floor_plans (
    restaurant_id VARCHAR(64) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL,
    floor_label VARCHAR(40) NOT NULL DEFAULT 'Ground floor',
    setting VARCHAR(16) NOT NULL DEFAULT 'INDOOR'
        CHECK (setting IN ('INDOOR', 'ROOFTOP', 'TERRACE', 'GARDEN', 'OUTDOOR', 'BASEMENT')),
    view_label VARCHAR(64) NOT NULL DEFAULT 'Dining room view',
    width_m NUMERIC(5,2) NOT NULL DEFAULT 12 CHECK (width_m BETWEEN 4 AND 60),
    length_m NUMERIC(5,2) NOT NULL DEFAULT 8 CHECK (length_m BETWEEN 4 AND 60),
    walkway_start_x NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (walkway_start_x BETWEEN 0 AND 100),
    walkway_start_y NUMERIC(5,2) NOT NULL DEFAULT 91 CHECK (walkway_start_y BETWEEN 0 AND 100),
    walkway_end_x NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (walkway_end_x BETWEEN 0 AND 100),
    walkway_end_y NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (walkway_end_y BETWEEN 0 AND 100),
    features JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE restaurant_dining_floor_plans
    ADD COLUMN IF NOT EXISTS width_m NUMERIC(5,2) NOT NULL DEFAULT 12 CHECK (width_m BETWEEN 4 AND 60);
ALTER TABLE restaurant_dining_floor_plans
    ADD COLUMN IF NOT EXISTS length_m NUMERIC(5,2) NOT NULL DEFAULT 8 CHECK (length_m BETWEEN 4 AND 60);
ALTER TABLE restaurant_dining_floor_plans
    ADD COLUMN IF NOT EXISTS walkway_start_x NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (walkway_start_x BETWEEN 0 AND 100);
ALTER TABLE restaurant_dining_floor_plans
    ADD COLUMN IF NOT EXISTS walkway_start_y NUMERIC(5,2) NOT NULL DEFAULT 91 CHECK (walkway_start_y BETWEEN 0 AND 100);
ALTER TABLE restaurant_dining_floor_plans
    ADD COLUMN IF NOT EXISTS walkway_end_x NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (walkway_end_x BETWEEN 0 AND 100);
ALTER TABLE restaurant_dining_floor_plans
    ADD COLUMN IF NOT EXISTS walkway_end_y NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (walkway_end_y BETWEEN 0 AND 100);

CREATE TABLE IF NOT EXISTS restaurant_dining_reservations (
    id UUID PRIMARY KEY,
    reservation_code VARCHAR(40) NOT NULL UNIQUE,
    restaurant_id VARCHAR(64) NOT NULL,
    restaurant_name VARCHAR(160) NOT NULL,
    hotel_id VARCHAR(64) NOT NULL,
    table_id UUID NOT NULL REFERENCES restaurant_dining_tables(id),
    user_id UUID,
    room_booking_id UUID REFERENCES bookings(id),
    guest_type VARCHAR(16) NOT NULL CHECK (guest_type IN ('INTERNAL', 'EXTERNAL')),
    guest_name VARCHAR(120) NOT NULL,
    guest_email VARCHAR(160) NOT NULL DEFAULT '',
    guest_phone VARCHAR(32) NOT NULL,
    party_size INT NOT NULL CHECK (party_size BETWEEN 1 AND 24),
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'CONFIRMED',
    checked_in_at TIMESTAMPTZ,
    checked_out_at TIMESTAMPTZ,
    qr_nonce UUID NOT NULL,
    note VARCHAR(500) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ends_at > starts_at)
);

ALTER TABLE restaurant_dining_reservations
    ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_restaurant_dining_reservations_user
    ON restaurant_dining_reservations (user_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_restaurant_dining_reservations_table_time
    ON restaurant_dining_reservations (table_id, starts_at, ends_at)
    WHERE status IN ('CONFIRMED', 'CHECKED_IN');

CREATE EXTENSION IF NOT EXISTS btree_gist;
DO $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('restaurant_dining_reservations_no_active_overlap'));
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'restaurant_dining_reservations_no_active_overlap'
          AND conrelid = 'restaurant_dining_reservations'::regclass
    ) THEN
        ALTER TABLE restaurant_dining_reservations
            ADD CONSTRAINT restaurant_dining_reservations_no_active_overlap
            EXCLUDE USING gist (
                table_id WITH =,
                tstzrange(starts_at, ends_at, '[)') WITH &&
            ) WHERE (status IN ('CONFIRMED', 'CHECKED_IN'));
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS restaurant_dining_orders (
    id UUID PRIMARY KEY,
    order_code VARCHAR(40) NOT NULL UNIQUE,
    reservation_id UUID NOT NULL REFERENCES restaurant_dining_reservations(id),
    restaurant_id VARCHAR(64) NOT NULL,
    hotel_id VARCHAR(64) NOT NULL,
    user_id UUID,
    items JSONB NOT NULL,
    total NUMERIC(10,2) NOT NULL CHECK (total > 0),
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING_PAYMENT',
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_restaurant_dining_orders_scope
    ON restaurant_dining_orders (hotel_id, restaurant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_restaurant_dining_orders_user
    ON restaurant_dining_orders (user_id, created_at DESC);

