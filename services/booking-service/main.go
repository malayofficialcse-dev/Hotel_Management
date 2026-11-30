package main

import (
	"context"
	"fmt"
	"log"
	"log/slog"
	"net/http"
	"os"
	"time"

	"booking-service/config"
	"booking-service/controllers"
	"booking-service/repository"
	"booking-service/routes"
	"booking-service/services"
)

func main() {
	jwtSecret := os.Getenv("JWT_ACCESS_SECRET")
	if len(jwtSecret) < 32 {
		log.Fatal("JWT_ACCESS_SECRET must be configured with at least 32 characters")
	}
	cfg := config.Load()
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	db, err := config.InitDB(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("PostgreSQL connection failed: %v", err)
	}
	defer db.Close()

	rdb, err := config.InitRedis(cfg.RedisURL)
	if err != nil {
		log.Printf("⚠️ Redis warning: %v", err)
	}

	publisher := services.NewRabbitMQPublisher(cfg.RabbitMQURL, logger)
	defer publisher.Close()

	bookingRepo := repository.NewBookingRepository(db)
	lockService := services.NewLockService(rdb)
	bookingService := services.NewBookingService(bookingRepo, lockService, publisher, cfg.HotelServiceURL, logger)
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for range ticker.C {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			bookingService.ExpireStaleBookings(ctx)
			cancel()
		}
	}()
	bookingController := controllers.NewBookingController(bookingService)

	router := routes.SetupRoutes(bookingController, cfg.AuthServiceURL)

	addr := fmt.Sprintf(":%s", cfg.Port)
	log.Printf("🚀 [Go] Booking Engine Service running on HTTP port %s (gRPC port %s)", cfg.Port, cfg.GRPCPort)
	if err := http.ListenAndServe(addr, router); err != nil {
		log.Fatalf("Server exited: %v", err)
	}
}
