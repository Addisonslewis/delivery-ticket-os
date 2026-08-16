#!/usr/bin/env bash
# Run on a fresh Ubuntu 22.04 EC2 (t4g.small) as a sudo-capable user.
# Installs Docker, clones Supabase docker, starts trimmed services.
set -euo pipefail

INSTALL_DIR="${INSTALL_DIR:-/opt/healthtech-supabase}"
REPO_URL="${REPO_URL:-https://github.com/supabase/supabase.git}"

echo "==> System packages"
sudo apt-get update -y
sudo apt-get upgrade -y
sudo apt-get install -y git curl ca-certificates
# Caddy optional until a domain is configured (install from https://caddyserver.com/docs/install#debian-ubuntu-raspbian)
sudo apt-get install -y caddy 2>/dev/null || true

echo "==> Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker "$USER" || true
fi
# Use sudo for compose until group membership applies on next login.
alias docker='sudo docker'
shopt -s expand_aliases
export COMPOSE_BAKE=true

echo "==> Supabase docker (upstream)"
sudo mkdir -p "$(dirname "$INSTALL_DIR")"
if [[ ! -f "$INSTALL_DIR/docker-compose.yml" ]]; then
  sudo rm -rf "$INSTALL_DIR"
  sudo git clone --depth 1 "$REPO_URL" /tmp/supabase-upstream
  sudo mv /tmp/supabase-upstream/docker "$INSTALL_DIR"
  sudo rm -rf /tmp/supabase-upstream
fi

echo "==> Tracker override compose"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo cp "$SCRIPT_DIR/../docker/docker-compose.override.yml" "$INSTALL_DIR/docker-compose.override.yml"

# Deliberately does NOT create .env or start the stack here — .env must be
# created via `utils/generate-keys.sh --update-env` (real random secrets),
# never a bare copy of .env.example (that file ships Supabase's public
# demo JWT_SECRET/ANON_KEY/SERVICE_ROLE_KEY/POSTGRES_PASSWORD — anyone can
# forge valid tokens against an instance that still has those). Bringing
# the stack up before real secrets exist means Postgres initializes its
# data directory with the demo password baked in, which a later .env edit
# does NOT retroactively fix — the PGDATA bind mount has to be wiped and
# reinitialized. See remote-setup-all.sh, which does both steps in the
# right order.
echo "==> Done. Prereqs installed; run remote-setup-all.sh next to generate secrets and start the stack."
