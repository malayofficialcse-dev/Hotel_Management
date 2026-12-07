import mongoose from "mongoose";
import type { Request, Response } from "express";
import { uploadRestaurantImage } from "../../hotel/services/cloudinary.service.js";
import { RestaurantModel, RestaurantReviewModel } from "../models/restaurant.model.js";
import { isValidImageBuffer } from "../../shared/image-validation.js";

type AuthUser = { id: string; role?: string; hotelId?: string; name?: string; email?: string };

function currentUser(res: Response): AuthUser | undefined {
  return res.locals.authUser as AuthUser | undefined;
}

function isSystemAdmin(user: AuthUser) {
  return ["ADMIN", "SUPER_ADMIN"].includes(String(user.role || "").toUpperCase());
}

function restaurantScope(user: AuthUser, id: string) {
  if (isSystemAdmin(user)) return { _id: id };
  return user.hotelId ? { _id: id, hotelId: user.hotelId } : null;
}

function validMenuItems(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return value.length <= 200 && value.every((item) =>
    item && typeof item === "object" &&
    typeof item.name === "string" && item.name.trim().length > 0 && item.name.length <= 120 &&
    typeof item.category === "string" && item.category.trim().length > 0 && item.category.length <= 80 &&
    Number.isFinite(Number(item.price)) && Number(item.price) >= 0 &&
    (item.description === undefined || (typeof item.description === "string" && item.description.length <= 1000)) &&
    (item.image === undefined || (typeof item.image === "string" && item.image.length <= 2000)) &&
    (item.dietaryTags === undefined || (Array.isArray(item.dietaryTags) && item.dietaryTags.every((tag: unknown) => typeof tag === "string" && tag.length <= 40))) &&
    (item.isAvailable === undefined || typeof item.isAvailable === "boolean")
  );
}

function validRestaurant(data: Record<string, unknown>, partial = false): string | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "A restaurant object is required.";
  const stringFields: Record<string, number> = {
    name: 160, description: 3000, address: 500, phone: 32, openingHours: 500, priceRange: 80, image: 2000,
  };
  for (const [field, maxLength] of Object.entries(stringFields)) {
    if (partial && data[field] === undefined) continue;
    if (field === "name" && (typeof data[field] !== "string" || !String(data[field]).trim())) return "Restaurant name is required.";
    if (field !== "name" && data[field] === undefined) continue;
    if (typeof data[field] !== "string" || String(data[field]).length > maxLength) return `Invalid ${field}.`;
  }
  if (!partial && (typeof data.hotelId !== "string" || !data.hotelId.trim())) return "Hotel is required.";
  if (data.cuisine !== undefined && (!Array.isArray(data.cuisine) || data.cuisine.length > 20 ||
      data.cuisine.some((item: unknown) => typeof item !== "string" || item.trim().length > 50))) return "Cuisine must be a list of up to 20 labels.";
  if (data.isActive !== undefined && typeof data.isActive !== "boolean") return "Status must be active or inactive.";
  if (data.menuItems !== undefined && !validMenuItems(data.menuItems)) return "Menu items must have a name, category, valid non-negative price, and valid details.";
  return null;
}

export class RestaurantController {
  async uploadImage(req: Request, res: Response) {
    if (!req.file) return res.status(400).json({ message: "An image file is required." });
    if (!isValidImageBuffer(req.file.buffer)) {
      return res.status(400).json({ message: "Invalid image file signature. Upload a genuine JPEG, PNG, WebP, or AVIF image." });
    }
    try {
      return res.status(201).json(await uploadRestaurantImage(req.file));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Restaurant image upload failed.";
      const status = message.startsWith("CLOUDINARY_URL") ? 503 : 502;
      if (status === 502) console.error("[Operations Service] restaurant image upload failed", error);
      return res.status(status).json({ message });
    }
  }

  async listPublicForHotel(req: Request, res: Response) {
    const restaurants = await RestaurantModel.find({ hotelId: req.params.hotelId, isActive: true })
      .sort({ name: 1 }).lean();
    return res.json(restaurants);
  }

  async getPublic(req: Request, res: Response) {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    const restaurant = await RestaurantModel.findOne({ _id: req.params.id, isActive: true }).lean();
    return restaurant ? res.json(restaurant) : res.status(404).json({ message: "Restaurant not found." });
  }

  async listAdmin(req: Request, res: Response) {
    const hotelId = typeof req.query.hotelId === "string" ? req.query.hotelId : undefined;
    const restaurants = await RestaurantModel.find(hotelId ? { hotelId } : {})
      .sort({ hotelId: 1, name: 1 }).lean();
    return res.json(restaurants);
  }

  async create(req: Request, res: Response) {
    const error = validRestaurant(req.body);
    if (error) return res.status(400).json({ message: error });
    const user = currentUser(res);
    if (!user) return res.status(401).json({ message: "Authentication required." });
    if (!isSystemAdmin(user) && (!user.hotelId || String(req.body.hotelId).trim() !== user.hotelId)) {
      return res.status(403).json({ message: "You may only add restaurants to your assigned hotel." });
    }
    const restaurant = await RestaurantModel.create({
      hotelId: String(req.body.hotelId).trim(),
      name: String(req.body.name).trim(),
      description: req.body.description || "",
      cuisine: req.body.cuisine || [],
      address: req.body.address || "",
      phone: req.body.phone || "",
      openingHours: req.body.openingHours || "",
      priceRange: req.body.priceRange || "",
      image: req.body.image || "",
      isActive: req.body.isActive ?? true,
      menuItems: req.body.menuItems || [],
    });
    return res.status(201).json(restaurant);
  }

  async update(req: Request, res: Response) {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    const error = validRestaurant(req.body, true);
    if (error) return res.status(400).json({ message: error });
    const user = currentUser(res);
    if (!user) return res.status(401).json({ message: "Authentication required." });
    const scope = restaurantScope(user, req.params.id);
    if (!scope) return res.status(403).json({ message: "Hotel assignment required to manage restaurants." });
    const update = { ...req.body };
    delete update.hotelId;
    const restaurant = await RestaurantModel.findOneAndUpdate(
      scope,
      { $set: update },
      { new: true, runValidators: true },
    ).lean();
    return restaurant ? res.json(restaurant) : res.status(404).json({ message: "Restaurant not found." });
  }

  async deactivate(req: Request, res: Response) {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    const user = currentUser(res);
    if (!user) return res.status(401).json({ message: "Authentication required." });
    const scope = restaurantScope(user, req.params.id);
    if (!scope) return res.status(403).json({ message: "Hotel assignment required to manage restaurants." });
    const restaurant = await RestaurantModel.findOneAndUpdate(
      scope,
      { $set: { isActive: false } },
      { new: true },
    ).lean();
    return restaurant ? res.json({ success: true }) : res.status(404).json({ message: "Restaurant not found." });
  }

  async listAdminReviews(req: Request, res: Response) {
    const hotelId = typeof req.query.hotelId === "string" ? req.query.hotelId : undefined;
    const reviews = await RestaurantReviewModel.find(hotelId ? { hotelId } : {})
      .sort({ createdAt: -1 }).limit(200).lean();
    return res.json(reviews);
  }

  async listReviews(req: Request, res: Response) {
    const restaurantId = req.params.id;
    if (!mongoose.isValidObjectId(restaurantId)) return res.status(404).json({ message: "Restaurant not found." });
    const reviews = await RestaurantReviewModel.find({
      restaurantId, isApproved: true, isHidden: false,
    }).sort({ createdAt: -1 }).limit(50).lean();
    return res.json(reviews);
  }

  async reviewStats(req: Request, res: Response) {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    const reviews = await RestaurantReviewModel.find({
      restaurantId: req.params.id, isApproved: true, isHidden: false,
    }).select("rating").lean();
    const ratingDistribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const review of reviews) ratingDistribution[Math.round(review.rating)]++;
    const averageRating = reviews.length
      ? Number((reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length).toFixed(2))
      : 0;
    return res.json({ totalReviews: reviews.length, averageRating, ratingDistribution });
  }

  async createReview(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || String(user.role || "").toUpperCase() !== "CUSTOMER") {
      return res.status(403).json({ message: "Only signed-in customers can review restaurants." });
    }
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ message: "A restaurant review object is required." });
    }
    const { rating, title, comment } = req.body;
    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5 ||
        typeof comment !== "string" || !comment.trim() || comment.length > 3000 ||
        (title !== undefined && (typeof title !== "string" || title.length > 160))) {
      return res.status(400).json({ message: "Provide a rating from 1 to 5, a review up to 3,000 characters, and an optional title up to 160 characters." });
    }
    const restaurant = await RestaurantModel.findOne({ _id: req.params.id, isActive: true }).select("hotelId").lean();
    if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
    try {
      const review = await RestaurantReviewModel.create({
        restaurantId: restaurant._id,
        hotelId: restaurant.hotelId,
        userId: user.id,
        userName: String(user.name || user.email || "Guest").trim().slice(0, 120),
        rating: numericRating,
        title: typeof title === "string" ? title.trim() : "",
        comment: comment.trim(),
      });
      return res.status(201).json(review);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === 11000) {
        return res.status(409).json({ message: "You have already reviewed this restaurant." });
      }
      throw error;
    }
  }

  async moderateReview(req: Request, res: Response) {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    if (!mongoose.isValidObjectId(req.params.reviewId)) return res.status(404).json({ message: "Review not found." });
    const user = currentUser(res);
    if (!user) return res.status(401).json({ message: "Authentication required." });
    if (!isSystemAdmin(user) && !user.hotelId) {
      return res.status(403).json({ message: "Hotel assignment required to manage restaurant reviews." });
    }
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ message: "Review moderation details are required." });
    }
    const update: { isApproved?: boolean; isHidden?: boolean } = {};
    if (typeof req.body.isApproved === "boolean") update.isApproved = req.body.isApproved;
    if (typeof req.body.isHidden === "boolean") update.isHidden = req.body.isHidden;
    if (!Object.keys(update).length) return res.status(400).json({ message: "Set isApproved or isHidden." });
    const filter = isSystemAdmin(user)
      ? { _id: req.params.reviewId, restaurantId: req.params.id }
      : { _id: req.params.reviewId, restaurantId: req.params.id, hotelId: user.hotelId };
    const review = await RestaurantReviewModel.findOneAndUpdate(filter, { $set: update }, { new: true, runValidators: true }).lean();
    return review ? res.json(review) : res.status(404).json({ message: "Review not found." });
  }

  async deleteReview(req: Request, res: Response) {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    if (!mongoose.isValidObjectId(req.params.reviewId)) return res.status(404).json({ message: "Review not found." });
    const user = currentUser(res);
    if (!user) return res.status(401).json({ message: "Authentication required." });
    if (!isSystemAdmin(user) && !user.hotelId) {
      return res.status(403).json({ message: "Hotel assignment required to manage restaurant reviews." });
    }
    const filter = isSystemAdmin(user)
      ? { _id: req.params.reviewId, restaurantId: req.params.id }
      : { _id: req.params.reviewId, restaurantId: req.params.id, hotelId: user.hotelId };
    const review = await RestaurantReviewModel.findOneAndDelete(filter);
    return review ? res.json({ success: true }) : res.status(404).json({ message: "Review not found." });
  }
}
