#!/usr/bin/env bash
# Restore a backup produced by backup-db.sh onto a Supabase stack that's
# already running with our migrations applied (i.e. a normal fresh deploy
# via remote-setup-all.sh). This is the tested, working procedure — see
# infra/aws/README.md for what a naive `psql < backup.sql` gets
# wrong and why each step below exists.
#
# Usage (on the target EC2 host, after remote-setup-all.sh has already
# stood up the stack + migrations):
#   BACKUP_FILE=healthtech-db-2026-08-15T23-10-24Z.sql.gz bash restore-db.sh
#
# Or to restore the latest backup automatically:
#   bash restore-db.sh
set -euo pipefail

INSTALL_DIR="${INSTALL_DIR:-/opt/healthtech-supabase}"
# No sensible cross-account default for an S3 bucket name — set your own.
BACKUP_BUCKET="${BACKUP_BUCKET:?Set BACKUP_BUCKET to your own S3 bucket name}"
BACKUP_REGION="${BACKUP_REGION:-us-east-2}"
WORK_DIR="${WORK_DIR:-/tmp/healthtech-restore}"

mkdir -p "$WORK_DIR"
cd "$INSTALL_DIR"

if [[ -z "${BACKUP_FILE:-}" ]]; then
  echo "==> No BACKUP_FILE given, finding the latest in s3://${BACKUP_BUCKET}/daily/"
  BACKUP_FILE=$(aws s3 ls "s3://${BACKUP_BUCKET}/daily/" --region "$BACKUP_REGION" | sort | tail -1 | awk '{print $4}')
  echo "Latest: $BACKUP_FILE"
fi

echo "==> Downloading $BACKUP_FILE"
# Note: the EC2 instance's own IAM role is write-only on this bucket by
# design (healthtech-ec2-backup-role has no s3:GetObject) — a compromised
# instance shouldn't be able to read historical backups. Run this restore
# from a machine/role that actually has read access (e.g. your own AWS
# CLI identity, not the instance profile), or temporarily grant GetObject
# and revoke it again after.
aws s3 cp "s3://${BACKUP_BUCKET}/daily/${BACKUP_FILE}" "$WORK_DIR/${BACKUP_FILE}" --region "$BACKUP_REGION"
gunzip -kf "$WORK_DIR/${BACKUP_FILE}"
SQL_FILE="${WORK_DIR}/${BACKUP_FILE%.gz}"

echo "==> Splitting the backup into its auth.users / public halves"
# backup-db.sh writes a literal marker line between the two pg_dump calls
# it concatenates — split on it rather than guessing from pg_dump's
# comment format (which varies across versions).
AUTH_PART="${WORK_DIR}/auth-part.sql"
PUBLIC_PART="${WORK_DIR}/public-part.sql"
awk '/-- ===RESTORE-SPLIT===/{f=1;next} f' "$SQL_FILE" > "$PUBLIC_PART"
awk '/-- ===RESTORE-SPLIT===/{exit} {print}' "$SQL_FILE" > "$AUTH_PART"

echo "==> Clearing existing rows in the tables we're about to restore"
# Required even on a fresh deploy: migrations seed some reference data
# (built-in payer_types, the default delivery_ticket_field_defs), and a
# trigger on auth.users auto-creates a matching app_users row — all of
# which collide with a plain COPY of already-captured data otherwise.
docker compose exec -T db psql -U postgres -c \
  "TRUNCATE notifications, app_users, payers, patients, tasks, payer_types, task_link_events, task_templates, task_notes, delivery_tickets, delivery_ticket_events, delivery_ticket_items, delivery_ticket_field_defs CASCADE;"

echo "==> Restoring auth.users"
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 < "$AUTH_PART"

echo "==> Re-clearing app_users — loading auth.users just re-fired the"
echo "    on_auth_user_created trigger, which re-created default rows"
docker compose exec -T db psql -U postgres -c "TRUNCATE app_users CASCADE;"

echo "==> Restoring public schema data"
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 < "$PUBLIC_PART"

echo "==> Done. Spot-check the result, e.g.:"
echo "    docker compose exec -T db psql -U postgres -c 'SELECT count(*) FROM patients;'"
