import { DepartmentModel } from "../models/department.model.js";

export class DepartmentRepository {
  async list() {
    const rows = await DepartmentModel.find({ isActive: { $ne: false } })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    const unique = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = String(row.nameKey || row.name).trim().toLocaleLowerCase("en");
      const current = unique.get(key);
      if (key && (!current || (!current.nameKey && row.nameKey))) unique.set(key, row);
    }
    return [...unique.values()];
  }

  findById(id: string) {
    return DepartmentModel.findById(id).lean();
  }

  create(data: Record<string, unknown>) {
    const name = String(data.name || "");
    const exactName = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    return DepartmentModel.findOne({ $or: [{ nameKey: data.nameKey }, { name: exactName }] })
      .sort({ nameKey: -1, createdAt: 1 })
      .then(async (existing) => {
        if (existing) {
          await DepartmentModel.updateOne(
            { _id: existing._id },
            { $set: { nameKey: data.nameKey }, $unset: { hotelId: 1, headId: 1 } },
          );
          return DepartmentModel.findById(existing._id).lean();
        }
        return DepartmentModel.findOneAndUpdate(
      { nameKey: data.nameKey },
      { $setOnInsert: data },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
        ).lean();
      });
  }

  update(id: string, data: Record<string, unknown>) {
    return DepartmentModel.findByIdAndUpdate(id, data, {
      new: true,
      runValidators: true,
    }).lean();
  }

  delete(id: string) {
    return DepartmentModel.findByIdAndUpdate(id, { isActive: false }, { new: true }).lean();
  }
}
