import mongoose, { type InferSchemaType } from "mongoose";
import { restaurantDb } from "../../../config/databases.js";

const menuItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", trim: true, maxlength: 1000 },
    category: { type: String, required: true, trim: true, maxlength: 80 },
    price: { type: Number, required: true, min: 0 },
    image: { type: String, default: "", trim: true },
    dietaryTags: { type: [String], default: [] },
    isAvailable: { type: Boolean, default: true },
  },
  { _id: true },
);

const restaurantSchema = new mongoose.Schema(
  {
    hotelId: { type: String, required: true, trim: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: "", trim: true, maxlength: 3000 },
    cuisine: { type: [String], default: [] },
    address: { type: String, default: "", trim: true, maxlength: 500 },
    phone: { type: String, default: "", trim: true, maxlength: 32 },
    openingHours: { type: String, default: "", trim: true, maxlength: 500 },
    priceRange: { type: String, default: "", trim: true, maxlength: 80 },
    image: { type: String, default: "", trim: true, maxlength: 2000 },
    isActive: { type: Boolean, default: true, index: true },
    menuItems: { type: [menuItemSchema], default: [] },
  },
  { timestamps: true, versionKey: false },
);

restaurantSchema.index({ hotelId: 1, isActive: 1, name: 1 });

const restaurantReviewSchema = new mongoose.Schema(
  {
    restaurantId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    hotelId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    userName: { type: String, required: true, maxlength: 120 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, default: "", trim: true, maxlength: 160 },
    comment: { type: String, required: true, trim: true, maxlength: 3000 },
    isApproved: { type: Boolean, default: false, index: true },
    isHidden: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false },
);

restaurantReviewSchema.index({ restaurantId: 1, userId: 1 }, { unique: true });
restaurantReviewSchema.index({ restaurantId: 1, isApproved: 1, isHidden: 1, createdAt: -1 });
restaurantReviewSchema.index({ hotelId: 1, createdAt: -1 });

export const RestaurantModel = (restaurantDb.models.Restaurant ||
  restaurantDb.model("Restaurant", restaurantSchema)) as mongoose.Model<InferSchemaType<typeof restaurantSchema>>;
export const RestaurantReviewModel = (restaurantDb.models.RestaurantReview ||
  restaurantDb.model("RestaurantReview", restaurantReviewSchema)) as mongoose.Model<InferSchemaType<typeof restaurantReviewSchema>>;
