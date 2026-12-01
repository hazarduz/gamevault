FROM node:20-bookworm-slim AS base
WORKDIR /app

# Prisma's OpenSSL auto-detection is far more reliable on Debian (glibc)
# than on Alpine (musl) — this avoids the whole binary-target guessing
# game entirely. cron + curl are for the optional scheduled sync (see
# docker/entrypoint.sh) — a plain system cron job calling back into this
# same container's own API, nothing external.
RUN apt-get update -y && apt-get install -y openssl cron curl && rm -rf /var/lib/apt/lists/*

COPY package.json ./
COPY prisma ./prisma
RUN npm install

COPY . .
RUN npx prisma generate
RUN npm run build

EXPOSE 3000
# This project deliberately has no migration files (see prisma/schema.prisma).
# `db push` refuses non-interactively whenever a change *could* lose data —
# which includes swapping an index (e.g. igdbId's unique -> the per-user
# compound unique in the multi-user change). --accept-data-loss lets those
# through. Rebuilds here are always deliberate, so this is safe; just review
# schema changes before deploying.
RUN chmod +x docker/entrypoint.sh
CMD ["docker/entrypoint.sh"]
