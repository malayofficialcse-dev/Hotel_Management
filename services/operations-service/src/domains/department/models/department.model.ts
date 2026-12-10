import mongoose, { type InferSchemaType } from "mongoose";
import { departmentDb } from "../../../config/databases.js";

const departmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nameKey: { type: String, required: true, trim: true, lowercase: true },
    description: { type: String, trim: true, maxlength: 1000 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, versionKey: false },
);

departmentSchema.index({ nameKey: 1 }, { unique: true, partialFilterExpression: { nameKey: { $type: "string" } } });

export type Department = InferSchemaType<typeof departmentSchema> & { id: string };
export const DepartmentModel =
  departmentDb.models.Department || departmentDb.model("Department", departmentSchema);
