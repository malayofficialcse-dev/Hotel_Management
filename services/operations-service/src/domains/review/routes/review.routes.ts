import { Router, type Request } from "express";
import axios from "axios";
import { ReviewModel } from "../models/review.model.js";
import { reviewAuth, type ReviewRequest } from "../middleware/auth.middleware.js";

export const reviewRoutes = Router();
reviewRoutes.get("/health", (_req, res) => res.json({ status: "UP", service: "operations-service", domain: "reviews" }));
reviewRoutes.get("/hotel/:hotelId", async (req, res, next) => { try { res.json(await ReviewModel.find({ hotelId: req.params.hotelId, isApproved: true, isHidden: false }).sort({ createdAt: -1 }).limit(50)); } catch (e) { next(e); } });
reviewRoutes.get("/hotel/:hotelId/stats", async (req, res, next) => { try { const rows = await ReviewModel.find({ hotelId: req.params.hotelId, isApproved: true, isHidden: false }).lean(); const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; rows.forEach(r => dist[Math.round(r.rating)]++); const avg = (field: string) => rows.length ? Number((rows.reduce((s, r) => s + (Number((r.ratingsBreakdown as any)?.[field]) || 0), 0) / rows.length).toFixed(2)) : 0; res.json({ totalReviews: rows.length, averageRating: rows.length ? Number((rows.reduce((s, r) => s + r.rating, 0) / rows.length).toFixed(2)) : 0, breakdown: { cleanliness: avg("cleanliness"), comfort: avg("comfort"), location: avg("location"), service: avg("service"), valueForMoney: avg("valueForMoney") }, ratingDistribution: dist }); } catch (e) { next(e); } });
reviewRoutes.get("/admin", reviewAuth, async (req: Request, res, next) => { const user = (req as ReviewRequest).user; if (user?.role === "CUSTOMER") return res.status(403).json({ message: "Staff or administrator access required" }); try { res.json(await ReviewModel.find().sort({ createdAt: -1 })); } catch (e) { next(e); } });
reviewRoutes.post("/", reviewAuth, async (req: Request, res, next) => {
  try {
    const user = (req as ReviewRequest).user;
    const { hotelId, userName, comment, rating, bookingCode } = req.body;
    const numericRating = Number(rating);
    if (
      typeof hotelId !== "string" || !hotelId.trim() ||
      typeof userName !== "string" || !userName.trim() ||
      typeof comment !== "string" || !comment.trim() || comment.length > 5000 ||
      !Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5
    ) {
      return res.status(400).json({ message: "hotelId, userName, comment, and a rating from 1 to 5 are required" });
    }

    let verifiedBooking = false;
    if (typeof bookingCode === "string" && bookingCode.trim()) {
      if (await ReviewModel.exists({ bookingCode: bookingCode.trim() })) {
        return res.status(409).json({ message: "A review for this booking already exists." });
      }
      try {
        const authHeader = req.header("authorization");
        const bookingResp = await axios.get(
          `${process.env.BOOKING_SERVICE_URL || "http://localhost:8005"}/api/v1/bookings/code/${encodeURIComponent(bookingCode.trim())}`,
          {
            headers: authHeader ? { Authorization: authHeader } : undefined,
            timeout: 4000,
          }
        );
        const booking = bookingResp.data?.data;
        if (booking && booking.hotel_id === hotelId.trim() && (!booking.user_id || booking.user_id === user?.id)) {
          verifiedBooking = true;
        }
      } catch {
        /* Keep the review unverified when booking lookup fails or does not belong to this guest/hotel. */
      }
    }

    const review = await ReviewModel.create({
      hotelId: hotelId.trim(),
      userId: user!.id,
      userName: userName.trim().slice(0, 120),
      comment: comment.trim(),
      rating: numericRating,
      bookingCode: typeof bookingCode === "string" ? bookingCode.trim() : undefined,
      verifiedBooking,
      isApproved: false,
      isHidden: false,
    });
    res.status(201).json(review);
  } catch (e) {
    next(e);
  }
});
reviewRoutes.post("/:id/helpful", async (req, res, next) => { try { const review = await ReviewModel.findByIdAndUpdate(req.params.id, { $inc: { helpfulCount: 1 } }, { new: true }); if (!review) return res.status(404).json({ message: "Review not found" }); res.json(review); } catch (e) { next(e); } });
