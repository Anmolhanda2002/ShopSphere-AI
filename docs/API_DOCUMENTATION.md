# API documentation

* Base URL: `{API_ORIGIN}/api/v1` (local: `http://localhost:5000/api/v1`)
* Interactive docs: **Swagger UI at `/api/docs`**, raw OpenAPI 3 JSON at `/api/docs.json`
  (built by `backend/src/docs/openapi.js`, server URL = `PUBLIC_API_URL`).
* Source of truth: `backend/src/routes/index.js`, `backend/src/routes/admin.js`, request schemas in
  `backend/src/validators/index.js`.

## Conventions

**Envelope** — success: `{ success: true, message, data, pagination?, meta? }`; error:
`{ success: false, message, code, data: null, requestId, errors? }`. Details, error codes, headers and auth flows
are in [`shared/api-contracts/README.md`](../shared/api-contracts/README.md).

**Money** — all amounts are integer **paise**; listing price filters (`minPrice`, `maxPrice`) are **rupees**.

**Auth column legend**

| Value | Meaning |
|-------|---------|
| public | no authentication |
| optional | works for guests (`X-Guest-Id` for carts/AI) and for signed-in users (`Authorization: Bearer`) |
| user | valid access token required |
| staff: `perm` | staff account **and** the listed permission (enforced on the backend) |

**Pagination** — `page` (≥ 1) and `limit` (1–100) query params; responses include `pagination`
`{page, limit, total, totalPages, hasNextPage, hasPrevPage}`.

**Rate limits** (per IP, `express-rate-limit`, `RateLimit-*` draft-7 headers, 429 `RATE_LIMITED`):

| Limiter | Window | Limit | Applied to |
|---------|--------|-------|-----------|
| api | 1 min | 300 | everything under `/api/v1` |
| auth | 15 min | 30 failed requests | register, login, admin login |
| sensitive | 1 h | 10 | forgot/reset password, resend verification, newsletter |
| ai | 1 min | 30 | `/ai/chat`, `/ai/chat/stream` (plus the per-user AI rate limit from AI settings) |
| voice | 1 min | 40 | `/voice/transcribe`, `/voice/interpret`, `/voice/execute` |
| webhook | 1 min | 600 | payment webhooks |

Requests time out after 30 s (`503 TIMEOUT`).

## Non-versioned endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | liveness `{status, uptime}` |
| GET | `/health/ready` | readiness: MongoDB + Redis (`503` when degraded) |
| GET | `/sitemap.xml` | sitemap generated from the live catalog (uses `CLIENT_URL`) |
| GET | `/robots.txt` | robots file |
| GET | `/api/docs`, `/api/docs.json` | Swagger UI / OpenAPI JSON |
| GET | `/static/*` | seed images (`backend/public`) |
| GET | `/uploads/*` | locally stored uploads (`STORAGE_PROVIDER=local`) |

## Auth

| Method | Path | Auth | Body / notes |
|--------|------|------|--------------|
| POST | `/auth/register` | public | `{name, email, password (≥ 8, letter + digit), phone?}` → `{user, accessToken}` (+ refresh cookie, or `refreshToken` for mobile) |
| POST | `/auth/login` | public | `{email, password, client?: web\|mobile}` |
| POST | `/auth/admin/login` | public | staff only; same body |
| POST | `/auth/refresh` | public | `{refreshToken?, client?}`; web uses the `ss_rt` cookie + `X-Requested-With: XMLHttpRequest`. Rotates the refresh token |
| POST | `/auth/logout` | public | `{refreshToken?}` — revokes the token |
| POST | `/auth/forgot-password` | public | `{email}` — emails a reset link (`CLIENT_URL/reset-password?token=`) |
| POST | `/auth/reset-password` | public | `{token, password}` |
| POST | `/auth/verify-email` | public | `{token}` |
| POST | `/auth/resend-verification` | user | |
| GET | `/auth/me` | user | current user + permissions |
| POST | `/auth/change-password` | user | `{currentPassword, newPassword}` — revokes all sessions |

Accounts lock for a period after 5 failed logins; failed logins return a generic 401.

## Catalog

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/products` | optional | listing with filters & facets (see below) |
| GET | `/products/search` | optional | same params; natural-language parsing of `q` ("black t-shirt under 500"), typo tolerance, synonyms, SKU lookup |
| GET | `/products/suggest?q=` | optional | autocomplete: products, categories, brands, popular & recent searches |
| GET | `/products/featured` | public | |
| GET | `/products/trending` | public | |
| GET | `/products/bestsellers` | public | |
| GET | `/products/new-arrivals` | public | |
| GET | `/products/recommendations` | optional | personalised when history + consent, otherwise popular |
| GET | `/products/by-ids?ids=a,b,c` | public | batch fetch (e.g. recently viewed / compare) |
| GET | `/products/:id/related` | public | |
| GET | `/products/:id/bought-together` | public | |
| GET | `/products/:id/reviews` | public | `page, limit, sort (recent\|helpful\|highest\|lowest), rating, withImages` |
| GET | `/products/:slug` | optional | product detail (records recently viewed for signed-in users) |
| GET | `/shipping/estimate` | public | delivery estimate for a PIN code |
| GET | `/categories` | public | category tree |
| GET | `/categories/:id/filters` | public | category-specific filter definitions + facets (`:id` is the category slug) |
| GET | `/categories/:slug` | public | category with children & breadcrumbs |
| GET | `/brands` | public | |
| GET | `/brands/:slug` | public | |

**Listing query parameters** (`/products`, `/products/search`): `q`, `category`, `subcategory`, `brand`
(comma-separated slugs), `color`, `size`, `material`, `gender`, `minPrice`, `maxPrice` (rupees), `minRating`,
`minDiscount`, `inStock`, `attr_<key>` (e.g. `attr_ram=16GB`), `sort`, `page`, `limit`, `facets=true`.
`sort`: `popularity, newest, price_asc, price_desc, rating, discount, bestselling` (aliases: `price-low-to-high`,
`price-high-to-low`, `popular`, `top-rated`, `latest`, `best-selling`); text queries default to relevance.

## Cart (users and guests)

Guests identify with `X-Guest-Id`. On login the guest cart is merged into the user cart.

| Method | Path | Auth | Body |
|--------|------|------|------|
| GET | `/cart` | optional | cart with server-calculated totals and item issues (price changes, stock) |
| POST | `/cart/items` | optional | `{productId, variantSku?, quantity (1–10)}` |
| PATCH | `/cart/items/:itemId` | optional | `{quantity?, variantSku?}` |
| DELETE | `/cart/items/:itemId` | optional | |
| DELETE | `/cart` | optional | clear |
| POST | `/cart/apply-coupon` | optional | `{code}` (validated on the server) |
| DELETE | `/cart/remove-coupon` | optional | |

## Wishlist

| Method | Path | Auth | Body |
|--------|------|------|------|
| GET | `/wishlist` | user | |
| POST | `/wishlist/:productId` | user | |
| DELETE | `/wishlist/:productId` | user | |
| POST | `/wishlist/:productId/move-to-cart` | user | `{variantSku?}` |

## Checkout & orders

| Method | Path | Auth | Body / notes |
|--------|------|------|--------------|
| POST | `/checkout/validate` | optional | `{shippingMethod?: standard\|express, paymentMethod?: online\|cod, postalCode?}` → server totals & options |
| POST | `/orders` | optional | `{addressId? \| address?, shippingMethod, paymentMethod: online\|cod, guestEmail?, notes?}`; optional `Idempotency-Key` header. Stock is reserved atomically. Guests receive an order access token |
| GET | `/orders` | user | `page, limit, status` |
| GET | `/orders/returns` | user | my return requests |
| GET | `/orders/refunds` | user | my refunds |
| GET | `/orders/:orderId` | optional | owner, or guest with `X-Order-Token` |
| GET | `/orders/:orderId/tracking` | optional | status timeline + tracking |
| GET | `/orders/:orderId/invoice` | user | invoice |
| POST | `/orders/:orderId/cancel` | optional | `{reason?}` — allowed while `pending, confirmed, processing, payment_failed` |
| POST | `/orders/:orderId/return` | user | `{reason, comment?, items?[{variantSku, quantity}], images?[]}` — within the return window after delivery |

`:orderId` accepts the order number (6–30 alphanumeric characters).

## Payments

| Method | Path | Auth | Body / notes |
|--------|------|------|--------------|
| POST | `/payments/create-order` | optional | `{orderId, guestToken?}` → provider order (`provider`, `keyId`, `providerOrderId`, `amount`, `currency`, prefill; test gateway also returns `checkoutUrl`). Idempotent for an open payment |
| POST | `/payments/verify` | optional | `{providerOrderId, providerPaymentId, signature, guestToken?}` — HMAC signature verified server-side; only then the order becomes `confirmed`/`paid` |
| POST | `/payments/failure` | optional | `{providerOrderId, reason?, guestToken?}` — can only mark an open payment failed |
| POST | `/payments/test-gateway/authorize` | optional | `{providerOrderId, outcome: success\|failure}` — sandbox only (`PAYMENT_PROVIDER=test`, never in production); returns the signed result to pass to `/payments/verify` |
| POST | `/payments/webhook` | signature | raw body; `X-Razorpay-Signature` (Razorpay) or `X-Webhook-Signature` (test gateway). Handles `payment.captured`, `payment.failed`, `refund.processed`; duplicate event ids are ignored |
| POST | `/payments/webhook/:provider` | signature | same, provider in the path (`razorpay`, `test`) |

Cash on delivery is controlled by `COD_ENABLED`. A payment captured after its order was cancelled is refunded automatically.

## Reviews & uploads

| Method | Path | Auth | Body |
|--------|------|------|------|
| POST | `/reviews` | user | `{productId, rating 1–5, title?, body, images?}` — verified-purchase flag from delivered orders; reviews are moderated |
| GET | `/reviews/mine` | user | |
| PATCH | `/reviews/:id` | user | partial update |
| DELETE | `/reviews/:id` | user | |
| POST | `/reviews/:id/helpful` | user | |
| POST | `/reviews/:id/report` | user | `{reason}` |
| POST | `/uploads/review-images` | user | multipart `images` (≤ 5; jpeg/png/webp/gif; magic-number checked) |

## Account

| Method | Path | Auth | Body |
|--------|------|------|------|
| PATCH | `/users/me` | user | `{name?, phone?, avatar?}` |
| PUT | `/users/me/preferences` | user | `{notifications?{inApp,email,sms,push}, marketing?, personalization?}` |
| POST | `/users/me/push-tokens` | user | `{token, platform: expo\|web}` |
| DELETE | `/users/me/push-tokens` | user | `{token}` |
| GET / POST | `/users/me/addresses` | user | address body: `{label?, fullName, phone, line1, line2?, landmark?, city, state, postalCode (6-digit PIN), isDefault?}` |
| PATCH / DELETE | `/users/me/addresses/:id` | user | |
| GET / DELETE | `/users/me/recently-viewed` | user | |
| GET | `/notifications` | user | |
| POST | `/notifications/read-all` | user | |
| POST | `/notifications/:id/read` | user | |

## Content (public CMS)

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/content/home` | public | resolved home page sections (banners, rails, categories…) |
| GET | `/content/settings` | public | site settings (announcement bar, footer, contact) |
| GET | `/content/pages/:slug` | public | static pages: `about, shipping-policy, return-policy, refund-policy, cancellation-policy, payment-policy, warranty, size-guide, faq, privacy-policy, terms, contact` |
| GET | `/coupons` | public | public, active coupons |
| POST | `/newsletter/subscribe` | public | `{email}` |
| POST | `/newsletter/unsubscribe` | public | `{email}` |
| POST | `/analytics/events` | optional | first-party analytics event |

## Support chat (customer)

| Method | Path | Auth | Body |
|--------|------|------|------|
| POST | `/support/conversations` | user | `{subject, message, orderId?, source?: web\|mobile}` |
| GET | `/support/conversations` | user | my conversations |
| GET | `/support/conversations/:id/messages` | user | |
| POST | `/support/conversations/:id/messages` | user | `{body, attachments?[≤3], clientMessageId?}` |
| POST | `/support/conversations/:id/read` | user | |
| POST | `/uploads/support-attachments` | user | multipart `files` (≤ 3; images or PDF) |

## AI assistant

| Method | Path | Auth | Body / notes |
|--------|------|------|--------------|
| POST | `/ai/chat` | optional | `{message (≤ 2000), conversationId?, channel?: web\|mobile\|voice, context?}` → `{conversationId, message, requestId}`; `message` contains `content`, `products`, `comparison`, `actions`, `quickReplies`, `sources`, `intent`, `engine` |
| POST | `/ai/chat/stream` | optional | same body; **Server-Sent Events**: `meta` → `status`* → `delta`* → `final` → `done` (or `error`), heartbeat comments every 15 s |
| GET | `/ai/conversations` | optional | user's (or guest's) conversations |
| GET | `/ai/conversations/:id` | optional | conversation + messages (ownership enforced) |
| DELETE | `/ai/conversations/:id` | optional | |
| POST | `/ai/feedback` | optional | `{messageId, rating: up\|down, comment?}` |
| GET | `/ai/health` | public | engine (`llm`/`rule-based`), provider health checks, embedding model, RAG enabled |

`context` (shared by chat and voice): `{route?, filters?, focusedProductId?, visibleProductIds?[≤50], compareIds?[≤4]}`.
Guests must send `X-Guest-Id`.

## Voice

| Method | Path | Auth | Body / notes |
|--------|------|------|--------------|
| GET | `/voice/capabilities` | public | `{serverTranscription, provider, intents, targets, tools}` |
| POST | `/voice/transcribe` | optional | multipart `audio` (webm/ogg/mpeg/mp4/wav/m4a/aac), optional `language`; `501 STT_NOT_CONFIGURED` when `SPEECH_TO_TEXT_PROVIDER=none` |
| POST | `/voice/interpret` | optional | `{transcript (≤ 300), context?, platform?: web\|mobile, sessionId?}` → validated action (see [VOICE_ASSISTANT.md](./VOICE_ASSISTANT.md)) |
| POST | `/voice/execute` | optional | `{action: ADD_TO_CART\|REMOVE_FROM_CART\|UPDATE_CART_QUANTITY\|ADD_TO_WISHLIST\|CHECKOUT, payload?{productId, quantity, variant}, confirmed?}` — sensitive actions require `confirmed: true` |

## Admin API (`/api/v1/admin`)

Every admin route requires an authenticated **staff** user (`requireStaff`) **and** the permission shown.
Default role → permission mapping is in `backend/src/constants/index.js` (`ROLE_DEFINITIONS`); roles are editable.

### Dashboard, reports, audit

| Method | Path | Permission |
|--------|------|-----------|
| GET | `/dashboard` (`range`/`from`/`to`) | `dashboard:read` |
| GET | `/reports/sales.csv` | `reports:read` |
| GET | `/reports/inventory` | `inventory:read` |
| POST | `/reports/sales/email` (queued, emailed CSV) | `reports:read` |
| GET | `/audit-logs` | `audit:read` |

### Uploads

| Method | Path | Permission |
|--------|------|-----------|
| POST | `/uploads/images` (multipart `images` ≤ 10) | `products:write` |
| POST | `/uploads/content-images` | `content:write` |

### Products, categories, brands

| Method | Path | Permission |
|--------|------|-----------|
| GET | `/products` | `products:read` |
| GET | `/products/export.csv` | `products:read` |
| GET | `/products/import-template.csv` | `products:write` |
| POST | `/products/import` (multipart CSV `file`; row-level errors returned) | `products:write` |
| GET | `/products/:id` | `products:read` |
| POST | `/products` (with `variants[]`) | `products:write` |
| PATCH | `/products/:id` | `products:write` |
| POST | `/products/:id/duplicate` | `products:write` |
| DELETE | `/products/:id` (soft delete) | `products:delete` |
| POST | `/products/:id/restore` | `products:delete` |
| DELETE | `/products/:id/permanent` | `products:delete` |
| GET | `/categories` | `products:read` |
| POST | `/categories`, `/categories/reorder` | `categories:write` |
| PATCH / DELETE | `/categories/:id` | `categories:write` |
| GET | `/brands` | `products:read` |
| POST | `/brands` | `brands:write` |
| PATCH / DELETE | `/brands/:id` | `brands:write` |

### Orders, returns, refunds

| Method | Path | Permission |
|--------|------|-----------|
| GET | `/orders`, `/orders/export.csv`, `/orders/:id`, `/orders/:id/invoice` | `orders:read` |
| PATCH | `/orders/:id/status` `{status, reason?}` (validated against `ORDER_TRANSITIONS`) | `orders:write` |
| POST | `/orders/:id/tracking` `{carrier, trackingNumber, estimatedDelivery?, markShipped?}` | `orders:write` |
| POST | `/orders/:id/cancel` `{reason}` | `orders:write` |
| POST | `/orders/:id/refund` `{amount?, reason}` (through the payment provider) | `orders:refund` |
| GET | `/returns` | `orders:read` |
| POST | `/returns/:id/decision` `{decision: approve\|reject, note?, refund?}` | `orders:write` |

### Inventory

| Method | Path | Permission |
|--------|------|-----------|
| GET | `/inventory`, `/inventory/low-stock`, `/inventory/movements` | `inventory:read` |
| POST | `/inventory/adjust` `{productId, variantSku, delta, type: restock\|adjustment\|purchase, reason, reference?, unitCost?}` | `inventory:write` |
| PUT | `/inventory/variants/:sku` (warehouse, bin, thresholds, supplier) | `inventory:write` |

### Customers

| Method | Path | Permission |
|--------|------|-----------|
| GET | `/customers`, `/customers/:id` | `customers:read` |
| PATCH | `/customers/:id/status` `{status: active\|blocked}` | `customers:write` |
| POST | `/customers/:id/notes` `{text}` | `customers:read` |

### Marketing & content

| Method | Path | Permission |
|--------|------|-----------|
| GET / POST | `/coupons` | `coupons:write` |
| PATCH / DELETE | `/coupons/:id` | `coupons:write` |
| GET / POST | `/promotions` | `coupons:write` |
| PATCH | `/promotions/:id` | `coupons:write` |
| POST | `/promotions/:id/cancel` | `coupons:write` |
| POST | `/notifications/broadcast-offer` | `coupons:write` |
| GET | `/content` | `content:write` |
| PUT | `/content/:kind/:key` (`kind`: `page\|home_section\|setting`) | `content:write` |
| DELETE | `/content/:id` | `content:write` |
| POST | `/content/sections/reorder` | `content:write` |
| GET / POST | `/banners` | `content:write` |
| PATCH / DELETE | `/banners/:id` | `content:write` |
| GET | `/reviews` | `reviews:moderate` |
| PATCH | `/reviews/:id` `{status: approved\|rejected, note?}` | `reviews:moderate` |

### Roles & staff

| Method | Path | Permission |
|--------|------|-----------|
| GET | `/roles` | `roles:manage` |
| PUT | `/roles/:key` `{permissions[]}` | `roles:manage` |
| GET / POST | `/staff` (`{name, email, password, role}`) | `roles:manage` |
| PATCH | `/staff/:id` `{role?, status?}` | `roles:manage` |

### AI administration & knowledge base

| Method | Path | Permission |
|--------|------|-----------|
| GET / PUT | `/ai/config` (API keys are write-only, stored encrypted, never returned) | `ai:manage` |
| POST | `/ai/test` | `ai:manage` |
| GET | `/ai/usage`, `/ai/logs`, `/ai/questions` (unanswered questions) | `ai:manage` |
| GET | `/knowledge/documents` | `knowledge:manage` |
| POST | `/knowledge/documents` — multipart `file` (PDF, .txt, .md) + `title/category/visibility/allowedRoles`, or JSON article `{title, content, …}` | `knowledge:manage` |
| GET / DELETE | `/knowledge/documents/:id` | `knowledge:manage` |
| POST | `/knowledge/documents/:id/reindex` | `knowledge:manage` |
| GET | `/knowledge/jobs` (queue stats, failed documents) | `knowledge:manage` |
| POST | `/knowledge/sync` (CMS pages, categories, brands → knowledge base) | `knowledge:manage` |
| POST | `/knowledge/rebuild` (re-embed everything, e.g. after changing the embedding model) | `knowledge:manage` |
| GET | `/knowledge/search?q=` (test retrieval) | `knowledge:manage` |
| GET | `/knowledge/vector-index` (embedder + Atlas index definition) | `knowledge:manage` |

### Support inbox

| Method | Path | Permission |
|--------|------|-----------|
| GET | `/support/agents`, `/support/conversations`, `/support/conversations/:id` | `support:read` |
| POST | `/support/conversations/:id/messages` (`isInternal` for staff notes) | `support:write` |
| PATCH | `/support/conversations/:id` `{assignedTo?, priority?, status?}` | `support:write` |
| POST | `/support/conversations/:id/read` | `support:read` |

## Socket.IO

Connect to the API origin: `io(API_ORIGIN, { auth: { token: accessToken } })` — connections without a valid
access token are rejected. With `REDIS_URL` set, the Redis adapter fans events out across API instances.

Rooms: `user:<userId>` (every socket), `staff` (users with `support:read`), `conversation:<id>` (after `support:join`).

| Direction | Event | Payload / ack |
|-----------|-------|---------------|
| client → server | `support:join` | `{conversationId}` → ack `{ok, counterpartOnline}` |
| client → server | `support:leave` | `{conversationId}` |
| client → server | `support:typing` | `{conversationId, typing}` (re-broadcast to the room) |
| client → server | `support:message` | `{conversationId, body, attachments?, clientMessageId?, isInternal?}` → ack `{ok, message}` |
| client → server | `support:read` | `{conversationId}` → ack |
| server → client | `support:message`, `support:typing`, `support:read`, `support:status` | conversation room |
| server → client | `support:conversation` | staff room: `{type: created\|message\|updated, conversationId, …}` |
| server → client | `presence:update` | `{userId, online, …}` |
| server → client | `notification:new` | user room |
| server → client | `order:updated` | user room: `{orderId, orderNumber, status}` |
| server → client | `inventory:low-stock` | staff room: `{count, items}` |
