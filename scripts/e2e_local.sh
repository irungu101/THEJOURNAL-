#!/usr/bin/env bash
# Build the frontend, start Django on localhost with a local SQLite database
# (never Postgres/Supabase), seed test data and run the Playwright suite.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="${PYTHON:-}"
if [ -z "$PY" ]; then
  if [ -x "$ROOT/backend/venv/Scripts/python.exe" ]; then
    PY="$ROOT/backend/venv/Scripts/python.exe"
  elif [ -x "$ROOT/backend/venv/bin/python" ]; then
    PY="$ROOT/backend/venv/bin/python"
  else
    PY="$(command -v python3 || command -v python)"
  fi
fi

DB="$ROOT/backend/e2e.sqlite3"
rm -f "$DB"
export E2E_DB_PATH="$DB"
export DJANGO_SETTINGS_MODULE=config.e2e_settings
export E2E_FRONTEND_URL="http://127.0.0.1:8000"
export E2E_BASE_URL="${E2E_BASE_URL:-http://127.0.0.1:8000}"

echo "==> Building frontend"
(cd "$ROOT/frontend" && npm run build)

echo "==> Collecting static files"
(cd "$ROOT/backend" && "$PY" manage.py collectstatic --noinput)

echo "==> Migrating local SQLite database"
(cd "$ROOT/backend" && "$PY" manage.py migrate --noinput)

echo "==> Seeding local SQLite database"
(cd "$ROOT/backend" && "$PY" manage.py seed_e2e --yes)

echo "==> Starting app server on 127.0.0.1:8000"
SERVER_PID=""
cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
  rm -f "$DB"
}
trap cleanup EXIT

cd "$ROOT/backend"
USE_GUNICORN=0
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) USE_GUNICORN=0 ;;
  *) if "$PY" -c "import gunicorn" >/dev/null 2>&1; then USE_GUNICORN=1; fi ;;
esac

if [ "$USE_GUNICORN" = "1" ]; then
  "$PY" -m gunicorn config.wsgi:application --workers 1 --threads 4 --bind 127.0.0.1:8000 --timeout 120 &
else
  "$PY" manage.py runserver 127.0.0.1:8000 --noreload --insecure &
fi
SERVER_PID=$!

for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:8000/health" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
if ! curl -fsS "http://127.0.0.1:8000/health" >/dev/null 2>&1; then
  echo "Server did not become ready." >&2
  exit 1
fi

cd "$ROOT/e2e"
if [ "${1:-e2e}" = "e2e:shots" ]; then
  npm run e2e:shots
else
  npm run e2e
fi
