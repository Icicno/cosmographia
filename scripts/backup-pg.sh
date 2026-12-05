#!/usr/bin/env bash
# ==============================================================================
# Cosmographia · 宇宙纪实录 — Plan B PostgreSQL 16 Automated Backup Script
# Dumps `cosmographia_db` from the `cosmographia-db` container, verifies gzip
# integrity, prunes expired local backups, and optionally syncs to a private
# Cloudflare R2 backup bucket (`cosmographia-backups`) via `rclone`.
#
# Suggested host crontab (daily at 03:30 UTC):
#   30 3 * * * /opt/cosmographia/scripts/backup-pg.sh >> /var/log/cosmographia-backup.log 2>&1
#
# Optional environment overrides:
#   PG_CONTAINER          (default: cosmographia-db)
#   POSTGRES_DB           (default: cosmographia_db)
#   POSTGRES_USER         (default: cosmographia)
#   BACKUP_DIR            (default: /var/backups/cosmographia)
#   BACKUP_RETENTION_DAYS (default: 14)
#   RCLONE_REMOTE         (default: "" — e.g. "r2:cosmographia-backups/postgres")
#   RCLONE_RETENTION_DAYS (default: 30)
# ==============================================================================

set -euo pipefail
umask 077

PG_CONTAINER="${PG_CONTAINER:-cosmographia-db}"
POSTGRES_DB="${POSTGRES_DB:-cosmographia_db}"
POSTGRES_USER="${POSTGRES_USER:-cosmographia}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/cosmographia}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"
RCLONE_RETENTION_DAYS="${RCLONE_RETENTION_DAYS:-30}"

TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
FINAL_FILE="${BACKUP_DIR}/${POSTGRES_DB}_${TIMESTAMP}.sql.gz"
TMP_FILE="${FINAL_FILE}.tmp"

cleanup() {
  if [[ -f "${TMP_FILE}" ]]; then
    rm -f "${TMP_FILE}"
  fi
}
trap cleanup EXIT

if ! command -v docker >/dev/null 2>&1; then
  echo "[backup-pg] ERROR: docker CLI not found in PATH." >&2
  exit 1
fi

if ! docker inspect -f '{{.State.Running}}' "${PG_CONTAINER}" 2>/dev/null | grep -qx 'true'; then
  echo "[backup-pg] ERROR: container '${PG_CONTAINER}' is not running." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"

echo "[backup-pg] Starting pg_dump for '${POSTGRES_DB}' from '${PG_CONTAINER}' at ${TIMESTAMP}..."

docker exec "${PG_CONTAINER}" \
  pg_dump \
    --username="${POSTGRES_USER}" \
    --dbname="${POSTGRES_DB}" \
    --format=plain \
    --no-owner \
    --no-privileges \
  | gzip -9 > "${TMP_FILE}"

# Verify archive integrity and non-empty payload before committing
if [[ ! -s "${TMP_FILE}" ]]; then
  echo "[backup-pg] ERROR: generated backup file is empty." >&2
  exit 1
fi

gzip -t "${TMP_FILE}"
mv "${TMP_FILE}" "${FINAL_FILE}"

BACKUP_SIZE="$(wc -c < "${FINAL_FILE}" | tr -d '[:space:]')"
echo "[backup-pg] Local backup created: ${FINAL_FILE} (${BACKUP_SIZE} bytes)."

# Prune expired local backups
find "${BACKUP_DIR}" \
  -maxdepth 1 \
  -type f \
  -name "${POSTGRES_DB}_*.sql.gz" \
  -mtime +"${BACKUP_RETENTION_DAYS}" \
  -delete

echo "[backup-pg] Local retention applied (${BACKUP_RETENTION_DAYS} days)."

# Optional off-site upload to private Cloudflare R2 bucket via rclone
if [[ -n "${RCLONE_REMOTE}" ]]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "[backup-pg] ERROR: RCLONE_REMOTE is set but 'rclone' is not installed." >&2
    exit 1
  fi

  echo "[backup-pg] Uploading backup to ${RCLONE_REMOTE}..."
  rclone copyto "${FINAL_FILE}" "${RCLONE_REMOTE%/}/$(basename "${FINAL_FILE}")"

  if [[ "${RCLONE_RETENTION_DAYS}" -gt 0 ]]; then
    rclone delete "${RCLONE_REMOTE}" --min-age "${RCLONE_RETENTION_DAYS}d"
  fi
  echo "[backup-pg] Off-site R2 upload and retention (${RCLONE_RETENTION_DAYS} days) completed."
fi

echo "[backup-pg] Backup finished successfully."
