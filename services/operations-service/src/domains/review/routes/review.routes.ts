import { Router, type Request, type Response, type NextFunction } from "express";
import axios from "axios";
import { ReviewModel } from "../models/review.model.js";
import { reviewAuth, type ReviewRequest } from "../middleware/auth.middleware.js";

export const reviewRoutes = Router();

function requireStaff(req: Request, res: Response, next: NextFunction) {
  const user = (req as ReviewRequest).user;
  if (!user || user.role === "CUSTOMER") return res.status(403).json({ message: "Staff or administrator access required" });
  next();
}

reviewRoutes.get("/health", (_req, res) => res.json({ status: "UP", service: "operations-service", domain: "reviews" }));

reviewRoutes.get("/hotel/:hotelId", async (req, res, next) => {
  try {
    const reviews = await ReviewModel.find({ hotelId: req.params.hotelId, isApproved: true, isHidden: false })
      .sort({ createdAt: -1 }).limit(50).lean();
    res.json(reviews);
  } catch (error) { next(error); }
});

reviewRoutes.get("/hotel/:hotelId/stats", async (req, res, next) => {
  try {
    const rows = await ReviewModel.find({ hotelId: req.params.hotelId, isApproved: true, isHidden: false }).lean();
    const ratingDistribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    rows.forEach((review) => { ratingDistribution[Math.round(review.rating)]++; });
    const averageRating = rows.length ? Number((rows.reduce((sum, review) => sum + review.rating, 0) / rows.length).toFixed(2)) : 0;
    res.json({ totalReviews: rows.length, averageRating, ratingDistribution });
  } catch (error) { next(error); }
});

reviewRoutes.get("/mine", reviewAuth, async (req, res, next) => {
  try {
    const user = (req as ReviewRequest).user!;
    const query: { userId: string; bookingCode?: string } = { userId: user.id };
    if (typeof req.query.bookingCode === "string") query.bookingCode = req.query.bookingCode;
    const reviews = await ReviewModel.find(query).sort({ createdAt: -1 }).lean();
    if (req.query.bookingCode) return res.json({ data: reviews[0] || null });
    res.json(reviews);
  } catch (error) { next(error); }
});

reviewRoutes.get("/admin", reviewAuth, requireStaff, async (_req, res, next) => {
  try {
    const user = (_req as ReviewRequest).user!;
    const isSystemAdmin = ["ADMIN", "SUPER_ADMIN"].includes(String(user.role || "").toUpperCase());
    if (!isSystemAdmin && !user.hotelId) {
      return res.status(403).json({ message: "Hotel assignment required to view reviews." });
    }
    const query = isSystemAdmin ? {} : { hotelId: user.hotelId };
    res.json(await ReviewModel.find(query).sort({ createdAt: -1 }).lean());
  }
  catch (error) { next(error); }
});

reviewRoutes.post("/", reviewAuth, async (req: Request, res, next) => {
  try {
    const user = (req as ReviewRequest).user!;
    const { hotelId, comment, title, rating, bookingCode } = req.body;
    const numericRating = Number(rating);
    if (typeof hotelId !== "string" || !hotelId.trim() || typeof bookingCode !== "string" || !bookingCode.trim() ||
        typeof comment !== "string" || !comment.trim() || comment.trim().length > 5000 ||
        (title !== undefined && (typeof title !== "string" || title.length > 160)) ||
        !Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ message: "A booking, a rating from 1 to 5, and a review up to 5,000 characters are required." });
    }

    const normalizedCode = bookingCode.trim();
    if (await ReviewModel.exists({ bookingCode: normalizedCode })) {
      return res.status(409).json({ message: "A review for this booking already exists." });
    }

    let booking: any;
    try {
      const response = await axios.get(
        `${(process.env.BOOKING_SERVICE_URL || "http://localhost:8005").replace(/\/$/, "")}/api/v1/bookings/code/${encodeURIComponent(normalizedCode)}`,
        { headers: { Authorization: req.header("authorization") || "" }, timeout: 4000 },
      );
      booking = response.data?.data;
    } catch {
      return res.status(400).json({ message: "We could not verify this booking. Please try again from your completed bookings." });
    }

    const eligibleStatuses = ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "COMPLETED"];
    const stayEnded = new Date(booking?.check_out_date).getTime() <= Date.now();
    if (!booking || booking.hotel_id !== hotelId.trim() || booking.user_id !== user.id ||
        !eligibleStatuses.includes(String(booking.status).toUpperCase()) || !stayEnded) {
      return res.status(403).json({ message: "Reviews can only be submitted by the guest who completed this stay." });
    }

    const review = await ReviewModel.create({
      hotelId: hotelId.trim(), userId: user.id,
      userName: String(booking.guest_first_name || "Guest") + (booking.guest_last_name ? ` ${booking.guest_last_name}` : ""),
      title: typeof title === "string" ? title.trim().slice(0, 160) : undefined,
      comment: comment.trim(), rating: numericRating, bookingCode: normalizedCode,
      verifiedBooking: true, isApproved: false, isHidden: false,
    });
    res.status(201).json(review);
  } catch (error) { next(error); }
});

reviewRoutes.patch("/:id", reviewAuth, requireStaff, async (req, res, next) => {
  try {
    const update: { isApproved?: boolean; isHidden?: boolean } = {};
    if (typeof req.body.isApproved === "boolean") update.isApproved = req.body.isApproved;
    if (typeof req.body.isHidden === "boolean") update.isHidden = req.body.isHidden;
    if (!Object.keys(update).length) return res.status(400).json({ message: "Set isApproved or isHidden." });
    const user = (req as ReviewRequest).user!;
    const isSystemAdmin = ["ADMIN", "SUPER_ADMIN"].includes(String(user.role || "").toUpperCase());
    if (!isSystemAdmin && !user.hotelId) {
      return res.status(403).json({ message: "Hotel assignment required to manage reviews." });
    }
    const query = isSystemAdmin ? { _id: req.params.id } : { _id: req.params.id, hotelId: user.hotelId };
    const review = await ReviewModel.findOneAndUpdate(query, { $set: update }, { new: true, runValidators: true });
    if (!review) return res.status(404).json({ message: "Review not found." });
    res.json(review);
  } catch (error) { next(error); }
});

reviewRoutes.delete("/:id", reviewAuth, requireStaff, async (req, res, next) => {
  try {
    const user = (req as ReviewRequest).user!;
    const isSystemAdmin = ["ADMIN", "SUPER_ADMIN"].includes(String(user.role || "").toUpperCase());
    if (!isSystemAdmin && !user.hotelId) {
      return res.status(403).json({ message: "Hotel assignment required to manage reviews." });
    }
    const query = isSystemAdmin ? { _id: req.params.id } : { _id: req.params.id, hotelId: user.hotelId };
    const review = await ReviewModel.findOneAndDelete(query);
    if (!review) return res.status(404).json({ message: "Review not found." });
    res.json({ success: true });
  } catch (error) { next(error); }
});

reviewRoutes.post("/:id/helpful", async (req, res, next) => {
  try {
    const review = await ReviewModel.findOneAndUpdate(
      { _id: req.params.id, isApproved: true, isHidden: false },
      { $inc: { helpfulCount: 1 } }, { new: true },
    );
    if (!review) return res.status(404).json({ message: "Review not found." });
    res.json(review);
  } catch (error) { next(error); }
});
