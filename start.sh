#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> Khởi chạy ShadowSpeak..."

# 1. Setup backend virtualenv if missing
cd "$ROOT_DIR/backend"
if [ ! -d ".venv" ]; then
  echo "==> Tạo Python virtual environment và cài dependencies..."
  if command -v uv >/dev/null 2>&1; then
    uv venv --python 3.12 .venv
    uv pip install --python .venv/bin/python -r requirements.txt
    uv pip install --python .venv/bin/python https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl
  else
    python3 -m venv .venv
    .venv/bin/pip install -r requirements.txt
    .venv/bin/python -m spacy download en_core_web_sm
  fi
fi

# 2. Setup frontend node_modules if missing
cd "$ROOT_DIR/frontend"
if [ ! -d "node_modules" ]; then
  echo "==> Cài đặt npm packages cho Frontend..."
  npm install
fi

# 3. Start backend & frontend together
cd "$ROOT_DIR/backend"
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload &
BACKEND_PID=$!
trap 'kill $BACKEND_PID 2>/dev/null || true' EXIT

echo "==> Backend:  http://127.0.0.1:8000"
echo "==> Frontend: http://127.0.0.1:5173"
cd "$ROOT_DIR/frontend"
npm run dev -- --host 127.0.0.1 --port 5173
