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
    avatarUrl: { type: String, default: "", trim: true, maxlength: 2048 },
    isDemo: { type: Boolean, default: false, index: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, default: "", trim: true, maxlength: 160 },
    comment: { type: String, default: "", trim: true, maxlength: 3000 },
    isApproved: { type: Boolean, default: false, index: true },
    isHidden: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false },
);

restaurantReviewSchema.index({ restaurantId: 1, userId: 1 }, { unique: true });
restaurantReviewSchema.index({ restaurantId: 1, isApproved: 1, isHidden: 1, createdAt: -1 });
restaurantReviewSchema.index({ hotelId: 1, createdAt: -1 });

const restaurantOrderItemSchema = new mongoose.Schema(
  {
    menuItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, maxlength: 120 },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1, max: 20 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const restaurantOrderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true, index: true },
    restaurantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    restaurantName: { type: String, required: true, maxlength: 160 },
    hotelId: { type: String, required: true },
    userId: { type: String, required: true },
    customerName: { type: String, required: true, maxlength: 120 },
    customerEmail: { type: String, required: true, maxlength: 255 },
    customerPhone: { type: String, required: true, maxlength: 32 },
    items: { type: [restaurantOrderItemSchema], required: true, validate: (items: unknown[]) => items.length > 0 },
    fulfillment: { type: String, enum: ["DINE_IN", "TAKEAWAY"], required: true },
    note: { type: String, default: "", maxlength: 1000 },
    staffNote: { type: String, default: "", maxlength: 1000 },
    total: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ["PAY_AT_RESTAURANT"], default: "PAY_AT_RESTAURANT" },
    paymentStatus: { type: String, enum: ["DUE", "PAID"], default: "DUE" },
    status: {
      type: String,
      enum: ["NEW", "ACCEPTED", "PREPARING", "READY", "COMPLETED", "REJECTED", "CANCELLED"],
      default: "NEW",
      index: true,
    },
  },
  { timestamps: true, versionKey: false },
);

restaurantOrderSchema.index({ userId: 1, createdAt: -1 });
restaurantOrderSchema.index({ hotelId: 1, status: 1, createdAt: -1 });
restaurantOrderSchema.index({ restaurantId: 1, status: 1, createdAt: -1 });

const tableReservationSchema = new mongoose.Schema(
  {
    restaurantId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    restaurantName: { type: String, required: true, maxlength: 160 },
    hotelId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, maxlength: 120 },
    customerEmail: { type: String, required: true, maxlength: 255 },
    customerPhone: { type: String, required: true, maxlength: 32 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    time: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    partySize: { type: Number, required: true, min: 1, max: 20 },
    note: { type: String, default: "", maxlength: 1000 },
    status: { type: String, enum: ["PENDING", "CONFIRMED", "DECLINED", "CANCELLED"], default: "PENDING", index: true },
    staffNote: { type: String, default: "", maxlength: 1000 },
  },
  { timestamps: true, versionKey: false },
);

tableReservationSchema.index({ userId: 1, createdAt: -1 });
tableReservationSchema.index({ restaurantId: 1, date: 1, time: 1, status: 1 });
tableReservationSchema.index({ hotelId: 1, status: 1, date: 1, time: 1 });

export const RestaurantModel = (restaurantDb.models.Restaurant ||
  restaurantDb.model("Restaurant", restaurantSchema)) as mongoose.Model<InferSchemaType<typeof restaurantSchema>>;
export const RestaurantReviewModel = (restaurantDb.models.RestaurantReview ||
  restaurantDb.model("RestaurantReview", restaurantReviewSchema)) as mongoose.Model<InferSchemaType<typeof restaurantReviewSchema>>;
export const RestaurantOrderModel = (restaurantDb.models.RestaurantOrder ||
  restaurantDb.model("RestaurantOrder", restaurantOrderSchema)) as mongoose.Model<InferSchemaType<typeof restaurantOrderSchema>>;
export const TableReservationModel = (restaurantDb.models.TableReservation ||
  restaurantDb.model("TableReservation", tableReservationSchema)) as mongoose.Model<InferSchemaType<typeof tableReservationSchema>>;
