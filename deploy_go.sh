#!/bin/bash
set -e
cd "$(dirname "$0")"

# Load config
source conf/remote.conf
source conf/env.production

REMOTE="${REMOTE_USER}@${REMOTE_HOST}"
REMOTE_DIR="/opt/dashboard"

echo "==> Building frontend..."
cd frontend
npm run build
cd ..

echo "==> Copying dist to backend..."
rm -rf backend/dist
cp -r frontend/dist backend/dist

echo "==> Building Go binary for Linux..."
cd backend
GOOS=linux GOARCH=amd64 /opt/homebrew/bin/go build -o server_linux ./cmd/server
cd ..

echo "==> Generating remote .env..."
cat > /tmp/dashboard-go.env << EOF
PORT=9998

QWEN_API_KEY=${QWEN_API_KEY}
X_BEARER_TOKEN=${X_BEARER_TOKEN}
AUTH_PASSWORD=${AUTH_PASSWORD}

HTTP_PROXY=${HTTP_PROXY}
HTTPS_PROXY=${HTTPS_PROXY}
NO_PROXY=${NO_PROXY}
EOF

echo "==> Uploading to server..."
ssh -p ${REMOTE_PORT} ${REMOTE} "systemctl stop dashboard || true"
scp -P ${REMOTE_PORT} backend/server_linux ${REMOTE}:${REMOTE_DIR}/server
scp -P ${REMOTE_PORT} /tmp/dashboard-go.env ${REMOTE}:${REMOTE_DIR}/.env
ssh -p ${REMOTE_PORT} ${REMOTE} "rm -rf ${REMOTE_DIR}/dist"
scp -P ${REMOTE_PORT} -r frontend/dist ${REMOTE}:${REMOTE_DIR}/
ssh -p ${REMOTE_PORT} ${REMOTE} "chmod +x ${REMOTE_DIR}/server && systemctl start dashboard"
rm -f /tmp/dashboard-go.env

echo "==> Verifying..."
sleep 2
curl -s http://${REMOTE_HOST}:9998/health
echo ""
echo "==> Done! http://${REMOTE_HOST}:9998"
