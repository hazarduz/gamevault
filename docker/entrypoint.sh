#!/bin/sh
set -e

# Scheduled sync: every CRON_SCHEDULE (default every 6 hours), hit
# /api/cron/sync-all to pull in newly-played Steam/PSN games for every
# account — the unattended version of Settings' "scan for games" buttons.
# Opt-in: only runs at all if CRON_SECRET is set.
#
# cron(8) does not inherit this container's environment, so the secret
# has to be baked directly into the generated job rather than read from
# the environment at run time — this file is regenerated on every
# container start, so an updated CRON_SECRET/CRON_SCHEDULE takes effect
# on the next restart.
if [ -n "$CRON_SECRET" ]; then
  SCHEDULE="${CRON_SCHEDULE:-0 */6 * * *}"
  {
    echo "$SCHEDULE root curl -fsS -X POST -H \"X-Cron-Secret: $CRON_SECRET\" http://localhost:3000/api/cron/sync-all >>/proc/1/fd/1 2>>/proc/1/fd/2"
    echo ""
  } > /etc/cron.d/gamevault-sync
  chmod 0644 /etc/cron.d/gamevault-sync
  cron
  echo "Scheduled sync enabled: $SCHEDULE"
else
  echo "CRON_SECRET not set — scheduled sync is disabled. Set CRON_SECRET (any random string) in .env to enable it."
fi

npx prisma db push --skip-generate --accept-data-loss
exec npm run start
