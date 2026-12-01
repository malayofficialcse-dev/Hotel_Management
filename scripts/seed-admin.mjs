import bcrypt from "bcryptjs";
import { PrismaClient } from "../services/auth-service/node_modules/@prisma/client/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL environment variable is required to run seed-admin.");
}

const password = process.env.SEED_ADMIN_PASSWORD;
if (!password || password.length < 12) {
  throw new Error("SEED_ADMIN_PASSWORD environment variable (min 12 chars) is required.");
}

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: databaseUrl,
    },
  },
});

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL || "mala@gmail.com").trim().toLowerCase();
  const name = process.env.SEED_ADMIN_NAME || "Mala Admin";
  const phone = process.env.SEED_ADMIN_PHONE || "+91 9876543210";
  const role = "ADMIN";

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      role,
      isActive: true,
      name,
    },
    create: {
      email,
      passwordHash,
      name,
      phone,
      role,
      isActive: true,
    },
  });

  console.log(`Admin user seeded successfully:`, {
    id: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
  });
}

main()
  .catch((err) => {
    console.error("Failed to seed admin user:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
