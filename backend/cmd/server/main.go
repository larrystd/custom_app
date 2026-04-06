package main

import (
	"log"
	"os"

	"github.com/joho/godotenv"

	"custom-app/backend/internal/router"
)

func main() {
	// Load .env file if it exists (ignore error when running in production
	// where environment variables are injected directly)
	if err := godotenv.Load(); err != nil {
		log.Println("No .env file found, reading environment variables from the system")
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	r := router.SetupRouter()

	// TLS cert paths (self-signed for IP-based HTTPS)
	certFile := os.Getenv("TLS_CERT")
	keyFile := os.Getenv("TLS_KEY")

	if certFile != "" && keyFile != "" {
		log.Printf("Starting HTTPS server on :%s", port)
		if err := r.RunTLS(":"+port, certFile, keyFile); err != nil {
			log.Fatalf("Failed to start HTTPS server: %v", err)
		}
	} else {
		log.Printf("Starting HTTP server on :%s", port)
		if err := r.Run(":" + port); err != nil {
			log.Fatalf("Failed to start server: %v", err)
		}
	}
}
