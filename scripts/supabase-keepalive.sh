#!/usr/bin/env bash
# ==============================================================================
# Cosmographia · 宇宙纪实录 — Plan C Supabase Keepalive Probe
# Sends a lightweight request to `/api/health` (which executes `SELECT 1` on
# Supabase PostgreSQL) to prevent free-tier inactivity pausing.
#
# Suggested host crontab (every 3 days at 04:00 UTC):
#   0 4 */3 * * /opt/cosmographia/scripts/supabase-keepalive.sh >> /var/log/cosmographia-keepalive.log 2>&1
#
# Optional arguments / environment overrides:
#   $1 or HEALTH_URL   (default: http://127.0.0.1:${PORT:-3000}/api/health)
#   PORT               (default: read from `<repo>/.env`, falling back to 3000)
#   ENV_FILE           (default: `<script_dir>/../.env`)
#   MAX_RETRIES        (default: 3)
#   RETRY_DELAY_SEC    (default: 5)
#   TIMEOUT_SEC        (default: 15)
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-${SCRIPT_DIR}/../.env}"

APP_PORT="${PORT:-}"
if [[ -z "${APP_PORT}" && -f "${ENV_FILE}" ]]; then
  APP_PORT="$(grep -E '^[[:space:]]*PORT=' "${ENV_FILE}" | tail -n 1 | cut -d '=' -f 2- | tr -d "\"'[:space:]" || true)"
fi
APP_PORT="${APP_PORT:-3000}"
HEALTH_URL="${1:-${HEALTH_URL:-http://127.0.0.1:${APP_PORT}/api/health}}"
MAX_RETRIES="${MAX_RETRIES:-3}"
RETRY_DELAY_SEC="${RETRY_DELAY_SEC:-5}"
TIMEOUT_SEC="${TIMEOUT_SEC:-15}"

if ! command -v curl >/dev/null 2>&1; then
  echo "[supabase-keepalive] ERROR: curl not found in PATH." >&2
  exit 1
fi

timestamp_utc() {
  date -u +"%Y-%m-%dT%H:%M:%SZ"
}

attempt=1
while [[ "${attempt}" -le "${MAX_RETRIES}" ]]; do
  response_body=""
  http_code="000"

  if response_with_code="$(
    curl \
      --silent \
      --show-error \
      --max-time "${TIMEOUT_SEC}" \
      --header "Accept: application/json" \
      --write-out $'\n%{http_code}' \
      "${HEALTH_URL}"
  )"; then
    http_code="${response_with_code##*$'\n'}"
    response_body="${response_with_code%$'\n'*}"
  fi

  if [[ "${http_code}" == "200" ]] \
    && grep -q '"status"[[:space:]]*:[[:space:]]*"ok"' <<< "${response_body}" \
    && grep -q '"database"[[:space:]]*:[[:space:]]*"connected"' <<< "${response_body}"; then
    echo "[supabase-keepalive] $(timestamp_utc) OK (${http_code}): ${response_body}"
    exit 0
  fi

  echo "[supabase-keepalive] $(timestamp_utc) Attempt ${attempt}/${MAX_RETRIES} failed (HTTP ${http_code}): ${response_body}" >&2

  if [[ "${attempt}" -lt "${MAX_RETRIES}" ]]; then
    sleep "${RETRY_DELAY_SEC}"
  fi
  attempt=$((attempt + 1))
done

echo "[supabase-keepalive] $(timestamp_utc) ERROR: health probe failed after ${MAX_RETRIES} attempts (${HEALTH_URL})." >&2
exit 1
