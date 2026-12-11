const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const servicesDir = path.resolve(__dirname, "..");
const operationsDir = path.join(servicesDir, "operations-service");
const bookingDir = path.join(servicesDir, "booking-service");
const dotenv = require(path.join(operationsDir, "node_modules", "dotenv"));
const mongoose = require(path.join(operationsDir, "node_modules", "mongoose"));
const { Pool } = require(path.join(bookingDir, "node_modules", "pg"));

dotenv.config({ path: path.join(operationsDir, ".env") });
const bookingEnvPath = path.join(bookingDir, ".env");
const bookingEnv = fs.existsSync(bookingEnvPath)
  ? dotenv.parse(fs.readFileSync(bookingEnvPath))
  : {};

const catalogUri = process.env.CATALOG_MONGODB_URI || process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/hotel_catalog";
const restaurantUri = process.env.RESTAURANT_MONGODB_URI || "mongodb://127.0.0.1:27017/hotel_restaurants";
const databaseUrl = bookingEnv.DATABASE_URL || process.env.DATABASE_URL;

const TABLES = [
  { number: "T1", seats: 2, shape: "ROUND", x: 12, y: 24 },
  { number: "T2", seats: 4, shape: "ROUND", x: 28, y: 24 },
  { number: "T3", seats: 4, shape: "SQUARE", x: 44, y: 24 },
  { number: "T4", seats: 2, shape: "ROUND", x: 60, y: 24 },
  { number: "T5", seats: 4, shape: "ROUND", x: 76, y: 24 },
  { number: "T6", seats: 2, shape: "SQUARE", x: 90, y: 24 },
  { number: "T7", seats: 4, shape: "ROUND", x: 12, y: 76 },
  { number: "T8", seats: 2, shape: "ROUND", x: 28, y: 76 },
  { number: "T9", seats: 8, shape: "SQUARE", x: 44, y: 76 },
  { number: "T10", seats: 6, shape: "ROUND", x: 60, y: 76 },
  { number: "T11", seats: 6, shape: "SQUARE", x: 76, y: 76 },
  { number: "T12", seats: 8, shape: "ROUND", x: 90, y: 76 },
];

function hashNumber(value) {
  return crypto.createHash("sha256").update(value).digest().readUInt32BE(0);
}

function localDatabaseOnly(value, label) {
  if (!value) throw new Error(`${label} is not configured.`);
  const host = new URL(value).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`${label} must point to a local database; refusing to write to ${host}.`);
  }
  return value;
}

function makeFloorPlan(hotel, restaurant) {
  const seed = hashNumber(`${hotel.slug}:${restaurant._id}`);
  const setting = ["INDOOR", "ROOFTOP", "GARDEN", "TERRACE"][seed % 4];
  const floorLabel = setting === "ROOFTOP" ? "Rooftop" : setting === "BASEMENT" ? "Lower level" : "Ground floor";
  const viewLabel = ["Garden view", "Dining room view", "Courtyard view", "Window-side dining"][Math.floor(seed / 7) % 4];
  const barX = 68 + (seed % 17);
  const features = [
    { id: "main-entrance", type: "ENTRANCE", label: "Entrance", x: 5, y: 50 },
    { id: "main-exit", type: "EXIT", label: "Exit", x: 95, y: 50 },
    { id: "host-desk", type: "FRONT_DESK", label: "Host desk", x: 10, y: 12 },
    { id: "bar", type: "BAR", label: "Bar & lounge", x: barX, y: 88 },
    { id: "restrooms", type: "RESTROOM", label: "Restrooms", x: 10, y: 88 },
    { id: "kitchen", type: "KITCHEN", label: "Kitchen", x: 91, y: 88 },
    { id: "window-east", type: "WINDOW", label: "Window seating", x: 90, y: 12 },
    { id: "walkway-1", type: "WAYPOINT", label: "Walking area 1", x: 40, y: 43 },
    { id: "walkway-2", type: "WAYPOINT", label: "Walking area 2", x: 68, y: 47 },
  ];
  return {
    restaurantId: restaurant._id.toString(),
    hotelId: hotel.slug,
    floorLabel,
    setting,
    viewLabel,
    width: 12 + (seed % 5),
    length: 8 + (Math.floor(seed / 5) % 4),
    start: { x: 5, y: 50 },
    end: { x: 95, y: 50 },
    features,
  };
}

async function seedLayouts() {
  if (!databaseUrl) throw new Error("DATABASE_URL is not configured in booking-service/.env.");
  localDatabaseOnly(catalogUri, "Hotel catalog URI");
  localDatabaseOnly(restaurantUri, "Restaurant catalog URI");
  const pool = new Pool({ connectionString: localDatabaseOnly(databaseUrl, "Booking DATABASE_URL") });
  let catalog;
  let restaurantsDb;

  try {
    catalog = await mongoose.createConnection(catalogUri, { serverSelectionTimeoutMS: 8000 }).asPromise();
    restaurantsDb = await mongoose.createConnection(restaurantUri, { serverSelectionTimeoutMS: 8000 }).asPromise();
    const hotels = await catalog.collection("hotels")
      .find({ isActive: { $ne: false }, slug: { $type: "string" } }, { projection: { slug: 1, name: 1 } })
      .sort({ slug: 1 })
      .toArray();
    if (!hotels.length) throw new Error("No active hotels found in hotel_catalog.");

    const activeRestaurants = await restaurantsDb.collection("restaurants")
      .find({ hotelId: { $in: hotels.map((hotel) => hotel.slug) }, isActive: true }, { projection: { _id: 1, hotelId: 1, name: 1 } })
      .sort({ name: 1 })
      .toArray();
    const hotelsBySlug = new Map(hotels.map((hotel) => [hotel.slug, hotel]));
    const restaurantHotels = new Set(activeRestaurants.map((restaurant) => restaurant.hotelId));
    const missingHotels = hotels.filter((hotel) => !restaurantHotels.has(hotel.slug)).map((hotel) => hotel.slug);
    if (missingHotels.length) {
      throw new Error(`Create restaurant profiles before seeding dining layouts. Missing hotels: ${missingHotels.join(", ")}`);
    }

    let plansCreated = 0;
    let plansKept = 0;
    let tablesCreated = 0;
    let tablesKept = 0;
    for (const restaurant of activeRestaurants) {
      const hotel = hotelsBySlug.get(restaurant.hotelId);
      const layout = makeFloorPlan(hotel, restaurant);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const plan = await client.query(
          `INSERT INTO restaurant_dining_floor_plans
             (restaurant_id, hotel_id, floor_label, setting, view_label, width_m, length_m,
              walkway_start_x, walkway_start_y, walkway_end_x, walkway_end_y, features)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
           ON CONFLICT (restaurant_id) DO NOTHING
           RETURNING restaurant_id`,
          [layout.restaurantId, layout.hotelId, layout.floorLabel, layout.setting, layout.viewLabel,
            layout.width, layout.length, layout.start.x, layout.start.y, layout.end.x, layout.end.y,
            JSON.stringify(layout.features)],
        );
        if (plan.rowCount) plansCreated++;
        else plansKept++;

        const currentPlan = await client.query(
          `SELECT walkway_start_x, walkway_start_y, walkway_end_x, walkway_end_y, features
           FROM restaurant_dining_floor_plans WHERE restaurant_id = $1`,
          [layout.restaurantId],
        );
        const stored = currentPlan.rows[0];
        const storedFeatures = Array.isArray(stored.features) ? stored.features : [];
        const start = { x: Number(stored.walkway_start_x), y: Number(stored.walkway_start_y) };
        const end = { x: Number(stored.walkway_end_x), y: Number(stored.walkway_end_y) };
        const entryFeature = storedFeatures.find((feature) => feature.type === "ENTRANCE") || {
          id: "main-entrance", type: "ENTRANCE", label: "Entrance", x: start.x, y: start.y,
        };
        const exitFeature = storedFeatures.find((feature) => feature.type === "EXIT") || {
          id: "main-exit", type: "EXIT", label: "Exit", x: end.x, y: end.y,
        };
        entryFeature.x = start.x;
        entryFeature.y = start.y;
        entryFeature.label ||= "Entrance";
        exitFeature.x = end.x;
        exitFeature.y = end.y;
        exitFeature.label ||= "Exit";
        let updatedFeatures = storedFeatures.filter((feature) => feature.type !== "ENTRANCE" && feature.type !== "EXIT");
        updatedFeatures.unshift(entryFeature, exitFeature);
        let routePoints = updatedFeatures.filter((feature) => feature.type === "WAYPOINT");
        if (routePoints.length === 0 && updatedFeatures.length <= 28) {
          routePoints = [
            { id: "walkway-1", type: "WAYPOINT", label: "Walking area 1", x: start.x + (end.x - start.x) / 3, y: start.y + (end.y - start.y) / 3 },
            { id: "walkway-2", type: "WAYPOINT", label: "Walking area 2", x: start.x + (end.x - start.x) * 2 / 3, y: start.y + (end.y - start.y) * 2 / 3 },
          ];
          updatedFeatures.push(...routePoints);
        } else if (routePoints.length === 1 && updatedFeatures.length < 30) {
          const last = routePoints[0];
          updatedFeatures.push({
            id: "walkway-2", type: "WAYPOINT", label: "Walking area 2",
            x: (Number(last.x) + end.x) / 2, y: (Number(last.y) + end.y) / 2,
          });
        }
        if (JSON.stringify(updatedFeatures) !== JSON.stringify(storedFeatures)) {
          await client.query(
            `UPDATE restaurant_dining_floor_plans
             SET features = $2::jsonb, updated_at = NOW()
             WHERE restaurant_id = $1`,
            [layout.restaurantId, JSON.stringify(updatedFeatures)],
          );
        }

        const existing = await client.query(
          "SELECT COUNT(*)::int AS count FROM restaurant_dining_tables WHERE restaurant_id = $1",
          [layout.restaurantId],
        );
        if (existing.rows[0].count > 0) {
          tablesKept += existing.rows[0].count;
        } else {
          for (const table of TABLES) {
            await client.query(
              `INSERT INTO restaurant_dining_tables
                 (id, hotel_id, restaurant_id, table_number, capacity, shape, layout_x, layout_y)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
               ON CONFLICT (restaurant_id, table_number) DO NOTHING`,
              [crypto.randomUUID(), layout.hotelId, layout.restaurantId, table.number,
                table.seats, table.shape, table.x, table.y],
            );
            tablesCreated++;
          }
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    const restaurantIds = activeRestaurants.map((restaurant) => restaurant._id.toString());
    const verification = await pool.query(
      `SELECT requested.restaurant_id,
              (SELECT COUNT(*)::int FROM restaurant_dining_floor_plans plan
               WHERE plan.restaurant_id = requested.restaurant_id) AS floor_plans,
              (SELECT COUNT(*)::int FROM restaurant_dining_tables table_row
               WHERE table_row.restaurant_id = requested.restaurant_id AND table_row.active = TRUE) AS dining_tables,
              (SELECT COUNT(*)::int FROM jsonb_array_elements(COALESCE(
                 (SELECT plan.features FROM restaurant_dining_floor_plans plan
                  WHERE plan.restaurant_id = requested.restaurant_id), '[]'::jsonb)) feature
               WHERE feature->>'type' = 'ENTRANCE') AS entrances,
              (SELECT COUNT(*)::int FROM jsonb_array_elements(COALESCE(
                 (SELECT plan.features FROM restaurant_dining_floor_plans plan
                  WHERE plan.restaurant_id = requested.restaurant_id), '[]'::jsonb)) feature
               WHERE feature->>'type' = 'EXIT') AS exits,
              (SELECT COUNT(*)::int FROM jsonb_array_elements(COALESCE(
                 (SELECT plan.features FROM restaurant_dining_floor_plans plan
                  WHERE plan.restaurant_id = requested.restaurant_id), '[]'::jsonb)) feature
               WHERE feature->>'type' = 'WAYPOINT') AS walkway_points
       FROM unnest($1::text[]) AS requested(restaurant_id)
      `,
      [restaurantIds],
    );
    const incomplete = verification.rows.filter((row) =>
      row.floor_plans !== 1 || row.dining_tables === 0 || row.entrances !== 1 || row.exits !== 1 || row.walkway_points === 0,
    );
    if (incomplete.length) {
      throw new Error(`Layout verification failed for ${incomplete.length} restaurants.`);
    }

    console.log(JSON.stringify({
      activeHotels: hotels.length,
      activeRestaurants: activeRestaurants.length,
      restaurantsVerified: verification.rowCount,
      activeDiningTables: verification.rows.reduce((sum, row) => sum + row.dining_tables, 0),
      entryExitRoutesVerified: verification.rows.filter((row) => row.entrances === 1 && row.exits === 1).length,
      restaurantsWithWalkwayPoints: verification.rows.filter((row) => row.walkway_points > 0).length,
      floorPlansCreated: plansCreated,
      floorPlansPreserved: plansKept,
      diningTablesCreated: tablesCreated,
      existingDiningTablesPreserved: tablesKept,
    }, null, 2));
  } finally {
    await Promise.all([catalog?.close(), restaurantsDb?.close(), pool.end()]);
  }
}

seedLayouts().catch((error) => {
  console.error("[Restaurant Layout Seeder] failed:", error.message);
  process.exitCode = 1;
});
