# syntax=docker/dockerfile:1

# ── Dependencies (with devDependencies, needed to compile) ────────────────
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ── Build ────────────────────────────────────────────────────────────────
FROM deps AS build
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ── Runtime ──────────────────────────────────────────────────────────────
FROM node:24-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app

# gosu lets the entrypoint fix a root-owned volume and then drop to `node`.
RUN apt-get update \
    && apt-get install -y --no-install-recommends gosu \
    && rm -rf /var/lib/apt/lists/*

# Production dependencies only: no CLI, no test runner, no TypeScript.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# dist/main resolves ../public and ../../drizzle from the working directory,
# so both folders must sit next to package.json.
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY public ./public
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && mkdir -p /app/data

# The SQLite file lives here; mount a volume on /app/data to keep it.
# The entrypoint runs as root only long enough to chown the mount, then
# executes the server as the `node` user.
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/main"]

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
