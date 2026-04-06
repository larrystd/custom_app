#!/bin/bash
set -e
cd "$(dirname "$0")"

# Load config
source conf/remote.conf
source conf/env.production

REMOTE="${REMOTE_USER}@${REMOTE_HOST}"
REMOTE_DIR="/opt/dashboard-rust"

echo "==> Building frontend..."
cd frontend
npm run build
cd ..

echo "==> Cross-compiling Rust binary for Linux..."
cd backend-rust
export PATH="$HOME/.cargo/bin:$PATH"
cargo zigbuild --release --target x86_64-unknown-linux-gnu
cd ..

echo "==> Generating remote .env..."
cat > /tmp/dashboard-rust.env << EOF
PORT=443

QWEN_API_KEY=${QWEN_API_KEY}
X_BEARER_TOKEN=${X_BEARER_TOKEN}
AUTH_PASSWORD=${AUTH_PASSWORD}

HTTP_PROXY=${HTTP_PROXY}
HTTPS_PROXY=${HTTPS_PROXY}
NO_PROXY=${NO_PROXY}

TLS_CERT=${TLS_CERT}
TLS_KEY=${TLS_KEY}
EOF

echo "==> Uploading to server..."
ssh -p ${REMOTE_PORT} ${REMOTE} "systemctl stop dashboard-rust || true"
scp -P ${REMOTE_PORT} backend-rust/target/x86_64-unknown-linux-gnu/release/backend-rust ${REMOTE}:${REMOTE_DIR}/server
scp -P ${REMOTE_PORT} /tmp/dashboard-rust.env ${REMOTE}:${REMOTE_DIR}/.env
ssh -p ${REMOTE_PORT} ${REMOTE} "rm -rf ${REMOTE_DIR}/dist"
scp -P ${REMOTE_PORT} -r frontend/dist ${REMOTE}:${REMOTE_DIR}/
ssh -p ${REMOTE_PORT} ${REMOTE} "chmod +x ${REMOTE_DIR}/server && systemctl start dashboard-rust"
rm -f /tmp/dashboard-rust.env

echo "==> Verifying..."
sleep 2
curl -sk https://${REMOTE_HOST}/health
echo ""
echo "==> Done! https://${REMOTE_HOST}"
