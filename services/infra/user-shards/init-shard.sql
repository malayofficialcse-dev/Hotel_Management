-- Initializes hotel_users_db schema and streaming replication role on each shard primary
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'replicator') THEN
    CREATE ROLE replicator WITH REPLICATION LOGIN PASSWORD 'replica_secret';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS user_profiles (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT,
    "avatarUrl" TEXT,
    city TEXT,
    country TEXT DEFAULT 'India',
    "idProof" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wishlist_items (
    id TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
    "hotelId" TEXT NOT NULL,
    "hotelName" TEXT NOT NULL,
    "hotelCity" TEXT NOT NULL,
    image TEXT NOT NULL,
    price DOUBLE PRECISION NOT NULL,
    "addedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT wishlist_items_user_hotel_key UNIQUE ("userId", "hotelId")
);

CREATE TABLE IF NOT EXISTS user_preferences (
    id TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL UNIQUE REFERENCES user_profiles(id) ON DELETE CASCADE,
    "preferredCity" TEXT,
    "preferredCategory" TEXT DEFAULT 'All',
    "newsletterOptIn" BOOLEAN NOT NULL DEFAULT true,
    "smsAlerts" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wishlist_items_user_id ON wishlist_items ("userId");
