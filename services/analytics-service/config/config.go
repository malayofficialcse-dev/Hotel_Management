package config

import (
	"os"
)

type Config struct {
	Port           string
	DatabaseURL    string
	RedisURL       string
	RabbitMQURL    string
	AuthServiceURL string
	ClientURL      string
}

func Load() *Config {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8011"
	}
	dbURL := os.Getenv("DATABASE_URL")
	redisURL := os.Getenv("REDIS_URL")
	if redisURL == "" {
		redisURL = "redis://localhost:6379"
	}
	rabbitURL := os.Getenv("RABBITMQ_URL")
	authServiceURL := os.Getenv("AUTH_SERVICE_URL")
	if authServiceURL == "" {
		authServiceURL = "http://localhost:8001"
	}
	clientURL := os.Getenv("CLIENT_URL")

	return &Config{
		Port:           port,
		DatabaseURL:    dbURL,
		RedisURL:       redisURL,
		RabbitMQURL:    rabbitURL,
		AuthServiceURL: authServiceURL,
		ClientURL:      clientURL,
	}
