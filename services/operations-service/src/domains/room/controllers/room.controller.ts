import type { Request, Response } from "express";
import { RoomService } from "../services/room.service.js";
import { uploadRoomImage } from "../services/cloudinary.service.js";

const service = new RoomService();

function isValidImageBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 12) return false;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp = buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  const isAvif = buffer.subarray(4, 8).toString("ascii") === "ftyp" &&
    (buffer.subarray(8, 12).toString("ascii") === "avif" || buffer.subarray(8, 12).toString("ascii") === "avis");
  return isJpeg || isPng || isWebp || isAvif;
}

function dependencyStatus(error: unknown) {
  if (error instanceof Error && error.message === "Hotel not found") return 404;
  if (typeof error !== "object" || error === null || !("code" in error)) return 400;
  const code = error.code;
  if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND"].includes(String(code))) return 503;
  if (code === 11000) return 409;
  return 400;
}

export class RoomController {
  async uploadImage(req: Request, res: Response) {
    if (!req.file) return res.status(400).json({ message: "An image file is required." });
    if (!isValidImageBuffer(req.file.buffer)) {
      return res.status(400).json({ message: "Invalid image file signature. Upload a genuine JPEG, PNG, WebP, or AVIF image." });
    }
    try {
      return res.status(201).json(await uploadRoomImage(req.file));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Cloudinary image upload failed.";
      const status = message.startsWith("CLOUDINARY_URL") ? 503 : 502;
      if (status === 502) console.error("[Room Service] Cloudinary upload failed", error);
      return res.status(status).json({ message });
    }
  }

  async list(req: Request, res: Response) {
    const hotelId = typeof req.query.hotelId === "string" ? req.query.hotelId : undefined;
    res.json(await service.list(hotelId, req.query.includeInactive === "true"));
  }

  async getByHotel(req: Request, res: Response) {
    res.json(await service.list(req.params.hotelId));
  }

  async get(req: Request, res: Response) {
    const room = await service.get(req.params.id);
    if (!room) return res.status(404).json({ message: "Room not found" });
    return res.json(room);
  }

  async create(req: Request, res: Response) {
    try {
      return res.status(201).json(await service.create(req.body));
    } catch (error) {
      return res.status(dependencyStatus(error)).json({ message: error instanceof Error ? error.message : "Invalid room" });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const room = await service.update(req.params.id, req.body);
      if (!room) return res.status(404).json({ message: "Room not found" });
      return res.json(room);
    } catch (error) {
      return res.status(dependencyStatus(error)).json({ message: error instanceof Error ? error.message : "Invalid room" });
    }
  }

  async delete(req: Request, res: Response) {
    const room = await service.delete(req.params.id);
    if (!room) return res.status(404).json({ message: "Room not found" });
    return res.status(204).end();
  }

  async availability(req: Request, res: Response) {
    try {
      const room = await service.availability(
        req.params.id,
        typeof req.query.checkIn === "string" ? req.query.checkIn : "",
        typeof req.query.checkOut === "string" ? req.query.checkOut : "",
        Number(req.query.count || 1),
      );
      if (!room) return res.status(404).json({ message: "Room not found" });
      return res.json(room);
    } catch (error) {
      return res.status(dependencyStatus(error)).json({ message: error instanceof Error ? error.message : "Invalid availability request" });
    }
  }

  async inventory(req: Request, res: Response) {
    try {
      const availability = await service.availability(
        req.params.id,
        typeof req.query.checkIn === "string" ? req.query.checkIn : "",
        typeof req.query.checkOut === "string" ? req.query.checkOut : "",
        1,
      );
      if (!availability) return res.status(404).json({ message: "Room not found" });
      return res.json({ inventory: availability.totalInventory, ...availability });
    } catch (error) {
      return res.status(503).json({ message: error instanceof Error ? error.message : "Inventory unavailable" });
    }
  }
}
