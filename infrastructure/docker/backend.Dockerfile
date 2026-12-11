# syntax=docker/dockerfile:1
# ShopSphere AI — backend API (Express + Socket.IO + BullMQ workers in one process)
# Build context: repository root
#   docker build -f infrastructure/docker/backend.Dockerfile -t shopsphere-backend .

# ---- dependencies (production only) ----
FROM node:20-alpine AS deps
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---- runtime ----
FROM node:20-alpine AS runtime
ENV NODE_ENV=production \
    PORT=5000
WORKDIR /app

# tini = PID 1 that forwards SIGTERM so the server's graceful shutdown runs
RUN apk add --no-cache tini

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node backend/package.json backend/server.js ./
COPY --chown=node:node backend/src ./src
COPY --chown=node:node backend/public ./public
COPY --chown=node:node backend/scripts ./scripts

# Local upload storage (mount a volume here, or use STORAGE_PROVIDER=s3|r2)
RUN mkdir -p /app/uploads && chown node:node /app/uploads

# Run as the unprivileged "node" user that ships with the official image
USER node

EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]
