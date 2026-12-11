# Development guide

## Prerequisites

| Tool | Version | Needed for |
|------|---------|-----------|
| Node.js | 20 LTS recommended (backend `engines`: ≥ 18; the Docker image uses Node 20) | everything |
| npm | bundled with Node | |
| MongoDB | 7.x local, Docker, or Atlas | backend (or use `npm run dev:memory`, no install needed) |
| Redis | 7.x (optional) | durable BullMQ queues, cache, Socket.IO adapter |
| Docker + Compose v2.24+ | optional | `docker compose up` |
| Expo Go / Android Studio / Xcode | optional | running the mobile app |

## Repository layout

```
shopsphere-ai/
├── backend/                 Express API, Socket.IO, AI/RAG/voice, seeders, tests
├── frontend/customer-web/   customer storefront (React + Vite, :5173)
├── frontend/admin-panel/    admin dashboard (React + Vite, :5174)
├── mobile/expo-app/         Expo / React Native customer app
├── shared/                  shared constants + API contract (ES module)
├── infrastructure/          Dockerfiles, nginx, deployment overrides, backup scripts
├── docs/                    this documentation
└── docker-compose.yml
```

## 1. Backend

```bash
cd backend
npm install
cp .env.example .env          # defaults work for local development
```

Start a database, then the API:

```bash
# Option A — your own MongoDB (and optionally Redis)
#   MONGODB_URI=mongodb://127.0.0.1:27017/shopsphere   (default)
#   REDIS_URL=redis://127.0.0.1:6379                    (optional)
npm run seed                  # first time: catalog, users, staff, coupons, CMS, orders, reviews, knowledge base
npm run dev                   # nodemon, http://localhost:5000

# Option B — zero install: downloads and runs a real mongod via mongodb-memory-server
npm run dev:memory            # persistent data in backend/.data/db on port 27018 (MONGO_PORT to change);
                              # seeds automatically when the catalog has < 1,000 products

# Option C — only infrastructure in Docker
docker compose up -d mongo redis      # from the repository root, then Option A with REDIS_URL set
```

Check it: `http://localhost:5000/health/ready`, Swagger UI at `http://localhost:5000/api/docs`.

### Backend scripts (`backend/package.json`)

| Script | What it does |
|--------|--------------|
| `npm start` | `node server.js` |
| `npm run dev` | `nodemon server.js` |
| `npm run dev:memory` | `scripts/devWithMemoryDb.js` — mongodb-memory-server with persistent data, auto-seed, then the API |
| `npm run seed` | `src/seeders/seedAll.js` — full, **idempotent** seed (safe to re-run) |
| `npm run seed:reset -- --yes` | deletes **all** collections and re-seeds; refused in production and without `--yes` (or `SEED_CONFIRM_RESET=true`) |
| `npm run verify:catalog` | verifies ≥ 1,000 unique, valid, active products with valid category/brand references |
| `npm run validate:images` | validates every product/variant/category/brand/banner image (`--fix` replaces broken ones with the local fallback image) |
| `npm run seed:smoke` | seeds twice into a throwaway in-memory DB (repeatability), then verifies catalog, images and knowledge indexing |
| `npm test` | full test suite (see below) |
| `npm run lint` | `eslint src tests` — note: no ESLint config file exists in `backend/` yet, so this needs one before it can run |

Individual seeders can be run on their own, e.g. `node src/seeders/seedUsers.js` or `node src/seeders/seedProducts.js`.

## 2. Seed data

`npm run seed` runs, in order: admin & roles → customers → categories → brands → products → coupons → content →
orders → reviews → knowledge-base sync (CMS pages, category and brand descriptions are chunked and embedded).
It fails loudly if fewer than 1,000 unique products (by SKU and by name) exist afterwards.

* **Catalog**: 9 root categories (Fashion, Footwear, Electronics, Home and Kitchen, Beauty and Personal Care,
  Sports and Fitness, Books and Stationery, Accessories, Toys and Games) with subcategories, brands, 1,000+ products
  with variants, inventory records and generated SVG product art served from `/static`.
* **Coupons**: `WELCOME10` (10 % first order, max ₹300), `FLAT200` (₹200 off above ₹1,499), `FASHION15`, `GADGET5`,
  `NIKE12`, `LIMITED50` (first 100 orders), `EXPIRED20` (expired, for testing).
* **CMS**: about, shipping/return/refund/cancellation/payment policies, warranty, size guide, FAQ, privacy, terms,
  contact pages; home sections; banners; site settings.
* Seed orders and reviews for dashboards, recommendations and verified-purchase checks.

### Demo logins

| Account | Email | Password | Where |
|---------|-------|----------|-------|
| Super Admin | `admin@shopsphere.local` (`SEED_ADMIN_EMAIL`) | `Admin@12345` (`SEED_ADMIN_PASSWORD`) | admin panel |
| Admin | `ops@shopsphere.local` | `Staff@12345` | admin panel |
| Product Manager | `products@shopsphere.local` | `Staff@12345` | admin panel |
| Order Manager | `orders@shopsphere.local` | `Staff@12345` | admin panel |
| Inventory Manager | `inventory@shopsphere.local` | `Staff@12345` | admin panel |
| Customer Support | `support@shopsphere.local` | `Staff@12345` | admin panel |
| Marketing Manager | `marketing@shopsphere.local` | `Staff@12345` | admin panel |
| Content Manager | `content@shopsphere.local` | `Staff@12345` | admin panel |
| Analyst | `analyst@shopsphere.local` | `Staff@12345` | admin panel |
| Customer | `customer@shopsphere.local` | `Customer@123` | website / mobile app |

40 more customers are generated with `@example.com` addresses and the password `Customer@123`.
Demo staff accounts are **not** created when `NODE_ENV=production`; only the super admin is, from
`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` — set a strong password before seeding a shared environment.

### Payments in development

`PAYMENT_PROVIDER=test` (default) enables a sandbox gateway with the same contract as Razorpay: create the provider
order with `POST /payments/create-order`, simulate the hosted page with
`POST /payments/test-gateway/authorize {providerOrderId, outcome: "success" | "failure"}`, then send the returned
signature to `POST /payments/verify`. Webhooks are signed with `TEST_GATEWAY_SECRET` (header `X-Webhook-Signature`).
Cash on delivery works when `COD_ENABLED=true`.

## 3. Web apps

```bash
cd frontend/customer-web && npm install && cp .env.example .env && npm run dev   # http://localhost:5173
cd frontend/admin-panel  && npm install && cp .env.example .env && npm run dev   # http://localhost:5174
```

* `VITE_API_URL` = API origin without `/api/v1` (default `http://localhost:5000`). The admin panel also reads
  `VITE_SOCKET_URL` (defaults to the API URL). `VITE_*` values are bundled into the browser — never put secrets there.
* Both dev servers use `strictPort`; they must run on 5173 / 5174 or the API's CORS allowlist (`CLIENT_URL`,
  `ADMIN_URL`, `EXTRA_CORS_ORIGINS`) must be updated.
* `npm run build` → `dist/`; `npm run preview` serves the build on the same port. The admin panel has `npm test` (Vitest).

## 4. Mobile app

```bash
cd mobile/expo-app
npm install
cp .env.example .env
npm start            # Expo dev server (a = Android, i = iOS, w = web)
```

`EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_SOCKET_URL` must be reachable from the device:
Android emulator → `http://10.0.2.2:5000`; physical device → your machine's LAN IP (e.g. `http://192.168.1.20:5000`).
The mobile app does not send an `Origin` header, so CORS needs no change. App scheme: `shopsphere`.

## 5. Tests

```bash
cd backend
npm test                                   # all suites
npm test -- tests/auth.test.js             # selected files
```

`npm test` (`scripts/runTests.js`):

1. starts a throwaway MongoDB with **mongodb-memory-server** (the first run downloads a MongoDB binary and needs network),
2. seeds the **real 1,000+ product catalog** once,
3. runs `tests/*.test.js` with **Node's built-in test runner** (`node --test --test-concurrency=1`, 120 s per test),
   forcing `NODE_ENV=test`, `PAYMENT_PROVIDER=test`, `AI_PROVIDER=none`, `EMBEDDING_PROVIDER=local`, `LOG_LEVEL=silent`,
4. stops the database and exits with the runner's status.

Jest is listed in devDependencies but not used (its VM sandbox is incompatible with the MongoDB driver). HTTP calls
use supertest against `createApp()`.

| Suite | Covers |
|-------|--------|
| `unit.test.js` | integer-paise money & GST math, filter-state merge/serialisation/navigation allowlist, spoken numbers, chunking, local embeddings |
| `auth.test.js` | register/login/me, duplicates, weak passwords, lockout, refresh rotation + reuse detection, cookie refresh with CSRF header, password reset, email verification, staff vs customer access, per-role permissions |
| `catalog.test.js` | ≥ 1,000 products, pagination, combined filters, sort aliases, category facets, natural-language search ("black t-shirt", "Nike running shoes", "laptop with 16GB RAM"…), typo tolerance, SKU search, autocomplete, admin category/product CRUD, CSV import errors |
| `commerce.test.js` | guest cart, stock limits, coupons, checkout totals, COD stock reservation, online payment signature verification, failed payments, idempotent webhooks, returns & refunds, dashboard stats, verified-purchase moderated reviews |
| `ai.test.js` | voice → validated actions with backend-synced counts, multi-turn filter refinement, navigation, confirmation enforcement, voice add-to-cart, clarification, schema rejection of arbitrary routes/code, rule-based assistant tools, order ownership, RAG answers with sources, knowledge upload → indexing → retrieval with internal-doc isolation, API keys never returned, provider failure fallback |

Other checks: `cd shared && npm test` verifies `shared/constants` still matches the backend constants
(requires `backend/node_modules`).

## 6. Working on the code

* **Add an endpoint**: zod schema in `src/validators` → controller method → route in `src/routes/index.js`
  (or `admin.js` with `can(P.SOME_PERMISSION)`) → entry in `src/docs/openapi.js` → test in `tests/`.
* **Add a permission**: `PERMISSIONS` + `ROLE_DEFINITIONS` in `src/constants/index.js`, re-run `npm run seed`
  (adds the permission; existing custom role permissions are kept), mirror it in `shared/constants`.
* **Add an AI tool**: implement it in `src/ai/tools/index.js` (description + JSON-schema parameters + execute),
  absorb its structured result in `shoppingAgent.absorb`, and extend the rule engine if it should work without an LLM.
* **Add a voice intent**: `INTENTS` + `RISK` in `intentSchema.js`, detection in `ruleIntentEngine.js`, handling in
  `voiceService.interpret` (and `execute` if it mutates state), mirror in `shared/constants`, add a test.
* **Money**: always integer paise; use `src/utils/money.js` helpers.
* **Logs**: pino JSON logs with `requestId`; never log tokens, passwords or payment data.

## 7. Troubleshooting

| Symptom | Fix |
|---------|-----|
| `Invalid environment configuration` on start | a variable failed zod validation (e.g. an enum typo such as `AI_PROVIDER=openai`); the error lists the field |
| `Refusing to start in production with weak secrets` | set 32+ character `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY` not starting with `dev-` |
| `PAYMENT_PROVIDER=test is not allowed in production` | use `PAYMENT_PROVIDER=razorpay` with keys, or `NODE_ENV=development` locally |
| Browser CORS errors | the web app origin must equal `CLIENT_URL`/`ADMIN_URL` or be listed in `EXTRA_CORS_ORIGINS` |
| `MongooseServerSelectionError` | MongoDB not reachable at `MONGODB_URI`; use `npm run dev:memory` or `docker compose up -d mongo` |
| `/health/ready` returns 503 with `redis: down` | Redis set in `REDIS_URL` is unreachable — start it or unset `REDIS_URL` |
| Seed fails with "Catalog verification failed" | an earlier seeder errored; run `npm run seed:reset -- --yes` on a dev database |
| Knowledge answers missing | check `GET /api/v1/admin/knowledge/jobs`; after changing embedding provider/model run `POST /api/v1/admin/knowledge/rebuild` |
| Assistant always says engine `rule-based` | no provider configured (`AI_PROVIDER=none`) or the provider failed — check `GET /api/v1/ai/health` |
| `/voice/transcribe` → 501 | expected with `SPEECH_TO_TEXT_PROVIDER=none`; clients should use on-device recognition |
| Mobile app cannot reach the API | `localhost` on a device is the device itself — use `10.0.2.2` (Android emulator) or the LAN IP |
| First `npm test` hangs downloading | mongodb-memory-server downloads MongoDB once; allow network access or pre-set `MONGOMS_SYSTEM_BINARY` |
