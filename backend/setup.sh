#!/usr/bin/env bash
# Bootstrap script for the Go backend.
# Run once after cloning to download dependencies and build the server.
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# Copy .env if it doesn't exist yet
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example — please fill in your API keys."
fi

echo "Downloading Go modules..."
go mod tidy

echo "Building server binary..."
go build -o bin/server ./cmd/server

echo ""
echo "Done! Run the server with:"
echo "  ./bin/server"
echo "or:"
echo "  go run ./cmd/server"
