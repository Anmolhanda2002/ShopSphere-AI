# syntax=docker/dockerfile:1
# ShopSphere AI — customer website (React + Vite) served by unprivileged nginx
# Build context: repository root
#   docker build -f infrastructure/docker/customer-web.Dockerfile \
#     --build-arg VITE_API_URL=https://api.example.com -t shopsphere-customer-web .
# VITE_* values are baked into the static bundle at build time — they must be public values only.

# ---- build ----
FROM node:20-alpine AS build
WORKDIR /repo
# shared/ is copied so relative imports of the shared constants package keep working
COPY shared ./shared
COPY frontend/customer-web/package*.json ./frontend/customer-web/
WORKDIR /repo/frontend/customer-web
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
COPY frontend/customer-web ./

ARG VITE_API_URL=http://localhost:5000
ARG VITE_SOCKET_URL=${VITE_API_URL}
ENV VITE_API_URL=${VITE_API_URL} \
    VITE_SOCKET_URL=${VITE_SOCKET_URL}
RUN npm run build

# ---- serve ----
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY infrastructure/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY infrastructure/nginx/spa.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/frontend/customer-web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
