import { DepartmentRepository } from "../repositories/department.repository.js";
const repository = new DepartmentRepository();

export class DepartmentService {
  list() {
    return repository.list();
  }

  get(id: string) {
    return repository.findById(id);
  }

  private sanitizePayload(body: Record<string, unknown>, isCreate: boolean) {
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim()) throw new Error("name must be a non-empty string");
      data.name = body.name.trim().slice(0, 120);
      data.nameKey = String(data.name).normalize("NFKC").trim().toLocaleLowerCase("en");
    } else if (isCreate) {
      throw new Error("name is required");
    }

    if (body.description !== undefined) {
      if (typeof body.description !== "string") throw new Error("description must be a string");
      data.description = body.description.trim().slice(0, 1000);
    }
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") throw new Error("isActive must be a boolean");
      data.isActive = body.isActive;
    }
    return data;
  }

  async create(body: Record<string, unknown>) {
    const data = this.sanitizePayload(body, true);
    try {
      return await repository.create(data);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === 11000) {
        throw new Error("A department with this name already exists");
      }
      throw error;
    }
  }

  async update(id: string, body: Record<string, unknown>) {
    const data = this.sanitizePayload(body, false);
    if (Object.keys(data).length === 0) throw new Error("at least one supported field is required");
    return repository.update(id, data);
  }

  delete(id: string) {
    return repository.delete(id);
  }
}
