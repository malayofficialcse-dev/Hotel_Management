import mongoose from "mongoose";
import { OfferModel } from "../models/offer.model.js";

export class OfferRepository {
  list(includeInactive: boolean, hotelId?: string) {
    const query: Record<string, unknown> = includeInactive ? {} : { isActive: true };
    if (hotelId) {
      query.$or = [{ hotelIds: { $size: 0 } }, { hotelIds: { $exists: false } }, { hotelIds: hotelId }];
    }
    return OfferModel.find(query).sort({ createdAt: -1 }).lean();
  }

  create(data: Record<string, unknown>) {
    return OfferModel.create(data);
  }

  deactivate(id: string, hotelId?: string) {
    if (!mongoose.isValidObjectId(id)) return null;
    const query = hotelId ? { _id: id, hotelIds: hotelId } : { _id: id };
    return OfferModel.findOneAndUpdate(query, { isActive: false }, { new: true, runValidators: true }).lean();
  }
}
