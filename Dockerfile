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

# Production dependencies only: no CLI, no test runner, no TypeScript.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# dist/main resolves ../public and ../../drizzle from the working directory,
# so both folders must sit next to package.json.
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY public ./public

# The SQLite file lives here; mount a volume on /app/data to keep it.
RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/main"]
