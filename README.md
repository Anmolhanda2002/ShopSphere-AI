# ShopSphere AI

An AI-powered eCommerce platform: a customer website, an admin dashboard and an Expo mobile app, all served by one
Node.js backend with a 1,000+ product catalog, an LLM + RAG shopping assistant, real-time support chat and
voice-controlled shopping.

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Folder structure](#folder-structure)
- [Technology stack](#technology-stack)
- [Quick start (Docker)](#quick-start-docker)
- [Local installation](#local-installation)
- [Environment configuration](#environment-configuration)
- [AI, embeddings, RAG and speech](#ai-embeddings-rag-and-speech)
- [Payments](#payments)
- [Tests](#tests)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)

## Features

Backend capabilities (implemented in `backend/`; the client apps consume them):

- **Catalog** — hierarchical categories with category-specific filters, brands, products with embedded variants
  (size/colour/configuration, per-variant price and stock), faceted listing (brand, price, colour, size, material,
  gender, rating, discount, stock, attributes such as RAM/storage), 7 sort orders, natural-language search with typo
  tolerance and synonyms, SKU search, autocomplete, featured/trending/bestsellers/new arrivals, related and
  frequently-bought-together products, recommendations, SEO sitemap and robots.
- **Commerce** — guest and user carts (merged on login), wishlist, server-side coupon validation, standard/express
  shipping, tax-inclusive GST pricing in integer paise, idempotent order creation with atomic stock reservation,
  online payments (Razorpay or a sandbox gateway) verified only by server-side signature or signed webhooks,
  cash on delivery, cancellations, returns, refunds, invoices, order tracking, reviews with moderation and verified purchases.
- **Accounts** — JWT access tokens + rotating refresh tokens (httpOnly cookie on web, SecureStore on mobile), email
  verification, password reset, lockout, addresses, preferences, recently viewed, notifications (in-app, email, SMS,
  Expo push).
- **Admin** — dashboard and reports, product CRUD with CSV import/export, categories, brands, orders, returns, refunds,
  inventory with movement ledger and low-stock alerts, customers, coupons, scheduled promotions, CMS pages, home
  sections and banners, review moderation, roles & permissions (9 staff roles, backend-enforced), staff, audit logs,
  AI settings, knowledge base management, support inbox.
- **AI shopping assistant** — tool-calling agent over the live catalog, cart, wishlist and orders; product cards,
  comparisons and actions in responses; SSE streaming; conversation memory; LLM providers OpenAI-compatible, Groq,
  OpenRouter, Gemini or Ollama with fallback; works without any LLM via a deterministic engine.
- **RAG** — background ingestion of PDFs, text/markdown, articles and CMS policies → chunking → embeddings → vector
  search (in-process cosine k-NN or MongoDB Atlas Vector Search) with access control, reranking and cited sources.
- **Voice shopping** — spoken commands → validated, allowlisted actions: navigation, search, multi-turn filter
  refinement synced with URL and real result counts, sorting, cart/wishlist actions, comparisons, order status and
  policy questions, with confirmation for sensitive actions; optional server-side Whisper transcription.
- **Real-time support** — Socket.IO chat with rooms, typing, read receipts, presence, attachments, assignment,
  internal notes, AI-to-human handoff; Redis adapter for multiple instances.
- **Operations** — BullMQ queues with retries (in-process fallback without Redis), scheduled jobs, Redis caching,
  structured pino logging, rate limits, health/readiness endpoints, graceful shutdown, Swagger docs, Docker setup.

## Architecture

```
 customer-web (React/Vite :5173)   admin-panel (React/Vite :5174)   expo-app (React Native)
                 \                          |                          /
                  └──── REST /api/v1 · SSE · Socket.IO ───────────────┘
                                            │
                       backend (Express + Socket.IO + BullMQ workers :5000)
                       ├── catalog, cart, orders, payments, admin services
                       ├── AI agent + tools · RAG · voice intent engine
                       └── integrations: Razorpay, S3/R2, SMTP, Twilio, Expo push, LLM providers
                                   │                     │
                          MongoDB (source of truth)   Redis (queues, cache, socket adapter — optional)
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Folder structure

```
shopsphere-ai/
├── backend/                  Node.js API
│   ├── src/
│   │   ├── config/           env validation, MongoDB, Redis, logger
│   │   ├── models/           38 Mongoose models
│   │   ├── routes/           public/customer routes + admin routes
│   │   ├── controllers/  services/  validators/  middlewares/
│   │   ├── ai/               agents, tools, providers, embeddings, rag, memory, prompts, voice
│   │   ├── integrations/     payments, storage, email, sms, shipping
│   │   ├── queues/  jobs/  events/  sockets/
│   │   ├── seeders/          idempotent catalog + demo data
│   │   ├── docs/openapi.js   Swagger / OpenAPI document
│   │   └── app.js
│   ├── scripts/              test runner, in-memory dev DB, catalog/image verification
│   ├── tests/                Node test runner suites
│   ├── public/               seed images served at /static
│   ├── .env.example
│   └── server.js
├── frontend/
│   ├── customer-web/         customer storefront
│   └── admin-panel/          admin dashboard
├── mobile/expo-app/          Expo / React Native app
├── shared/
│   ├── constants/            order statuses, sort options, permissions, intents, navigation targets…
│   ├── api-contracts/        response envelope, auth & header conventions
│   └── documentation/        glossary and index
├── infrastructure/
│   ├── docker/               backend, customer-web, admin-panel Dockerfiles
│   ├── nginx/                SPA config, security headers, TLS reverse-proxy example
│   └── deployment/           production compose override, Mongo backup/restore, Atlas vector index
├── docs/                     architecture, schema, API, AI/RAG, voice, deployment, development
├── docker-compose.yml
└── README.md
```

## Technology stack

| Layer | Technologies |
|-------|--------------|
| Backend | Node.js 20, Express 4, Mongoose 9 (MongoDB 7), Socket.IO 4, BullMQ + ioredis, zod, pino, helmet, express-rate-limit, multer, nodemailer, pdf-parse, @aws-sdk/client-s3, swagger-ui-express |
| Customer web | React 18, Vite 5, React Router 6, TanStack Query, Zustand, axios, Tailwind CSS |
| Admin panel | React 18, Vite 5, React Router 6, TanStack Query + Table, Zustand, react-hook-form, zod, Recharts, socket.io-client, Tailwind CSS, Vitest |
| Mobile | Expo (expo-router), React Native, TanStack Query, Zustand, axios, socket.io-client, expo-secure-store, expo-notifications, expo-audio, expo-speech |
| AI | OpenAI-compatible / Groq / OpenRouter / Gemini / Ollama chat; local, OpenAI-compatible, Gemini or Ollama embeddings; in-process or Atlas vector search; Whisper-compatible STT |
| Infra | Docker, nginx, MongoDB, Redis |

## Quick start (Docker)

Requires Docker with Compose v2.24+.

```bash
cp backend/.env.example backend/.env        # optional: add AI keys etc.
docker compose up -d --build
docker compose exec backend npm run seed    # first run: 1,000+ products, demo users, knowledge base
```

- Website: http://localhost:5173
- Admin panel: http://localhost:5174 — `admin@shopsphere.local` / `Admin@12345`
- API docs: http://localhost:5000/api/docs
- Customer login: `customer@shopsphere.local` / `Customer@123`

More demo accounts (one per staff role, password `Staff@12345`) are listed in
[docs/DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md#demo-logins).

## Local installation

Prerequisites: Node.js 20, npm; MongoDB 7 (or none — see `dev:memory`); Redis 7 optional.

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env
npm run seed          # needs MongoDB at MONGODB_URI (default mongodb://127.0.0.1:27017/shopsphere)
npm run dev           # http://localhost:5000
#   or, without MongoDB installed:  npm run dev:memory   (downloads mongod, persists to backend/.data, auto-seeds)

# 2. Customer website
cd ../frontend/customer-web && npm install && cp .env.example .env && npm run dev     # :5173

# 3. Admin panel
cd ../admin-panel && npm install && cp .env.example .env && npm run dev               # :5174

# 4. Mobile app
cd ../../mobile/expo-app && npm install && cp .env.example .env && npm start
#   Android emulator: EXPO_PUBLIC_API_URL=http://10.0.2.2:5000 ; device: your LAN IP
```

**Database setup** — any MongoDB 7 instance: local `mongod`, `docker compose up -d mongo`, or Atlas
(set `MONGODB_URI`). Indexes are created automatically. **Redis setup** — optional; `docker compose up -d redis` and
set `REDIS_URL=redis://127.0.0.1:6379` to enable durable BullMQ queues, Redis cache and the Socket.IO adapter.

**Seeding** — `npm run seed` is idempotent; `npm run seed:reset -- --yes` wipes and re-seeds a non-production database;
`npm run verify:catalog` and `npm run validate:images` check the catalog.

## Environment configuration

Every backend variable is documented in [`backend/.env.example`](backend/.env.example) and validated at start-up by
`backend/src/config/env.js`. Key groups: runtime & CORS origins, MongoDB, JWT/encryption secrets, Redis, storage
(local/S3/R2), SMTP, SMS, payments, LLM, embeddings, vector store, speech-to-text, Expo push, seed admin.

Client apps only take public values:

| App | Variables |
|-----|-----------|
| customer-web | `VITE_API_URL` (API origin, no `/api/v1`) |
| admin-panel | `VITE_API_URL`, `VITE_SOCKET_URL` |
| expo-app | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL` |

## AI, embeddings, RAG and speech

- **AI provider** — set `AI_PROVIDER` (`openai-compatible`, `groq`, `openrouter`, `gemini`, `ollama`), `AI_MODEL`,
  `AI_API_KEY`, optional `AI_BASE_URL`; or configure provider, model, key (stored encrypted) and a fallback provider in
  **Admin → AI settings**. With `AI_PROVIDER=none` the assistant uses the rule-based engine.
- **Embeddings** — `EMBEDDING_PROVIDER=local` (default, offline) or `openai-compatible` / `gemini` / `ollama` with
  `EMBEDDING_MODEL`, `EMBEDDING_API_KEY`, `EMBEDDING_BASE_URL`. After changing models, rebuild the knowledge base
  (Admin → Knowledge → Rebuild).
- **RAG** — `VECTOR_DATABASE_PROVIDER=local` (in-process cosine search) or `atlas` (create the vector index from
  `infrastructure/deployment/atlas-vector-index.json`); tune `RAG_TOP_K`, `RAG_MIN_SCORE` or the AI settings. Upload
  PDFs/text or write articles in the admin knowledge base; CMS policy pages are synced automatically.
- **Speech recognition** — clients can recognise speech on-device; for server-side Whisper set
  `SPEECH_TO_TEXT_PROVIDER=groq` (or `openai-compatible`) and `SPEECH_TO_TEXT_API_KEY`.

See [docs/AI_RAG_ARCHITECTURE.md](docs/AI_RAG_ARCHITECTURE.md) and [docs/VOICE_ASSISTANT.md](docs/VOICE_ASSISTANT.md).

## Payments

- Development: `PAYMENT_PROVIDER=test` — sandbox gateway with Razorpay's contract
  (`/payments/create-order` → `/payments/test-gateway/authorize` → `/payments/verify`). Refused in production.
- Production: `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; webhook URL
  `https://<api-domain>/api/v1/payments/webhook/razorpay`.
- Cash on delivery: `COD_ENABLED=true`.

Orders are marked paid only after server-side signature or webhook verification; card data is never stored.

## Tests

```bash
cd backend && npm test        # mongodb-memory-server + real seeded catalog + Node's built-in test runner
cd shared && npm test         # shared constants match the backend
cd frontend/admin-panel && npm test   # Vitest (admin panel)
```

## Deployment

`docker-compose.yml` runs MongoDB, Redis, the backend and both web apps with health checks. For production use the
override in `infrastructure/deployment/docker-compose.prod.yml` behind the TLS reverse proxy in
`infrastructure/nginx/reverse-proxy.conf`. Full guide, scaling and backups: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Troubleshooting

| Problem | Solution |
|---------|----------|
| API exits with "Invalid environment configuration" | fix the listed variable (enum values must match `.env.example`) |
| API refuses to start in production | strong secrets (≥ 32 chars, not `dev-…`) and `PAYMENT_PROVIDER=razorpay` are required |
| CORS errors in the browser | the app origin must match `CLIENT_URL` / `ADMIN_URL` or be in `EXTRA_CORS_ORIGINS` |
| Cannot connect to MongoDB | check `MONGODB_URI`, or use `npm run dev:memory` |
| `/health/ready` 503 | MongoDB or the configured Redis is down |
| Assistant answers but never uses the LLM | check `GET /api/v1/ai/health` and the AI settings |
| Mobile app cannot reach the API | use `10.0.2.2` (Android emulator) or the LAN IP, not `localhost` |

More in [docs/DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md#7-troubleshooting).

## Documentation

| Document | |
|----------|-|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | system design, backend layers, real-time, jobs, security |
| [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | collections, fields, indexes |
| [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) | REST endpoints, permissions, Socket.IO events (Swagger at `/api/docs`) |
| [AI_RAG_ARCHITECTURE.md](docs/AI_RAG_ARCHITECTURE.md) | assistant, tools, providers, embeddings, RAG |
| [VOICE_ASSISTANT.md](docs/VOICE_ASSISTANT.md) | voice pipeline, intents, filter state, safety |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Docker, production, scaling, backups |
| [DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md) | setup, seeding, demo logins, tests, troubleshooting |
| [shared/api-contracts](shared/api-contracts/README.md) | response envelope, auth and header conventions |
