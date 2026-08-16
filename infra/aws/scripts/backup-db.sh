#!/usr/bin/env bash
# Nightly encrypted DB backup: pg_dump -> gzip -> cross-region S3 (Object
# Lock, WORM). Run on the EC2 host as root (cron). Relies on the instance's
# IAM role (healthtech-ec2-backup-role) for S3/CloudWatch — no static keys.
set -euo pipefail

INSTALL_DIR="${INSTALL_DIR:-/opt/healthtech-supabase}"
# No sensible cross-account default for an S3 bucket name — set your own.
BACKUP_BUCKET="${BACKUP_BUCKET:?Set BACKUP_BUCKET to your own S3 bucket name}"
BACKUP_REGION="${BACKUP_REGION:-us-east-2}"
TMP_DIR="${TMP_DIR:-/var/backups/healthtech-db}"

mkdir -p "$TMP_DIR"
STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
DUMP_FILE="$TMP_DIR/healthtech-db-${STAMP}.sql.gz"

cd "$INSTALL_DIR"

echo "==> Dumping database"
# Data-only, scoped to `public` (our actual application tables — patients,
# delivery_tickets, etc.) and `auth.users` (login credentials — the one
# GoTrue table `postgres` actually owns; auth.audit_log_entries and
# friends belong to supabase_auth_admin, aren't ours to back up, and
# aren't needed for recovery anyway). Deliberately NOT a full pg_dump of
# the whole database/schema, and deliberately not --disable-triggers
# (needs table ownership `postgres` doesn't have on some GoTrue tables) —
# a real recovery re-runs the normal bootstrap (fresh Supabase image +
# our migrations, both already proven to work on every deploy) to
# recreate schema/extensions/event triggers, then this restores just the
# rows on top. Found every one of these edge cases the hard way running
# an actual restore drill; see infra/aws/README.md.
# Two separate pg_dump calls, not one combined --schema=public --table=auth.users
# — combining -n/--schema with -t/--table doesn't union them, it silently
# drops the -n selection entirely (confirmed by testing: the combined form
# produced ONLY auth.users, with all of `public` silently missing from the
# backup). Found in the same restore drill as the other fixes above.
#
# Order matters: auth.users first, public second — public.app_users has a
# foreign key to auth.users(id), so loading public's data before auth's
# would violate that constraint on restore. Also found via the drill.
#
# The literal marker line below is load-bearing, not decorative — restoring
# auth.users fires the on_auth_user_created trigger, which re-creates
# app_users rows before the public-schema data loads. restore-db.sh splits
# on this exact marker to re-truncate app_users between the two halves;
# don't change the marker text without updating restore-db.sh to match.
{
  docker compose exec -T db pg_dump -U postgres --no-owner --no-privileges --data-only --table=auth.users postgres
  echo "-- ===RESTORE-SPLIT==="
  docker compose exec -T db pg_dump -U postgres --no-owner --no-privileges --data-only --schema=public postgres
} | gzip -9 > "$DUMP_FILE"

SIZE=$(stat -c%s "$DUMP_FILE")
if [[ "$SIZE" -lt 1024 ]]; then
  echo "ERROR: dump file suspiciously small ($SIZE bytes) — not uploading, not reporting success." >&2
  exit 1
fi

echo "==> Uploading to s3://${BACKUP_BUCKET}/daily/$(basename "$DUMP_FILE") (${SIZE} bytes)"
# Bucket has default SSE-S3 encryption configured, applies automatically —
# no --sse flag needed (and its exact name differs across awscli versions).
aws s3 cp "$DUMP_FILE" "s3://${BACKUP_BUCKET}/daily/$(basename "$DUMP_FILE")" \
  --region "$BACKUP_REGION"

echo "==> Publishing CloudWatch heartbeat metric"
aws cloudwatch put-metric-data \
  --region us-west-2 \
  --namespace "HealthTech/Backups" \
  --metric-name BackupSuccess \
  --value 1 \
  --unit Count

echo "==> Cleaning up local dumps older than 3 days"
find "$TMP_DIR" -name "healthtech-db-*.sql.gz" -mtime +3 -delete

echo "==> Backup complete: $DUMP_FILE"
