import { DepartmentRepository } from "../repositories/department.repository.js";
import { requireHotel } from "./hotel-client.service.js";

const repository = new DepartmentRepository();

export class DepartmentService {
  list(hotelId?: string) {
    return repository.list(hotelId);
  }

  get(id: string) {
    return repository.findById(id);
  }

  private sanitizePayload(body: Record<string, unknown>, isCreate: boolean) {
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim()) throw new Error("name must be a non-empty string");
      data.name = body.name.trim().slice(0, 120);
    } else if (isCreate) {
      throw new Error("name is required");
    }

    if (body.hotelId !== undefined) {
      if (typeof body.hotelId !== "string" || !body.hotelId.trim()) throw new Error("hotelId must be a non-empty string");
      data.hotelId = body.hotelId.trim();
    } else if (isCreate) {
      throw new Error("hotelId is required");
    }

    if (body.description !== undefined) {
      if (typeof body.description !== "string") throw new Error("description must be a string");
      data.description = body.description.trim().slice(0, 1000);
    }
    if (body.headId !== undefined && body.headId !== null) {
      if (typeof body.headId !== "string") throw new Error("headId must be a string");
      data.headId = body.headId.trim().slice(0, 120);
    }
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") throw new Error("isActive must be a boolean");
      data.isActive = body.isActive;
    }
    return data;
  }

  async create(body: Record<string, unknown>) {
    const data = this.sanitizePayload(body, true);
    await requireHotel(String(data.hotelId));
    return repository.create(data);
  }

  async update(id: string, body: Record<string, unknown>) {
    const data = this.sanitizePayload(body, false);
    if (Object.keys(data).length === 0) throw new Error("at least one supported field is required");
    if (typeof data.hotelId === "string") await requireHotel(data.hotelId);
    return repository.update(id, data);
  }

  delete(id: string) {
    return repository.delete(id);
  }
}
