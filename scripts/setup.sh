#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ ! -e .env ]; then
  umask 077
  set -C
  {
    for name in POSTGRES_PASSWORD SHOP_DB_PASSWORD OPERATOR_DB_PASSWORD SERVICE_TOKEN WEBHOOK_SECRET SHOPPER_PASSWORD OTHER_PASSWORD ADMIN_PASSWORD; do
      value=$(openssl rand -hex 32)
      printf "%s=%s\n" "$name" "$value"
    done
  } > .env
fi
if [ "${1:-}" != "--credentials-only" ]; then
  docker compose up --build --wait
fi