# AWS deployment — self-hosted Supabase + Amplify

**Database:** self-hosted open-source Supabase (Postgres 17 + GoTrue +
PostgREST) on a single EC2 instance — not Supabase Cloud.
**Frontend:** Next.js on AWS Amplify, proxying API calls to EC2 over HTTPS.

```
Browser → AWS Amplify (Next.js, HTTPS)
              → rewrite proxy (see next.config.ts) → EC2 Elastic IP :8000
                    → Envoy gateway → PostgREST + GoTrue + Postgres 17
```

Target cost: roughly **$20–30/mo** at light usage (a handful of users) —
mostly the EC2 instance and a small amount of Amplify compute. See
"Cost" below for the breakdown.

This is a genericized writeup of a real deployment — every script here was
actually run against a live EC2 instance, including a full restore drill
that found and fixed real bugs (see "Backups & restore" below).

## Prerequisites

- AWS CLI v2, configured with an IAM user (not root) that has enough
  permissions to create EC2/S3/IAM/CloudWatch/Amplify resources.
- A GitHub repo you have **admin** rights on (not just write) — Amplify's
  auto-deploy webhook needs that, and there's no way around it short of
  manual deploys. If you're deploying someone else's fork, that's a real
  blocker, not a permissions nitpick to route around.

## 1. Launch the EC2 instance

```bash
./infra/aws/scripts/launch-ec2.sh
```

Creates (or reuses):
- Security group — SSH restricted to your current IP, 80/443/8000 public,
  **5432 (Postgres) never opened publicly**
- Key pair saved to `~/.ssh/healthtech-tracker-key.pem`
- `t4g.small` Ubuntu 22.04 (ARM, cheap), 30GB **encrypted** EBS root volume
  with `DeleteOnTermination=false` (the data disk survives even if the
  instance itself is destroyed — don't flip this back to `true`)
- An Elastic IP

Writes an `infra/aws/EC2-INSTANCE-RECORD.txt` with everything you'll need
below. That file has real infrastructure identifiers in it once you run
this for real — keep it out of version control if this repo is public.

## 2. Bootstrap Supabase + apply migrations

```bash
PEM=~/.ssh/healthtech-tracker-key.pem
EIP=<elastic-ip-from-step-1>
scp -i "$PEM" -r infra/aws/scripts infra/aws/docker ubuntu@"$EIP":/tmp/healthtech-infra/
scp -i "$PEM" -r supabase ubuntu@"$EIP":/tmp/healthtech-repo/
ssh -i "$PEM" ubuntu@"$EIP" \
  'REPO_ROOT=/tmp/healthtech-repo bash /tmp/healthtech-infra/scripts/remote-setup-all.sh'
```

`remote-setup-all.sh` installs Docker, clones upstream Supabase's docker
compose setup, applies `docker-compose.override.yml` (trims Studio/
storage/realtime/functions — this app doesn't use them), generates real
random secrets via Supabase's own `utils/generate-keys.sh --update-env`,
starts the stack, and applies every migration + the seed data.

**A real bug worth knowing about if you're adapting this**: the naive
version of this script created `.env` from `.env.example` *before*
generating real secrets, and separately, `generate-keys.sh` silently
no-ops without `--update-env` when run non-interactively over SSH. Net
effect: the instance would come up running Supabase's **public demo**
JWT secret / API keys / Postgres password — the same values published in
every fresh Supabase clone. `remote-setup-all.sh` now hard-fails if it
ever detects those demo values still in `.env`, specifically to catch
this class of mistake instead of silently shipping it.

## 3. Amplify (frontend)

1. Amplify Console → **Host web app** → GitHub → authorize → select your
   repo and branch. Platform: **WEB_COMPUTE** (needed for Next.js SSR,
   not the static WEB option).
2. Environment variables:

   | Variable | Value |
   |---|---|
   | `SUPABASE_INTERNAL_URL` | `http://<elastic-ip>:8000` |
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<your-amplify-domain>/supabase` |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from `/opt/healthtech-supabase/.env` on the EC2 box |
   | `SUPABASE_SERVICE_ROLE_KEY` | from the same `.env` |
   | `NEXT_PUBLIC_AUTH_EMAIL_ENABLED` | `true` |

3. Trigger a build. On the EC2 box, update GoTrue's redirect config to
   match your real Amplify URL and restart:

   ```bash
   sudo sed -i "s|^SITE_URL=.*|SITE_URL=https://<your-amplify-domain>|" .env
   sudo sed -i "s|^ADDITIONAL_REDIRECT_URLS=.*|ADDITIONAL_REDIRECT_URLS=https://<your-amplify-domain>/**|" .env
   sudo docker compose up -d auth api-gw
   ```

From then on, every push to the connected branch auto-builds and deploys.

## Backups & restore

Nightly `pg_dump` → gzip → cross-region S3 bucket with **Object Lock**
(GOVERNANCE mode, 35-day retention — objects can't be deleted or
overwritten by anyone, including a compromised admin credential, until
that window passes). A CloudWatch alarm fires via SNS if a backup doesn't
land within 30 hours (dead-man's switch).

```bash
# One-time setup: S3 bucket (different region than the EC2 instance),
# Object Lock enabled at creation (can't be turned on after the fact),
# encrypted, versioned, public access blocked. Plus a least-privilege IAM
# instance role — the EC2 box can PutObject but NOT GetObject on this
# bucket, on purpose: a compromised instance shouldn't be able to read
# its own historical backups.

# Nightly, via cron:
infra/aws/scripts/backup-db.sh

# Recovery:
BACKUP_BUCKET=your-bucket-name infra/aws/scripts/restore-db.sh
```

**This was actually tested**, not just written and assumed to work —
cloned the whole stack into an isolated copy on the same box (different
container names/ports, live stack never touched) and ran a real restore.
It failed four times before it worked, for four different reasons worth
knowing if you're doing something similar:

1. **A full `pg_dump` doesn't restore onto a fresh Supabase container.**
   The image and GoTrue create their own schemas/event triggers on boot;
   a full dump's `CREATE SCHEMA` statements collide with objects that
   already exist, some owned by roles the app's `postgres` role can't
   touch. Fix: back up *data only* (`public` schema + `auth.users`), not
   the whole database — a real recovery re-runs the normal bootstrap
   (fresh image + migrations) to recreate schema, then restores rows.
2. **`pg_dump -n public -t auth.users` silently drops the `-n` selection
   entirely.** Confirmed by testing — that combined form dumped *only*
   `auth.users`, with no warning that `public` was missing. Fix: two
   separate `pg_dump` calls, concatenated with a marker line between them.
3. **Load order matters.** `public.app_users` has a foreign key to
   `auth.users(id)` — load `auth.users` first.
4. **A trigger refires on restore.** `on_auth_user_created` (fires on
   insert into `auth.users`) auto-creates a default `app_users` row — so
   restoring `auth.users` *also* recreates `app_users` rows, which then
   collide with the real captured data loading right after. Fix:
   `restore-db.sh` truncates target tables, restores `auth.users`,
   **truncates `app_users` again**, then restores the real `public` data.

Final verification wasn't just "the command didn't error" — a join query
across `auth.users` and `app_users` on the restored copy confirmed real
foreign-key integrity and correct data.

## Security notes

- `pgaudit` is enabled (`pgaudit.log = read,write,ddl,role`) — every PHI
  read/write/schema/role change is logged. Its config lives in
  `docker-compose.override.yml`'s `db.command`, not `ALTER SYSTEM` — the
  app-facing `postgres` role deliberately isn't a real superuser in the
  Supabase image, so `ALTER SYSTEM SET pgaudit.log = ...` fails with a
  permission error.
- All 5 running containers ship logs to CloudWatch Logs via Docker's
  native `awslogs` driver (no separate agent), using the same IAM
  instance role.
- CloudTrail (multi-region, log file validation on) for account-level
  audit, before anything else gets provisioned.
- SSH access should be added/removed around each session
  (`aws ec2 authorize-security-group-ingress` / `revoke-...`), not left
  open. If your network uses carrier-grade NAT and your "public IP"
  keeps changing between commands, that's a real thing that happens —
  don't assume a security-group mismatch means something's broken.

## Cost

| Item | ~Monthly |
|---|---|
| EC2 `t4g.small` (on-demand) | $12–13 |
| EBS (30GB encrypted) | $2.40 |
| Elastic IP | $0 (while attached to a running instance) |
| Amplify hosting + compute | $1–5, scales with traffic |
| CloudWatch Logs (pgaudit trail) | <$2, scales with usage |
| S3 (backups + CloudTrail) | <$1 |
| CloudWatch alarm + SNS | ~$0.10 |
| **Total** | **~$20–30/mo** |

A 1-year Reserved Instance would cut the EC2 line by roughly 20–30% once
a deployment is confirmed long-term. Set up an AWS Budget with email
alerts before going live — it's a five-minute `aws budgets create-budget`
call and it's the difference between finding out about a cost problem
from an alert vs. from the bill.
