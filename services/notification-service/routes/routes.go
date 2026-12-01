package routes

import (
	"os"
	"strings"

	"notification-service/controllers"
	authMiddleware "notification-service/middleware"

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

func SetupRoutes(c *controllers.NotificationController, authServiceURL string) *chi.Mux {
	r := chi.NewRouter()

	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedClientOrigins(),
		AllowedMethods:   []string{"GET", "POST", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: true,
	}))

	r.Get("/health", c.HealthCheck)

	r.Route("/api/v1/notifications", func(api chi.Router) {
		api.Use(authMiddleware.RequireStaff(authServiceURL))
		api.Post("/send", c.SendNotification)
		api.Get("/history", c.GetHistory)
	})

	return r
}
