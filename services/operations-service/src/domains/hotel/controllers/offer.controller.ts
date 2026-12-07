import type { Request, Response } from "express";
import { OfferService } from "../services/offer.service.js";

const service = new OfferService();

export class OfferController {
  async list(req: Request, res: Response) {
    const hotelId = typeof req.query.hotelId === "string" ? req.query.hotelId : undefined;
    const rows = await service.list(req.query.includeInactive === "true", hotelId);
    return res.json(rows);
  }

  async create(req: Request, res: Response) {
    try {
      return res.status(201).json(await service.create(req.body));
    } catch (error) {
      return res.status(400).json({ message: error instanceof Error ? error.message : "Invalid offer" });
    }
  }

  async deactivate(req: Request, res: Response) {
    const user = res.locals.authUser as { role?: string; hotelId?: string } | undefined;
    const hotelId = ["ADMIN", "SUPER_ADMIN"].includes(String(user?.role || "").toUpperCase())
      ? undefined
      : user?.hotelId;
    const offer = await service.deactivate(req.params.id, hotelId);
    if (!offer) return res.status(404).json({ message: "Offer not found" });
    return res.json(offer);
  }
}
