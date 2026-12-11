import multer from "multer";
import { Router } from "express";
import { imageUpload } from "../../hotel/middleware/image-upload.js";
import { RestaurantController } from "../controllers/restaurant.controller.js";

const controller = new RestaurantController();
export const restaurantRoutes = Router();

function handle(action: keyof RestaurantController) {
  return (req: Parameters<RestaurantController[typeof action]>[0], res: Parameters<RestaurantController[typeof action]>[1], next: (error?: unknown) => void) => {
    void controller[action](req, res).catch(next);
  };
}

restaurantRoutes.post("/images", (req, res, next) => {
  imageUpload.single("image")(req, res, (error) => {
    if (error) {
      const status = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({ message: error.message });
    }
    void controller.uploadImage(req, res).catch(next);
  });
});
restaurantRoutes.get("/hotel/:hotelId", handle("listPublicForHotel"));
restaurantRoutes.get("/public", handle("listPublic"));
restaurantRoutes.get("/admin/reviews", handle("listAdminReviews"));
restaurantRoutes.get("/admin/orders", handle("listAdminOrders"));
restaurantRoutes.get("/admin/reservations", handle("listAdminTableReservations"));
restaurantRoutes.get("/admin", handle("listAdmin"));
restaurantRoutes.post("/", handle("create"));
restaurantRoutes.get("/orders/mine", handle("getMyOrders"));
restaurantRoutes.patch("/orders/:orderId", handle("updateMyOrder"));
restaurantRoutes.get("/reservations/mine", handle("getMyTableReservations"));
restaurantRoutes.post("/orders/:orderId/cancel", handle("cancelMyOrder"));
restaurantRoutes.post("/reservations/:reservationId/cancel", handle("cancelMyTableReservation"));
restaurantRoutes.patch("/admin/orders/:orderId/status", handle("updateOrderStatus"));
restaurantRoutes.patch("/admin/orders/:orderId/payment", handle("markOrderPaid"));
restaurantRoutes.patch("/admin/reservations/:reservationId/status", handle("updateTableReservationStatus"));
restaurantRoutes.post("/:id/orders", handle("createOrder"));
restaurantRoutes.post("/:id/reservations", handle("createTableReservation"));
restaurantRoutes.get("/:id/reviews/stats", handle("reviewStats"));
restaurantRoutes.get("/:id/reviews", handle("listReviews"));
restaurantRoutes.post("/:id/reviews", handle("createReview"));
restaurantRoutes.patch("/:id/reviews/:reviewId", handle("moderateReview"));
restaurantRoutes.delete("/:id/reviews/:reviewId", handle("deleteReview"));
restaurantRoutes.get("/:id", handle("getPublic"));
restaurantRoutes.patch("/:id", handle("update"));
restaurantRoutes.put("/:id", handle("update"));
restaurantRoutes.delete("/:id", handle("deactivate"));
