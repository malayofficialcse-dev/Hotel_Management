import { PrismaClient } from "../../../../dist/generated/prisma/index.js";

export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
});
