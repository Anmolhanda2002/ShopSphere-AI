# Architecture

ShopSphere AI is a monorepo with **three client applications and one shared backend**. The clients
never talk to each other or to the database; everything goes through the versioned REST API
(`/api/v1`) and an authenticated Socket.IO channel.

```
                    ┌──────────────────────┐   ┌──────────────────────┐   ┌──────────────────────┐
                    │ frontend/customer-web│   │ frontend/admin-panel │   │  mobile/expo-app     │
                    │ React + Vite  :5173  │   │ React + Vite  :5174  │   │  Expo / React Native │
                    └──────────┬───────────┘   └──────────┬───────────┘   └──────────┬───────────┘
                               │ HTTPS (REST, SSE)  +  WebSocket (Socket.IO)          │
                               └───────────────────────────┼──────────────────────────┘
                                                           ▼
                    ┌──────────────────────────────────────────────────────────────────┐
                    │ backend/  Node.js + Express 4 + Socket.IO 4            :5000     │
                    │  routes → validators (zod) → controllers → services → models    │
                    │  ai/ (assistant, tools, RAG, voice)   queues/ jobs/ (BullMQ)     │
                    │  integrations/ (payments, storage, email, sms, shipping)         │
                    └───────┬───────────────────────┬──────────────────────┬───────────┘
                            ▼                       ▼                      ▼
                     MongoDB (source of truth)   Redis (optional)     External providers
                     products, orders, users,    BullMQ queues,       LLM (OpenAI-compatible,
                     knowledge chunks + vectors  cache, Socket.IO     Groq, OpenRouter, Gemini,
                                                 adapter              Ollama), Razorpay, SMTP,
                                                                      Twilio, S3/R2, Expo push
```

## Applications

| Folder | Stack (from its package.json) | Talks to the API via |
|--------|-------------------------------|----------------------|
| `backend/` | Node.js ≥ 18 (Docker image uses Node 20), Express 4, Mongoose 9, Socket.IO 4, BullMQ, ioredis, zod, pino, swagger-ui-express | — |
| `frontend/customer-web/` | React 18, Vite 5 (dev server port 5173), React Router 6, TanStack Query, Zustand, axios, Tailwind | `VITE_API_URL` |
| `frontend/admin-panel/` | React 18, Vite 5 (dev server port 5174), React Router 6, TanStack Query/Table, Zustand, react-hook-form + zod, Recharts, Tailwind, socket.io-client | `VITE_API_URL`, `VITE_SOCKET_URL` |
| `mobile/expo-app/` | Expo (expo-router), React Native, TanStack Query, Zustand, axios, socket.io-client, expo-secure-store, expo-notifications, expo-audio, expo-speech | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL` |
| `shared/` | Dependency-free ES module: shared constants + API contract | imported by clients |
| `infrastructure/` | Dockerfiles, nginx configs, deployment overrides, backup scripts | — |

`VITE_API_URL` / `EXPO_PUBLIC_API_URL` hold the API **origin** (e.g. `http://localhost:5000`); clients append `/api/v1`.

## Backend layout (`backend/src`)

| Folder | Responsibility |
|--------|----------------|
| `config/` | `env.js` (zod-validated environment, production safety checks), `db.js` (Mongoose connection pool), `redis.js` (optional ioredis client), `logger.js` (pino) |
| `routes/` | `index.js` (public + customer API), `admin.js` (staff API; every route requires a staff user **and** a specific permission) |
| `validators/` | zod schemas for params/query/body; parsed values replace the originals so unknown keys never reach services |
| `middlewares/` | auth (`authenticate`, `optionalAuth`, `requireStaff`, `requirePermission`), rate limiters, upload (multer + magic-number checks), Mongo operator sanitizing, request id + timeout, error handler |
| `controllers/` | thin HTTP adapters: `auth`, `catalog`, `shop` (cart/wishlist/checkout/orders/payments/reviews), `account` (profile/addresses/notifications/CMS/support), `ai` (chat/voice), `admin` |
| `services/` | business logic: products & search (`productSearchService`, `queryParser`, `catalogVocabulary`), cart, pricing, coupons, orders, payments, inventory, promotions, reviews, recommendations, notifications, support, analytics, SEO, audit, tokens, cache |
| `models/` | 38 Mongoose models (+ embedded `ProductVariant` and `OrderItem` schemas) (see [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md)) |
| `ai/` | `agents/shoppingAgent.js`, `tools/`, `providers/`, `embeddings/`, `rag/`, `memory/`, `prompts/`, `voice/` (see [AI_RAG_ARCHITECTURE.md](./AI_RAG_ARCHITECTURE.md), [VOICE_ASSISTANT.md](./VOICE_ASSISTANT.md)) |
| `integrations/` | `payments/` (Razorpay, sandbox `test` gateway), `storage/` (local, S3, R2), `email/` (nodemailer SMTP), `sms/` (Twilio), `shipping/` |
| `queues/` | `queueFactory.js` — BullMQ when `REDIS_URL` is set, otherwise an in-process queue with the same API, retries and exponential backoff |
| `jobs/` | `scheduler.js` — repeatable maintenance jobs |
| `events/` | in-process event bus (`order.created`, `order.status_changed`, `payment.captured`, `payment.failed`, `return.decided`, `refund.initiated`, `stock.changed`, `price.changed`, `support.reply`, …) consumed by the notification service |
| `sockets/` | Socket.IO server, JWT handshake auth, rooms, optional Redis adapter |
| `seeders/` | idempotent seeders (1,000+ products, users, staff, coupons, CMS, orders, reviews, knowledge base) |
| `docs/openapi.js` | OpenAPI 3 document served at `/api/docs` (Swagger UI) and `/api/docs.json` |

### Request pipeline (`src/app.js`)

1. `requestContext` — assigns/echoes `X-Request-Id`, reads `X-Guest-Id`.
2. `pino-http` structured access logging (health checks excluded).
3. `helmet` (CSP, cross-origin resource policy for images), `cors` (allowlist: `CLIENT_URL`, `ADMIN_URL`, `EXTRA_CORS_ORIGINS`; requests without `Origin`, e.g. mobile, are allowed), `compression` (disabled for SSE streams), `cookie-parser`.
4. Raw body parser for `/api/v1/payments/webhook*` (signature verification), JSON (1 MB) and urlencoded parsers, Mongo operator sanitizer.
5. Static: `/uploads` (local storage, 30-day cache, non-images forced to download) and `/static` (seed images in `backend/public`).
6. `/health` (liveness) and `/health/ready` (MongoDB + Redis readiness, 503 when degraded).
7. `/sitemap.xml`, `/robots.txt` generated from the live catalog for the storefront.
8. `/api/docs` (Swagger UI), `/api/docs.json`.
9. `/api/v1` → global rate limit (300 req/min/IP) → 30 s request timeout → routers.
10. 404 handler and the central error handler (consistent envelope, no stack traces).

`server.js` sets HTTP request/header timeouts, starts Socket.IO, the notification listeners and the job
scheduler, and performs a graceful shutdown on `SIGTERM`/`SIGINT` (stop scheduler → close HTTP server →
close queues → close Redis → disconnect MongoDB, forced exit after 15 s).

## Cross-cutting design decisions

* **Money** is stored and returned as integer paise; prices are tax-inclusive (GST in basis points on categories and order items).
* **Variants are embedded** in `Product` (bounded set), and stock lives on `Product.variants[].stock` so it can be reserved atomically with a positional update at checkout. `Inventory` holds per-variant warehouse/supplier/threshold metadata; `InventoryMovement` is the stock ledger.
* **Denormalised listing fields** (`price`, `maxPrice`, `discountPercent`, `totalStock`, `inStock`, `colors`, `sizes`, `attrs`) are recomputed from variants on validate, so listing queries are single indexed reads with facets.
* **Order lines and the shipping address are snapshots** embedded in the order, so later product/address edits never change history.
* **Payments** are confirmed only by a server-verified provider signature or a signed webhook; webhook event ids are de-duplicated (`WebhookEvent` unique index).
* **Authorization** is enforced on the backend: `requireStaff` + `requirePermission(...)` on every admin route. Role → permission mappings are stored in the `Role` collection (editable by `roles:manage`).
* **Auth tokens**: short-lived JWT access tokens; refresh tokens are hashed, rotated on use, and grouped by family so reuse of a rotated token revokes the family. Web gets the refresh token in an httpOnly `SameSite=Strict` cookie; mobile receives it in the body.
* **Redis is optional and never the source of truth.** Without `REDIS_URL` the cache, queues and scheduler fall back to in-process implementations (single instance, non-durable jobs). With it: BullMQ queues, repeatable job schedulers (one schedule across instances), Redis cache and the Socket.IO Redis adapter for horizontal scaling.
* **AI never invents catalog facts**: product, price, stock, cart and order data come only from tools that query MongoDB; policies come from RAG retrieval. Without an LLM key, a deterministic rule-based engine answers using the same tools.

## Real-time (Socket.IO)

Clients connect to the API origin with `auth: { token: <accessToken> }`. On connection each socket joins
`user:<id>`; staff with `support:read` also join `staff`. Support conversations use per-conversation rooms
(`conversation:<id>`). MongoDB stores every message (`ChatMessage`); sockets only deliver. Reconnection uses
Socket.IO connection-state recovery (2 minutes) and client message ids for de-duplication. Event names are
listed in [API_DOCUMENTATION.md](./API_DOCUMENTATION.md#socketio).

## Background work

| Queue | Producer | Work | Retry policy |
|-------|----------|------|--------------|
| `rag-ingestion` | knowledge uploads / sync / reindex | extract → normalise → chunk → embed → store vectors | 3 attempts, 3 s exponential backoff, concurrency 2 |
| `notifications` | `notificationService.notify` (event bus listeners, admin broadcasts, alerts) | out-of-band delivery: email, SMS, Expo push (in-app record + socket event are created synchronously) | 3 attempts, 5 s backoff |
| `maintenance` | scheduler | `publish-scheduled` (1 min), `promotions` (1 min), `expire-unpaid-orders` (5 min; cancels online-payment orders unpaid after 30 min), `low-stock-alerts` (30 min) | 2 attempts, 5 s backoff |
| `reports` | `POST /admin/reports/sales/email` | build sales CSV and email it | 3 attempts, 10 s backoff |

With Redis, the maintenance schedule is registered with BullMQ `upsertJobScheduler` so only one schedule exists
across all API instances; without Redis, `setInterval` timers enqueue into the in-process queue.

## Security summary

helmet + CSP, CORS allowlist, rate limits (global, auth, sensitive, AI, voice, webhook), zod validation on every
route, Mongo operator sanitizing, bcrypt (cost 12) password hashing, account lockout after 5 failed logins,
hashed reset/verification tokens, AES-256-GCM encryption of AI provider keys stored in the DB, file-type
magic-number checks on uploads with unguessable storage keys, refusal to start in production with weak secrets
or the sandbox payment gateway, audit logs for staff actions, and AI/voice actions restricted to allowlisted
intents, tools and navigation targets with explicit confirmation for sensitive actions.
