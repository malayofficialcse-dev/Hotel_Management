const path = require("node:path");
const dotenv = require(path.join(__dirname, "../auth-service/node_modules/dotenv"));
const mongoose = require(path.join(__dirname, "../operations-service/node_modules/mongoose"));
const { PrismaClient } = require(path.join(__dirname, "../auth-service/node_modules/@prisma/client"));

const authEnvPath = path.join(__dirname, "../auth-service/.env");
const operationsEnvPath = path.join(__dirname, "../operations-service/.env");
dotenv.config({ path: authEnvPath });
dotenv.config({ path: operationsEnvPath });

function requireLocalDatabase(value, label, fallback) {
  const connectionString = value || fallback;
  if (!connectionString) throw new Error(`${label} is not configured.`);
  const parsed = new URL(connectionString);
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`${label} must point to localhost; refusing to write to ${host}.`);
  }
  return connectionString;
}

const authDatabaseUrl = requireLocalDatabase(process.env.DATABASE_URL, "Auth DATABASE_URL");
const restaurantMongoUrl = requireLocalDatabase(
  process.env.RESTAURANT_MONGODB_URI,
  "RESTAURANT_MONGODB_URI",
  "mongodb://127.0.0.1:27017/hotel_restaurants",
);

const sampleFeedback = [
  { rating: 5, title: "A lovely meal", comment: "The food was fresh, the flavors were balanced, and the team made us feel welcome." },
  { rating: 4, title: "Great evening out", comment: "We enjoyed the menu and the relaxed atmosphere. Would happily visit again." },
  { rating: 5, title: "Wonderful service", comment: "Everything arrived beautifully presented, and the staff were thoughtful throughout." },
  { rating: 4, title: "Good food and atmosphere", comment: "A warm setting with plenty of tasty options. The meal was a highlight of our stay." },
  { rating: 5, title: "Highly enjoyable", comment: "Excellent flavors and attentive service from start to finish." },
  { rating: 4, title: "A pleasant dining experience", comment: "The dishes were satisfying and the restaurant had a welcoming feel." },
];

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: authDatabaseUrl } } });
  const restaurantConnection = mongoose.createConnection(restaurantMongoUrl, { serverSelectionTimeoutMS: 5000 });

  try {
    await restaurantConnection.asPromise();
    const customers = await prisma.user.findMany({
      where: { role: "CUSTOMER", isActive: true },
      select: { id: true, name: true, email: true, avatarUrl: true },
      orderBy: { createdAt: "asc" },
    });
    const restaurants = await restaurantConnection.collection("restaurants")
      .find({ isActive: true }, { projection: { name: 1 } })
      .sort({ _id: 1 })
      .toArray();

    if (!customers.length) {
      console.log("No active customer accounts found. Nothing was added.");
      return;
    }
    if (!restaurants.length) {
      console.log("No active restaurants found. Nothing was added.");
      return;
    }

    const reviewSchema = new mongoose.Schema({
      restaurantId: { type: mongoose.Schema.Types.ObjectId, required: true },
      hotelId: { type: String, required: true },
      userId: { type: String, required: true },
      userName: { type: String, required: true },
      avatarUrl: { type: String, default: "" },
      isDemo: { type: Boolean, default: false },
      rating: { type: Number, required: true, min: 1, max: 5 },
      title: { type: String, default: "" },
      comment: { type: String, default: "" },
      isApproved: { type: Boolean, default: false },
      isHidden: { type: Boolean, default: false },
    }, { timestamps: true, versionKey: false });
    reviewSchema.index({ restaurantId: 1, userId: 1 }, { unique: true });
    const Review = restaurantConnection.model("RestaurantReview", reviewSchema);
    await Review.init();

    const existingReviews = await Review.find({ userId: { $in: customers.map((customer) => customer.id) } })
      .select("restaurantId userId")
      .lean();
    const existingPairs = new Set(existingReviews.map((review) => `${review.userId}:${review.restaurantId}`));
    const operations = [];

    for (let index = 0; index < customers.length; index += 1) {
      const customer = customers[index];
      const candidates = restaurants.slice(index % restaurants.length).concat(restaurants.slice(0, index % restaurants.length));
      const restaurant = candidates.find((item) => !existingPairs.has(`${customer.id}:${item._id}`));
      if (!restaurant) continue;

      const feedback = sampleFeedback[index % sampleFeedback.length];
      operations.push({
        insertOne: {
          document: {
            restaurantId: restaurant._id,
            hotelId: String(restaurant.hotelId || ""),
            userId: customer.id,
            userName: String(customer.name || customer.email || "Guest").trim().slice(0, 120),
            avatarUrl: typeof customer.avatarUrl === "string" ? customer.avatarUrl.slice(0, 2048) : "",
            isDemo: true,
            rating: feedback.rating,
            title: feedback.title,
            comment: feedback.comment,
            isApproved: true,
            isHidden: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
      });
      existingPairs.add(`${customer.id}:${restaurant._id}`);
    }

    if (operations.length) await Review.bulkWrite(operations, { ordered: false });
    console.log(`Added ${operations.length} clearly labeled demo review(s) for active customer accounts.`);
    console.log(`${customers.length - operations.length} account(s) were skipped because they already reviewed every active restaurant.`);
  } finally {
    await prisma.$disconnect();
    await restaurantConnection.close();
  }
}

main().catch((error) => {
  console.error("Restaurant review seed failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
