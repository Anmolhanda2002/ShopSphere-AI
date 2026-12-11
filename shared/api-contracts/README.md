# API contracts

Conventions every ShopSphere client (customer web, admin panel, Expo app) relies on. The backend
implementation is the source of truth; this file describes it. Typedefs and two small helpers are in
[`index.js`](./index.js). The full endpoint list is in [`docs/API_DOCUMENTATION.md`](../../docs/API_DOCUMENTATION.md)
and the live OpenAPI document is served by the backend at `/api/docs` (JSON at `/api/docs.json`).

## Base URL

All REST endpoints are under `{API_ORIGIN}/api/v1`. Clients are configured with the origin only
(`VITE_API_URL` for the Vite apps, `EXPO_PUBLIC_API_URL` for the Expo app) and append `/api/v1`.
Static seed images are served from `{API_ORIGIN}/static/...` and local uploads from `{API_ORIGIN}/uploads/...`.

## Envelope

Success (`backend/src/utils/apiResponse.js`):

```json
{ "success": true, "message": "OK", "data": {}, "pagination": { "page": 1, "limit": 24, "total": 1043, "totalPages": 44, "hasNextPage": true, "hasPrevPage": false } }
```

`pagination` is present on paginated lists; `meta` is present on some endpoints (e.g. product facets).

Error (`backend/src/middlewares/errorHandler.js`):

```json
{ "success": false, "message": "Validation failed", "code": "BAD_REQUEST", "data": null, "requestId": "…", "errors": [{ "location": "body", "path": "email", "message": "Invalid email" }] }
```

| HTTP | `code` |
|------|--------|
| 400 | `BAD_REQUEST` (validation, malformed JSON, invalid ids, multer errors) |
| 401 | `UNAUTHORIZED` |
| 403 | `FORBIDDEN` (missing permission, non-staff on `/admin`) |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT` (duplicate unique value, already paid, …) |
| 413 | body too large |
| 422 | `UNPROCESSABLE` |
| 429 | `RATE_LIMITED` |
| 501 | `STT_NOT_CONFIGURED` (`/voice/transcribe` without a speech-to-text provider) |
| 503 | `UNAVAILABLE`, `TIMEOUT` (request exceeded 30 s) |
| 500 | `INTERNAL_ERROR` (no stack traces are ever returned) |

## Money and units

* Every price, total, fee and amount in responses and admin request bodies is an **integer in paise** (₹1 = 100 paise).
* Product listing price **filters** (`minPrice`, `maxPrice`) are in **rupees**.
* Prices are tax-inclusive; GST rates are basis points (`taxRateBp`, 1800 = 18%).

## Authentication

* `Authorization: Bearer <accessToken>` (JWT, default lifetime 15 min).
* Web: the refresh token is set as an httpOnly `SameSite=Strict` cookie `ss_rt` scoped to `/api/v1/auth`.
  Calls to `/auth/refresh` that rely on the cookie must send `X-Requested-With: XMLHttpRequest` and use `withCredentials`.
* Mobile: send the `X-Client: mobile` header (login and refresh also accept `client: "mobile"` in the body); the
  refresh token is then returned in `data.refreshToken` instead of a cookie and should be stored in SecureStore.
* Refresh tokens rotate on every refresh; reuse of an old token revokes the whole token family.
* Socket.IO: `io(API_ORIGIN, { auth: { token: accessToken } })`.

## Other headers

| Header | Purpose |
|--------|---------|
| `X-Guest-Id` | 16–64 chars `[a-zA-Z0-9-]`; identifies guest carts and guest AI conversations |
| `X-Order-Token` | guest order access token (returned when a guest places an order) |
| `Idempotency-Key` | optional on `POST /orders`, 8–64 chars `[\w-]` |
| `X-Request-Id` | optional; echoed back (generated if absent) |

## Shared constants

Order statuses, transitions, sort options, permissions, roles, voice intents, navigation targets and
socket event names are exported from [`shared/constants`](../constants/index.js).
