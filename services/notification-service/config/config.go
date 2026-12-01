package config

import (
	"os"
)

type Config struct {
	Port           string
	GRPCPort       string
	RabbitMQURL    string
	DatabaseURL    string
	MongoDBURI     string
	AuthServiceURL string
}

func Load() *Config {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8010"
	}
	grpcPort := os.Getenv("GRPC_PORT")
	if grpcPort == "" {
		grpcPort = "50052"
	}
	rabbitURL := os.Getenv("RABBITMQ_URL")
	dbURL := os.Getenv("DATABASE_URL")
	mongoURI := os.Getenv("MONGODB_URI")
	if mongoURI == "" {
		mongoURI = "mongodb://localhost:27017/hotel_notifications"
	}
	authServiceURL := os.Getenv("AUTH_SERVICE_URL")
	if authServiceURL == "" {
		authServiceURL = "http://localhost:8001"
	}

	return &Config{
		Port:           port,
		GRPCPort:       grpcPort,
		RabbitMQURL:    rabbitURL,
		DatabaseURL:    dbURL,
		MongoDBURI:     mongoURI,
		AuthServiceURL: authServiceURL,
	}
