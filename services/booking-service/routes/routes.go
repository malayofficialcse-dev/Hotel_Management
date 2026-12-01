package routes

import (
	"os"
	"strings"

	"booking-service/controllers"
	bookingMiddleware "booking-service/middleware"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
)

func allowedClientOrigins() []string {
	origins := []string{"http://localhost:3000", "http://127.0.0.1:3000"}
	if clientURL := strings.TrimSpace(os.Getenv("CLIENT_URL")); clientURL != "" {
		origins = append(origins, strings.TrimRight(clientURL, "/"))
	}
	return origins
}

func SetupRoutes(c *controllers.BookingController, authServiceURL string) *chi.Mux {
	r := chi.NewRouter()

	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedClientOrigins(),
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: true,
	}))

	r.Get("/health", c.HealthCheck)

	r.Route("/api/v1/bookings", func(api chi.Router) {
		api.Get("/availability", c.GetAvailabilityCalendar)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/notifications/mine", c.ListMyNotifications)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Patch("/notifications/{notificationId}/read", c.MarkMyNotificationRead)
		// Hold allows guest checkout or logged in user (optional token)
		api.With(bookingMiddleware.OptionalAuth(authServiceURL)).Post("/hold", c.HoldRoom)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/mine", c.ListMyBookings)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Patch("/{id}", c.UpdateMyBooking)
		api.With(bookingMiddleware.RequireAdmin(authServiceURL)).Patch("/admin/{id}", c.UpdateMyBooking)
		api.With(bookingMiddleware.RequireAdmin(authServiceURL)).Get("/service-requests/admin", c.ListAdminGuestServiceRequests)
		api.With(bookingMiddleware.RequireAdmin(authServiceURL)).Patch("/service-requests/{requestId}", c.UpdateGuestServiceRequestStatus)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Post("/{id}/service-requests", c.CreateGuestServiceRequest)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/{id}/service-requests", c.ListGuestServiceRequests)
		api.With(bookingMiddleware.RequireAdmin(authServiceURL)).Get("/admin", c.ListAdminBookings)
		api.With(bookingMiddleware.OptionalAuth(authServiceURL)).Post("/{id}/confirm", c.ConfirmBooking)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Post("/{id}/cancel", c.CancelBooking)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/{id}", c.GetBookingByID)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/code", c.GetBookingByCode)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/code/{code}", c.GetBookingByCode)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/code/*", c.GetBookingByCode)

		// Contactless QR Pass & Digital Check-In
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/{id}/qr-pass", c.GetQRPass)
		api.With(bookingMiddleware.RequireAuth(authServiceURL)).Get("/qr-pass", c.GetQRPass)
		api.With(bookingMiddleware.RequireAdmin(authServiceURL)).Post("/verify-qr", c.VerifyQRPass)
	})

	r.Get("/internal/rooms/{roomTypeId}/availability", c.GetAvailabilityCalendar)

	// Internal endpoint for Hotel/Room service availability checks
	r.Get("/internal/rooms/{roomTypeId}/booked-count", c.GetBookedRoomCount)

	return r
}
