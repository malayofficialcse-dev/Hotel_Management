import cors from "cors";
import express from "express";
import { Server } from "node:http";
import { hotelRoutes } from "./domains/hotel/routes/hotel.routes.js";
import { offerRoutes } from "./domains/hotel/routes/offer.routes.js";
import { roomRoutes } from "./domains/room/routes/room.routes.js";
import { departmentRoutes } from "./domains/department/routes/department.routes.js";
import { employeeRoutes } from "./domains/employee/routes/employee.routes.js";
import { hrRoutes } from "./domains/hr/hr.routes.js";
import { housekeepingRoutes } from "./domains/housekeeping/routes/housekeeping.routes.js";
import { reviewRoutes } from "./domains/review/routes/review.routes.js";
import { prisma } from "./domains/employee/config/database.js";
import { attachWebSocketGateway } from "./domains/housekeeping/websocket/ws-gateway.js";
import { catalogDb, departmentDb, housekeepingDb, reviewDb, restaurantDb } from "./config/databases.js";
import { ReviewModel } from "./domains/review/models/review.model.js";
import { RestaurantOrderModel, RestaurantReviewModel, TableReservationModel } from "./domains/restaurant/models/restaurant.model.js";
import { restaurantRoutes } from "./domains/restaurant/routes/restaurant.routes.js";
import { operationsAccessControl } from "./middleware/access-control.js";

export async function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  const allowedClientOrigins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
  try {
    const configuredOrigin = new URL(process.env.CLIENT_URL || "http://localhost:3000").origin;
    if (["http:", "https:"].includes(new URL(configuredOrigin).protocol)) {
      allowedClientOrigins.add(configuredOrigin);
    }
  } catch {
    console.warn("[Operations Service] Ignoring invalid CLIENT_URL; using local frontend origins.");
  }
  app.use(cors({ origin: [...allowedClientOrigins], credentials: true }));
  app.use(express.json({ limit: "2mb" }));
  app.use(operationsAccessControl);
  app.delete("/internal/users/:userId", async (req, res, next) => {
    try {
      const { userId } = req.params;
      const [hotelReviews, restaurantReviews] = await Promise.all([
        ReviewModel.deleteMany({ userId }),
        RestaurantReviewModel.deleteMany({ userId }),
      ]);
      const anonymousId = `deleted-${userId}`;
      await Promise.all([
        RestaurantOrderModel.updateMany({ userId }, { $set: { userId: anonymousId, customerName: "Deleted account", customerEmail: "deleted@account.invalid", customerPhone: "", note: "" } }),
        TableReservationModel.updateMany({ userId }, { $set: { userId: anonymousId, customerName: "Deleted account", customerEmail: "deleted@account.invalid", customerPhone: "", note: "" } }),
        prisma.employee.updateMany({ where: { userId }, data: { name: "Former employee", email: `deleted-${userId}@account.invalid`, phone: null, isActive: false } }),
      ]);
      return res.json({ success: true, deletedReviews: hotelReviews.deletedCount + restaurantReviews.deletedCount });
    } catch (error) { return next(error); }
  });
  app.get("/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      const mongoReady = [catalogDb, departmentDb, housekeepingDb, reviewDb, restaurantDb].every(
        (connection) => connection.readyState === 1,
      );
      if (!mongoReady) throw new Error("MongoDB connection unavailable");
      return res.json({
        status: "UP",
        service: "operations-service",
        domains: ["hotel", "room", "department", "employee", "housekeeping", "review", "restaurant"],
      });
    } catch {
      return res.status(503).json({ status: "DEGRADED", service: "operations-service" });
    }
  });

  app.use("/api/v1/hotels", hotelRoutes);
  app.use("/internal/hotels", hotelRoutes);
  app.use("/api/v1/offers", offerRoutes);
  app.use("/api/v1/rooms", roomRoutes);
  app.use("/internal/rooms", roomRoutes);
  app.get("/internal/rooms/:id/inventory", async (req, res, next) => {
    try {
      const { RoomController } = await import("./domains/room/controllers/room.controller.js");
      await new RoomController().inventory(req, res);
    } catch (error) {
      next(error);
    }
  });
  app.use("/api/v1/departments", departmentRoutes);
  app.use("/api/v1/employees", employeeRoutes);
  app.use("/api/v1/hr", hrRoutes);
  app.use("/api/v1/housekeeping", housekeepingRoutes);
  app.use("/api/v1/reviews", reviewRoutes);
  app.use("/api/v1/restaurants", restaurantRoutes);
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[Operations Service] request failed", error);
    const statusCode = typeof error === "object" && error !== null && "statusCode" in error &&
      typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 600
      ? error.statusCode
      : 500;
    const message = statusCode < 500 && error instanceof Error ? error.message : "Internal server error";
    res.status(statusCode).json({ message });
  });
  const server = new Server(app);
  await attachWebSocketGateway(server);
  return server;
}
