import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { uploadRestaurantImage } from "../../hotel/services/cloudinary.service.js";
import {
  RestaurantModel,
  RestaurantOrderModel,
  RestaurantReviewModel,
  TableReservationModel,
} from "../models/restaurant.model.js";
import { isValidImageBuffer } from "../../shared/image-validation.js";

type AuthUser = { id: string; role?: string; hotelId?: string; name?: string; email?: string; phone?: string; avatarUrl?: string };

type OrderStatus = "NEW" | "ACCEPTED" | "PREPARING" | "READY" | "COMPLETED" | "REJECTED" | "CANCELLED";
type ReservationStatus = "PENDING" | "CONFIRMED" | "DECLINED" | "CANCELLED";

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

function validPhone(value: unknown): value is string {
  return typeof value === "string" && /^[+()\d\s.-]{7,32}$/.test(value.trim());
}

function isCustomer(user: AuthUser) {
  return String(user.role || "").toUpperCase() === "CUSTOMER";
}

function transactionScope(user: AuthUser) {
  if (isSystemAdmin(user)) return {};
  return user.hotelId ? { hotelId: user.hotelId } : null;
}

function toLocalReservationInstant(date: string, time: string) {
  return new Date(`${date}T${time}:00+05:30`);
}

const orderTransitions: Partial<Record<OrderStatus, OrderStatus[]>> = {
  NEW: ["ACCEPTED", "REJECTED"],
  ACCEPTED: ["PREPARING"],
  PREPARING: ["READY"],
  READY: ["COMPLETED"],
};

const reservationTransitions: Partial<Record<ReservationStatus, ReservationStatus[]>> = {
  PENDING: ["CONFIRMED", "DECLINED"],
  CONFIRMED: ["CANCELLED"],
};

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

  async listPublic(_req: Request, res: Response) {
    const restaurants = await RestaurantModel.find({ isActive: true })
      .sort({ hotelId: 1, name: 1 }).lean();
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
        (comment !== undefined && (typeof comment !== "string" || comment.length > 3000)) ||
        (title !== undefined && (typeof title !== "string" || title.length > 160))) {
      return res.status(400).json({ message: "Provide a rating from 1 to 5, optional review text up to 3,000 characters, and an optional title up to 160 characters." });
    }
    const restaurant = await RestaurantModel.findOne({ _id: req.params.id, isActive: true }).select("hotelId").lean();
    if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
    try {
      const review = await RestaurantReviewModel.create({
        restaurantId: restaurant._id,
        hotelId: restaurant.hotelId,
        userId: user.id,
        userName: String(user.name || user.email || "Guest").trim().slice(0, 120),
        avatarUrl: typeof user.avatarUrl === "string" && /^https?:\/\//i.test(user.avatarUrl.trim())
          ? user.avatarUrl.trim().slice(0, 2048)
          : "",
        rating: numericRating,
        title: typeof title === "string" ? title.trim() : "",
        comment: typeof comment === "string" ? comment.trim() : "",
        isApproved: true,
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

  async createOrder(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || !isCustomer(user)) return res.status(403).json({ message: "Sign in with a customer account to place an order." });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        !["DINE_IN", "TAKEAWAY"].includes(String(body.fulfillment)) ||
        !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30 ||
        (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 1000)) ||
        !validPhone(body.phone ?? user.phone)) {
      return res.status(400).json({ message: "Choose dine-in or takeaway, add 1–30 menu items, and provide a valid contact phone number." });
    }

    const requestedItems: { menuItemId: string; quantity: number }[] = [];
    const seenItems = new Set<string>();
    for (const rawItem of body.items) {
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
        return res.status(400).json({ message: "Each order item must include a menu item and quantity." });
      }
      const item = rawItem as Record<string, unknown>;
      const menuItemId = typeof item.menuItemId === "string" ? item.menuItemId : "";
      const quantity = Number(item.quantity);
      if (!mongoose.isValidObjectId(menuItemId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 ||
          seenItems.has(menuItemId)) {
        return res.status(400).json({ message: "Order items must be unique menu items with a quantity from 1 to 20." });
      }
      seenItems.add(menuItemId);
      requestedItems.push({ menuItemId, quantity });
    }

    const restaurant = await RestaurantModel.findOne({ _id: req.params.id, isActive: true }).lean();
    if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
    const orderItems = requestedItems.map((requested) => {
      const menuItem = restaurant.menuItems.find((item) => String(item._id).toLowerCase() === requested.menuItemId.toLowerCase());
      if (!menuItem || !menuItem.isAvailable) return null;
      const price = Number(menuItem.price);
      return {
        menuItemId: menuItem._id,
        name: menuItem.name,
        price,
        quantity: requested.quantity,
        lineTotal: Math.round(price * requested.quantity * 100) / 100,
      };
    });
    if (orderItems.some((item) => item === null)) {
      return res.status(400).json({ message: "One or more selected dishes are no longer available. Refresh the menu and try again." });
    }
    const items = orderItems.filter((item): item is NonNullable<typeof item> => item !== null);
    const total = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const order = await RestaurantOrderModel.create({
      orderNumber: `FO-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`,
      restaurantId: restaurant._id,
      restaurantName: restaurant.name,
      hotelId: restaurant.hotelId,
      userId: user.id,
      customerName: String(user.name || user.email || "Guest").trim().slice(0, 120),
      customerEmail: String(user.email || "").trim().slice(0, 255),
      customerPhone: String(body.phone ?? user.phone).trim(),
      items,
      fulfillment: body.fulfillment,
      note: typeof body.note === "string" ? body.note.trim() : "",
      total,
      paymentMethod: "PAY_AT_RESTAURANT",
      paymentStatus: "DUE",
      status: "NEW",
    });
    return res.status(201).json(order);
  }

  async getMyOrders(_req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || !isCustomer(user)) return res.status(403).json({ message: "Customer account required." });
    const orders = await RestaurantOrderModel.find({ userId: user.id }).sort({ createdAt: -1 }).limit(100).lean();
    return res.json(orders);
  }

  async updateMyOrder(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || !isCustomer(user)) return res.status(403).json({ message: "Customer account required." });
    if (!mongoose.isValidObjectId(req.params.orderId)) return res.status(404).json({ message: "Order not found." });
    const body = req.body as Record<string, unknown> | undefined;
    const allowedFields = ["items", "fulfillment", "phone", "note"];
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        !Object.keys(body).some((field) => allowedFields.includes(field))) {
      return res.status(400).json({ message: "Provide at least one valid order field to update." });
    }
    if (body.fulfillment !== undefined && !["DINE_IN", "TAKEAWAY"].includes(String(body.fulfillment))) {
      return res.status(400).json({ message: "Choose dine-in or takeaway." });
    }
    if (body.phone !== undefined && !validPhone(body.phone)) {
      return res.status(400).json({ message: "Provide a valid contact phone number." });
    }
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 1000)) {
      return res.status(400).json({ message: "Order note must be 1,000 characters or fewer." });
    }
    const existing = await RestaurantOrderModel.findOne({
      _id: req.params.orderId,
      userId: user.id,
      status: "NEW",
      paymentStatus: "DUE",
    }).lean();
    if (!existing) {
      return res.status(409).json({ message: "Only your new, unpaid orders can be edited." });
    }

    const update: Record<string, unknown> = {};
    if (body.fulfillment !== undefined) update.fulfillment = body.fulfillment;
    if (body.phone !== undefined) update.customerPhone = body.phone.trim();
    if (body.note !== undefined) update.note = body.note.trim();

    if (body.items !== undefined) {
      if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) {
        return res.status(400).json({ message: "An order must contain between 1 and 30 menu items." });
      }
      const requestedItems: { menuItemId: string; quantity: number }[] = [];
      const seenItems = new Set<string>();
      for (const rawItem of body.items) {
        if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
          return res.status(400).json({ message: "Each order item must include a menu item and quantity." });
        }
        const item = rawItem as Record<string, unknown>;
        const menuItemId = typeof item.menuItemId === "string" ? item.menuItemId : "";
        const quantity = Number(item.quantity);
        const normalizedId = menuItemId.toLowerCase();
        if (!mongoose.isValidObjectId(menuItemId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 ||
            seenItems.has(normalizedId)) {
          return res.status(400).json({ message: "Order items must be unique menu items with a quantity from 1 to 20." });
        }
        seenItems.add(normalizedId);
        requestedItems.push({ menuItemId, quantity });
      }

      const restaurant = await RestaurantModel.findOne({
        _id: existing.restaurantId,
        isActive: true,
      }).lean();
      if (!restaurant) {
        return res.status(409).json({ message: "This restaurant is no longer accepting order changes." });
      }
      const orderItems = requestedItems.map((requested) => {
        const menuItem = restaurant.menuItems.find((item) => String(item._id).toLowerCase() === requested.menuItemId.toLowerCase());
        if (!menuItem || !menuItem.isAvailable) return null;
        const price = Number(menuItem.price);
        return {
          menuItemId: menuItem._id,
          name: menuItem.name,
          price,
          quantity: requested.quantity,
          lineTotal: Math.round(price * requested.quantity * 100) / 100,
        };
      });
      if (orderItems.some((item) => item === null)) {
        return res.status(400).json({ message: "One or more selected dishes are no longer available. Refresh the menu and try again." });
      }
      const items = orderItems.filter((item): item is NonNullable<typeof item> => item !== null);
      update.items = items;
      update.total = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    }

    const order = await RestaurantOrderModel.findOneAndUpdate(
      { _id: req.params.orderId, userId: user.id, status: "NEW", paymentStatus: "DUE" },
      { $set: update },
      { new: true, runValidators: true },
    ).lean();
    return order
      ? res.json(order)
      : res.status(409).json({ message: "This order is no longer editable. Refresh your dining history." });
  }

  async cancelMyOrder(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || !isCustomer(user)) return res.status(403).json({ message: "Customer account required." });
    if (!mongoose.isValidObjectId(req.params.orderId)) return res.status(404).json({ message: "Order not found." });
    const order = await RestaurantOrderModel.findOneAndUpdate(
      { _id: req.params.orderId, userId: user.id, status: "NEW", paymentStatus: "DUE" },
      { $set: { status: "CANCELLED" } },
      { new: true, runValidators: true },
    ).lean();
    return order
      ? res.json(order)
      : res.status(409).json({ message: "Only a new, unpaid order can be cancelled. Contact the restaurant if it has already been accepted or paid." });
  }

  async listAdminOrders(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user) return res.status(401).json({ message: "Authentication required." });
    const scope = transactionScope(user);
    if (!scope) return res.status(403).json({ message: "Hotel assignment required to view restaurant orders." });
    const orders = await RestaurantOrderModel.find(scope).sort({ createdAt: -1 }).limit(200).lean();
    return res.json(orders);
  }

  async updateOrderStatus(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || isCustomer(user)) return res.status(403).json({ message: "Staff access required." });
    if (!mongoose.isValidObjectId(req.params.orderId)) return res.status(404).json({ message: "Order not found." });
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ message: "Order status update is required." });
    }
    const status = String(req.body.status || "").toUpperCase() as OrderStatus;
    if (!Object.prototype.hasOwnProperty.call(orderTransitions, status) &&
        !Object.values(orderTransitions).some((statuses) => statuses?.includes(status))) {
      return res.status(400).json({ message: "Invalid order status." });
    }
    if (req.body.staffNote !== undefined && (typeof req.body.staffNote !== "string" || req.body.staffNote.length > 1000)) {
      return res.status(400).json({ message: "Staff note must be 1,000 characters or fewer." });
    }
    const scope = transactionScope(user);
    if (!scope) return res.status(403).json({ message: "Hotel assignment required to manage restaurant orders." });
    const existing = await RestaurantOrderModel.findOne({ _id: req.params.orderId, ...scope }).select("status").lean();
    if (!existing) return res.status(404).json({ message: "Order not found." });
    if (!orderTransitions[existing.status as OrderStatus]?.includes(status)) {
      return res.status(409).json({ message: `Order cannot move from ${existing.status} to ${status}.` });
    }
    const update: Record<string, unknown> = { status };
    if (typeof req.body.staffNote === "string") update.staffNote = req.body.staffNote.trim();
    const order = await RestaurantOrderModel.findOneAndUpdate(
      { _id: req.params.orderId, status: existing.status, ...scope },
      { $set: update },
      { new: true, runValidators: true },
    ).lean();
    return order ? res.json(order) : res.status(409).json({ message: "Order changed while it was being updated. Refresh and try again." });
  }

  async markOrderPaid(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || isCustomer(user)) return res.status(403).json({ message: "Staff access required." });
    if (!mongoose.isValidObjectId(req.params.orderId)) return res.status(404).json({ message: "Order not found." });
    const scope = transactionScope(user);
    if (!scope) return res.status(403).json({ message: "Hotel assignment required to manage restaurant orders." });
    const order = await RestaurantOrderModel.findOneAndUpdate(
      {
        _id: req.params.orderId,
        ...scope,
        paymentStatus: "DUE",
        status: { $nin: ["REJECTED", "CANCELLED"] },
      },
      { $set: { paymentStatus: "PAID" } },
      { new: true, runValidators: true },
    ).lean();
    if (order) return res.json(order);
    const existing = await RestaurantOrderModel.findOne({ _id: req.params.orderId, ...scope })
      .select("paymentStatus status").lean();
    if (!existing) return res.status(404).json({ message: "Order not found." });
    return res.status(409).json({ message: "Only an unpaid active order can be marked as paid." });
  }

  async createTableReservation(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || !isCustomer(user)) return res.status(403).json({ message: "Sign in with a customer account to request a table." });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Restaurant not found." });
    const body = req.body as Record<string, unknown> | undefined;
    const date = typeof body?.date === "string" ? body.date : "";
    const time = typeof body?.time === "string" ? body.time : "";
    const partySize = Number(body?.partySize);
    const phone = body?.phone ?? user.phone;
    const note = body?.note;
    const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const dateIsValid = Boolean(dateParts && new Date(Date.UTC(
      Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]),
    )).toISOString().slice(0, 10) === date);
    if (!dateIsValid || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
        toLocalReservationInstant(date, time).getTime() <= Date.now() ||
        !Number.isInteger(partySize) || partySize < 1 || partySize > 20 ||
        !validPhone(phone) ||
        (note !== undefined && (typeof note !== "string" || note.length > 1000))) {
      return res.status(400).json({ message: "Choose a future date and time, a party size from 1 to 20, and provide a valid contact phone number." });
    }
    const restaurant = await RestaurantModel.findOne({ _id: req.params.id, isActive: true }).select("hotelId").lean();
    if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
    const reservation = await TableReservationModel.create({
      restaurantId: restaurant._id,
      restaurantName: restaurant.name,
      hotelId: restaurant.hotelId,
      userId: user.id,
      customerName: String(user.name || user.email || "Guest").trim().slice(0, 120),
      customerEmail: String(user.email || "").trim().slice(0, 255),
      customerPhone: String(phone).trim(),
      date,
      time,
      partySize,
      note: typeof note === "string" ? note.trim() : "",
      status: "PENDING",
    });
    return res.status(201).json(reservation);
  }

  async getMyTableReservations(_req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || !isCustomer(user)) return res.status(403).json({ message: "Customer account required." });
    const reservations = await TableReservationModel.find({ userId: user.id }).sort({ date: -1, time: -1 }).limit(100).lean();
    return res.json(reservations);
  }

  async cancelMyTableReservation(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || !isCustomer(user)) return res.status(403).json({ message: "Customer account required." });
    if (!mongoose.isValidObjectId(req.params.reservationId)) return res.status(404).json({ message: "Table request not found." });
    const reservation = await TableReservationModel.findOne({ _id: req.params.reservationId, userId: user.id })
      .select("date time status").lean();
    if (!reservation || !["PENDING", "CONFIRMED"].includes(reservation.status) ||
        toLocalReservationInstant(reservation.date, reservation.time).getTime() <= Date.now()) {
      return res.status(409).json({ message: "This table request can no longer be cancelled online." });
    }
    const updated = await TableReservationModel.findOneAndUpdate(
      { _id: req.params.reservationId, userId: user.id, status: reservation.status },
      { $set: { status: "CANCELLED" } },
      { new: true, runValidators: true },
    ).lean();
    return updated ? res.json(updated) : res.status(409).json({ message: "Table request changed while it was being cancelled." });
  }

  async listAdminTableReservations(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user) return res.status(401).json({ message: "Authentication required." });
    const scope = transactionScope(user);
    if (!scope) return res.status(403).json({ message: "Hotel assignment required to view table requests." });
    const reservations = await TableReservationModel.find(scope).sort({ date: 1, time: 1 }).limit(200).lean();
    return res.json(reservations);
  }

  async updateTableReservationStatus(req: Request, res: Response) {
    const user = currentUser(res);
    if (!user || isCustomer(user)) return res.status(403).json({ message: "Staff access required." });
    if (!mongoose.isValidObjectId(req.params.reservationId)) return res.status(404).json({ message: "Table request not found." });
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ message: "Reservation status update is required." });
    }
    const status = String(req.body.status || "").toUpperCase() as ReservationStatus;
    if (!Object.values(reservationTransitions).some((statuses) => statuses?.includes(status))) {
      return res.status(400).json({ message: "Invalid reservation status." });
    }
    if (req.body.staffNote !== undefined && (typeof req.body.staffNote !== "string" || req.body.staffNote.length > 1000)) {
      return res.status(400).json({ message: "Staff note must be 1,000 characters or fewer." });
    }
    const scope = transactionScope(user);
    if (!scope) return res.status(403).json({ message: "Hotel assignment required to manage table requests." });
    const existing = await TableReservationModel.findOne({ _id: req.params.reservationId, ...scope }).select("status").lean();
    if (!existing) return res.status(404).json({ message: "Table request not found." });
    if (!reservationTransitions[existing.status as ReservationStatus]?.includes(status)) {
      return res.status(409).json({ message: `Table request cannot move from ${existing.status} to ${status}.` });
    }
    const update: Record<string, unknown> = { status };
    if (typeof req.body.staffNote === "string") update.staffNote = req.body.staffNote.trim();
    const reservation = await TableReservationModel.findOneAndUpdate(
      { _id: req.params.reservationId, status: existing.status, ...scope },
      { $set: update },
      { new: true, runValidators: true },
    ).lean();
    return reservation
      ? res.json(reservation)
      : res.status(409).json({ message: "Table request changed while it was being updated. Refresh and try again." });
  }
}
