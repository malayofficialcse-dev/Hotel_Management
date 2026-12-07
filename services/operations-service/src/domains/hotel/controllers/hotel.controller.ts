import type { Request, Response } from "express";
import { HotelService } from "../services/hotel.service.js";
import { uploadHotelImage } from "../services/cloudinary.service.js";

const service = new HotelService();

function isValidImageBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 12) return false;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp = buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  const isAvif = buffer.subarray(4, 8).toString("ascii") === "ftyp" &&
    (buffer.subarray(8, 12).toString("ascii") === "avif" || buffer.subarray(8, 12).toString("ascii") === "avis");
  return isJpeg || isPng || isWebp || isAvif;
}

function optionalNumber(value: unknown, name: string) {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${name} must be a number`);
  return parsed;
}

export class HotelController {
  async uploadImage(req: Request, res: Response) {
    if (!req.file) return res.status(400).json({ message: "An image file is required." });
    if (!isValidImageBuffer(req.file.buffer)) {
      return res.status(400).json({ message: "Invalid image file signature. Upload a genuine JPEG, PNG, WebP, or AVIF image." });
    }
    try {
      return res.status(201).json(await uploadHotelImage(req.file));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Cloudinary image upload failed.";
      const status = message.startsWith("CLOUDINARY_URL") ? 503 : 502;
      if (status === 502) console.error("[Hotel Service] Cloudinary upload failed", error);
      return res.status(status).json({ message });
    }
  }

  async list(req: Request, res: Response) {
    try {
      const data = await service.list({
        city: typeof req.query.city === "string" ? req.query.city : undefined,
        category: typeof req.query.category === "string" ? req.query.category : undefined,
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        minPrice: optionalNumber(req.query.minPrice, "minPrice"),
        maxPrice: optionalNumber(req.query.maxPrice, "maxPrice"),
        includeInactive: req.query.includeInactive === "true",
        hotelId: typeof req.query.hotelId === "string" ? req.query.hotelId : undefined,
      });
      return res.json(data);
    } catch (error) {
      return res.status(400).json({ message: error instanceof Error ? error.message : "Invalid filters" });
    }
  }

  async get(req: Request, res: Response) {
    const hotel = await service.get(req.params.identifier);
    if (!hotel) return res.status(404).json({ message: "Hotel not found" });
    return res.json(hotel);
  }

  async create(req: Request, res: Response) {
    try {
      return res.status(201).json(await service.create(req.body));
    } catch (error) {
      return res.status(400).json({ message: error instanceof Error ? error.message : "Invalid hotel" });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const user = res.locals.authUser as { role?: string; hotelId?: string } | undefined;
      if (String(user?.role || "").toUpperCase() === "HOTEL_HEAD") {
        const assignedHotelId = user?.hotelId;
        const existingHotel = await service.get(req.params.identifier);
        if (!existingHotel) return res.status(404).json({ message: "Hotel not found" });
        if (!assignedHotelId || (String(existingHotel._id) !== assignedHotelId && existingHotel.slug !== assignedHotelId)) {
          return res.status(403).json({ message: "You may only manage your assigned hotel" });
        }
      }
      const hotel = await service.update(req.params.identifier, req.body);
      if (!hotel) return res.status(404).json({ message: "Hotel not found" });
      return res.json(hotel);
    } catch (error) {
      return res.status(400).json({ message: error instanceof Error ? error.message : "Invalid hotel" });
    }
  }

  async delete(req: Request, res: Response) {
    const hotel = await service.delete(req.params.identifier);
    if (!hotel) return res.status(404).json({ message: "Hotel not found" });
    return res.status(204).end();
  }
}
