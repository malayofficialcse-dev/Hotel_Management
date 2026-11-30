package config

import (
	"os"
)

type Config struct {
	Port        string
	DatabaseURL string
	RedisURL    string
	RabbitMQURL string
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

	return &Config{
		Port:        port,
		DatabaseURL: dbURL,
		RedisURL:    redisURL,
		RabbitMQURL: rabbitURL,
	}
}

