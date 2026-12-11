# Deployment

## Components

| Component | Image / runtime | Port | State |
|-----------|-----------------|------|-------|
| backend | `infrastructure/docker/backend.Dockerfile` (node:20-alpine, non-root `node` user, tini) | 5000 | stateless except `/app/uploads` when `STORAGE_PROVIDER=local` |
| customer-web | `infrastructure/docker/customer-web.Dockerfile` (Vite build → nginx-unprivileged) | 8080 in container | static |
| admin-panel | `infrastructure/docker/admin-panel.Dockerfile` (Vite build → nginx-unprivileged) | 8080 in container | static |
| MongoDB | `mongo:7.0` or MongoDB Atlas | 27017 | **source of truth** |
| Redis | `redis:7-alpine` (AOF, `noeviction`) or a managed Redis | 6379 | queues, cache, socket fan-out (not a source of truth) |
| mobile | built with Expo / EAS (not containerised) | — | — |

All Dockerfiles use the **repository root as build context** (shared `.dockerignore` at the root).

## Docker Compose (single host)

```bash
cp backend/.env.example backend/.env     # optional for local; required (with real secrets) for production
docker compose up -d --build
docker compose ps                        # wait until every service is "healthy"
docker compose exec backend npm run seed # first deployment only (idempotent)
```

| URL | Service |
|-----|---------|
| http://localhost:5173 | customer website |
| http://localhost:5174 | admin panel |
| http://localhost:5000/api/docs | API + Swagger |
| http://localhost:5000/health/ready | readiness |

How `docker-compose.yml` is wired:

* `backend` loads `backend/.env` if present (`env_file … required: false`, Compose ≥ 2.24) and then **overrides**
  `MONGODB_URI=mongodb://mongo:27017/shopsphere`, `REDIS_URL=redis://redis:6379`, `CLIENT_URL`, `ADMIN_URL`,
  `PUBLIC_API_URL`, `NODE_ENV` (default `development`, so the sandbox payment gateway and demo staff accounts work locally).
* The web apps receive `VITE_API_URL` / `VITE_SOCKET_URL` as **build args** = `PUBLIC_API_URL` — the origin the
  *browser* uses, not the container hostname. Changing it requires `docker compose build customer-web admin-panel`.
* Health checks: mongo (`mongosh ping`), redis (`redis-cli ping`), backend (`/health/ready`), web apps (`/healthz`).
  `depends_on: condition: service_healthy` orders start-up: mongo + redis → backend → web apps.
* Volumes: `mongo-data`, `redis-data`, `uploads` (backend `/app/uploads`).
* Root `.env` (optional) can override `PUBLIC_API_URL`, `CLIENT_URL`, `ADMIN_URL`, `NODE_ENV`, `LOG_LEVEL` and the host
  ports `API_PORT`, `CUSTOMER_WEB_PORT`, `ADMIN_PANEL_PORT`, `MONGO_PORT`, `REDIS_PORT`.

## Production on a single VM

1. Point DNS for e.g. `shop.example.com`, `admin.example.com`, `api.example.com` at the server.
2. `backend/.env` — at minimum:
   ```env
   NODE_ENV=production
   JWT_ACCESS_SECRET=<64 random hex chars>
   JWT_REFRESH_SECRET=<64 random hex chars, different>
   ENCRYPTION_KEY=<64 random hex chars>       # keep stable: it decrypts AI keys saved in the admin panel
   PAYMENT_PROVIDER=razorpay
   RAZORPAY_KEY_ID=...  RAZORPAY_KEY_SECRET=...  RAZORPAY_WEBHOOK_SECRET=...
   SEED_ADMIN_PASSWORD=<strong password>
   EMAIL_HOST=... EMAIL_USER=... EMAIL_PASSWORD=... EMAIL_FROM=...
   ```
   Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
   The API **refuses to start** in production with secrets shorter than 32 characters or starting with `dev-`,
   and with `PAYMENT_PROVIDER=test`.
3. Root `.env`:
   ```env
   PUBLIC_API_URL=https://api.example.com
   CLIENT_URL=https://shop.example.com
   ADMIN_URL=https://admin.example.com
   ```
4. Start with the production override (binds app ports to 127.0.0.1, hides MongoDB/Redis ports, `NODE_ENV=production`,
   `restart: always`, log rotation):
   ```bash
   docker compose -f docker-compose.yml -f infrastructure/deployment/docker-compose.prod.yml up -d --build
   docker compose exec backend npm run seed     # creates roles, super admin and the catalog on an empty DB
   ```
5. Put the TLS reverse proxy in front: [`infrastructure/nginx/reverse-proxy.conf`](../infrastructure/nginx/reverse-proxy.conf)
   (HTTP→HTTPS, Socket.IO upgrade on `/socket.io/`, unbuffered SSE for `/api/v1/ai/chat/stream`, 12 MB body limit,
   `/sitemap.xml` and `/robots.txt` on the storefront domain proxied to the API). Obtain certificates with certbot.
6. Razorpay dashboard → webhook URL `https://api.example.com/api/v1/payments/webhook/razorpay`, secret =
   `RAZORPAY_WEBHOOK_SECRET`, events `payment.captured`, `payment.failed`, `refund.processed`.

Notes:

* The API sets `trust proxy` to **1 hop**: keep exactly one proxy in front of it so rate limits see real client IPs.
* Web refresh cookies are `Secure` in production → the sites must be served over HTTPS.
* The storefront and admin are separate origins; both must be in `CLIENT_URL` / `ADMIN_URL` (or `EXTRA_CORS_ORIGINS`).

## Managed / PaaS deployment

The backend is a plain Node process (`node server.js`, port `PORT`) and runs on any container platform (Render,
Railway, Fly.io, ECS, Cloud Run, Kubernetes):

* Build with `infrastructure/docker/backend.Dockerfile` from the repo root.
* Liveness probe `GET /health`, readiness probe `GET /health/ready`.
* Send `SIGTERM` for shutdown; the server drains for up to 15 s (set the platform grace period ≥ 20 s).
* Platforms that do not support WebSockets fall back to Socket.IO long-polling — enable sticky sessions in that case.
* **Uploads**: with more than one instance or an ephemeral filesystem use `STORAGE_PROVIDER=s3` or `r2`
  (`STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_ENDPOINT` for R2/MinIO, `STORAGE_REGION`,
  `STORAGE_PUBLIC_URL`).
* The web apps are static: build them with `VITE_API_URL=https://api.example.com npm run build` and host `dist/` on
  any static host/CDN with an SPA fallback to `index.html` (as in [`infrastructure/nginx/spa.conf`](../infrastructure/nginx/spa.conf)).

### Scaling out

| Concern | Requirement for > 1 API instance |
|---------|----------------------------------|
| Background jobs | `REDIS_URL` must be set — BullMQ queues are shared and the maintenance schedule is registered once with `upsertJobScheduler`. Without Redis every instance runs its own in-process timers and queues |
| Socket.IO | `REDIS_URL` enables the Redis adapter so events reach clients on any instance; use sticky sessions if long-polling is possible |
| Cache | Redis cache is shared; the in-memory fallback is per instance |
| Uploads | S3/R2 storage |
| Presence | online status is tracked per instance (best effort) |

Every API instance also runs the queue workers (rag-ingestion, notifications, maintenance, reports); there is no
separate worker process.

## MongoDB

* Use a replica set (Atlas or self-hosted) in production. Connection pool size: `MONGODB_POOL_SIZE` (default 20).
* Indexes declared in the models are created by Mongoose at start-up; see [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md).
* **Atlas Vector Search** (optional, `VECTOR_DATABASE_PROVIDER=atlas`): create the index from
  [`infrastructure/deployment/atlas-vector-index.json`](../infrastructure/deployment/atlas-vector-index.json)
  (adjust `numDimensions` — `GET /api/v1/admin/knowledge/vector-index` prints the exact definition), then
  `POST /api/v1/admin/knowledge/rebuild`.

## Redis

Use `maxmemory-policy noeviction` (BullMQ requirement) and persistence (AOF) so queued jobs survive restarts.
Redis is never the source of truth: losing it loses only pending jobs, cache entries and socket fan-out.

## External services (all optional except payments in production)

| Service | Variables | Without it |
|---------|-----------|-----------|
| LLM | `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL` (or the admin panel) | deterministic rule-based assistant |
| Embeddings | `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_API_KEY`, `EMBEDDING_BASE_URL` | built-in `local-hash-v1` embedder |
| Speech-to-text | `SPEECH_TO_TEXT_PROVIDER`, `SPEECH_TO_TEXT_API_KEY`, … | on-device recognition only |
| Email | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASSWORD`, `EMAIL_FROM` | emails rendered (JSON transport) but not sent — password reset/verification mails will not arrive |
| SMS | `SMS_PROVIDER=twilio`, `SMS_ACCOUNT_SID`, `SMS_API_KEY`, `SMS_FROM` | SMS skipped |
| Push | Expo push service; `EXPO_PUSH_ACCESS_TOKEN` if enhanced security is on | in-app + socket notifications only |
| Payments | `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_*` | production refuses to start with the sandbox gateway; COD via `COD_ENABLED` |

## Backup and recovery

* **MongoDB** — Atlas: enable continuous cloud backups / point-in-time restore. Self-hosted (compose):
  ```bash
  ./infrastructure/deployment/backup-mongo.sh /var/backups/shopsphere     # gzip archive, keeps newest 14 (KEEP=…)
  ./infrastructure/deployment/restore-mongo.sh /var/backups/shopsphere/shopsphere-<timestamp>.archive.gz
  ```
  Schedule the backup nightly with cron and copy archives off the host (object storage).
* **Uploads** — local volume: archive the `shopsphere_uploads` volume (command in `backup-mongo.sh`); S3/R2: enable
  bucket versioning / replication.
* **Secrets** — store `backend/.env` in a secret manager. Losing `ENCRYPTION_KEY` makes AI provider keys saved in the
  admin panel unreadable (re-enter them); rotating JWT secrets signs everyone out.
* **Knowledge base** — fully derivable: after a restore run `POST /api/v1/admin/knowledge/rebuild`.
* **Redis** — no backup required.
* Test restores regularly into a staging environment (`docker compose -p shopsphere-restore …`).

## Mobile app release

Configure `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_SOCKET_URL` with the public HTTPS API origin, then build with Expo
(EAS Build or `npx expo export`). Push notifications require an Expo project with credentials; devices register
their Expo push tokens through `POST /api/v1/users/me/push-tokens`.

## Production checklist

- [ ] Strong `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, `SEED_ADMIN_PASSWORD`
- [ ] `NODE_ENV=production`, `PAYMENT_PROVIDER=razorpay` with keys and webhook secret
- [ ] HTTPS on all three domains; `CLIENT_URL`, `ADMIN_URL`, `PUBLIC_API_URL` set to the HTTPS origins
- [ ] Web apps built with the production `VITE_API_URL`
- [ ] MongoDB replica set with backups; Redis with `noeviction` + AOF
- [ ] `STORAGE_PROVIDER=s3|r2` if more than one instance or ephemeral disk
- [ ] SMTP configured (password reset, verification, order emails)
- [ ] MongoDB/Redis not exposed publicly; app ports bound to localhost behind the proxy
- [ ] Seed run once (`npm run seed`) and the super admin password changed
- [ ] Monitoring on `/health/ready`, log shipping for the JSON logs (pino)
