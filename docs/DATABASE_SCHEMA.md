# Database schema

MongoDB, accessed through Mongoose (`backend/src/models`). All collections have `createdAt`/`updatedAt`
(`timestamps: true`) unless noted. Collection names are Mongoose's lower-case plural of the model name
(e.g. `KnowledgeChunk` → `knowledgechunks`).

Conventions:

* **Money is integer paise** (`price: 129900` = ₹1,299). Tax rates are basis points (`taxRateBp: 1800` = 18 %).
* `ref` = ObjectId reference. Fields marked *select:false* are never returned unless explicitly selected.
* "Embedded" means a sub-document array stored inside the parent document.

## Overview

| Domain | Models |
|--------|--------|
| Identity & access | User, RefreshToken, Role, Permission, Address |
| Catalog | Category, Brand, Product (+ embedded ProductVariant), Inventory, InventoryMovement, Review, RecentlyViewed, SearchLog |
| Commerce | Cart, Wishlist, Order (+ embedded OrderItem, address snapshot), Payment, WebhookEvent, Coupon, Promotion, ReturnRequest, Refund |
| Content & marketing | ContentBlock, Banner, NewsletterSubscriber, Notification |
| Support | Conversation, ChatMessage, SupportTicket |
| AI | AIConfiguration, AIConversation, AIMessage, AIUsageLog, KnowledgeDocument, KnowledgeChunk, VoiceCommandLog |
| Observability | AuditLog, AnalyticsEvent |

```
Category ─┬─< Product >── Brand              User ─┬─< Address
 (parent,  │    │ variants[] (embedded)            ├─< Order ─── Payment ─< Refund
 ancestors)│    ├─< Review >── User                │     └─< ReturnRequest
           │    ├─< Inventory (per variant SKU)    ├── Cart / Wishlist (1:1)
           │    └─< InventoryMovement              ├─< Notification, RefreshToken
                                                   ├─< Conversation ─< ChatMessage
KnowledgeDocument ─< KnowledgeChunk (embedding)    └─< AIConversation ─< AIMessage
```

---

## Identity & access

### User
| Field | Type | Notes |
|-------|------|-------|
| name | String | required, ≤ 100 |
| email | String | required, **unique**, lower-case |
| phone | String | |
| passwordHash | String | required, *select:false*, bcrypt cost 12 |
| role | String | enum: `super_admin, admin, product_manager, order_manager, inventory_manager, customer_support, marketing_manager, content_manager, analyst, customer` (default `customer`), indexed |
| status | String | `active` \| `blocked`, indexed |
| avatar | String | |
| emailVerified | Boolean | |
| emailVerifyTokenHash, resetTokenHash, resetTokenExpires | String/Date | *select:false* (hashed tokens) |
| loginAttempts, lockUntil | Number/Date | *select:false*; lockout after 5 failures |
| lastLoginAt | Date | |
| preferences | Object | `notifications {inApp, email, sms, push}`, `marketing`, `personalization` |
| pushTokens[] | `{token, platform: expo\|web, addedAt}` | |
| staffNotes[] | `{text, by → User, at}` | |
| savedPaymentRefs[] | `{provider, customerRef, label}` | provider references only, never card data |
| totalSpent, orderCount | Number | |

Indexes: `email` unique, `role`, `status`, `createdAt -1`, text(`name`, `email`).

### RefreshToken
`user → User` (idx), `tokenHash` (**unique**), `family` (idx), `expiresAt` (**TTL**, expires at the date), `revokedAt`,
`replacedBy`, `userAgent`, `ip`. Rotation is tracked per family; reusing a rotated token revokes the family.

### Role
`key` (**unique**), `name`, `description`, `permissions[]` (permission keys), `isSystem`. Seeded from
`ROLE_DEFINITIONS` in `src/constants/index.js`; permissions are editable via `PUT /admin/roles/:key`.

### Permission
`key` (**unique**, e.g. `orders:refund`), `module` (idx), `action`, `description`.

### Address
`user → User` (idx), `label` (default `Home`), `fullName`, `phone`, `line1`, `line2`, `landmark`, `city`, `state`,
`postalCode` (6 digits), `country` (default `IN`), `isDefault`. The same fields (without user/label/isDefault)
form the **address snapshot** embedded in orders.

## Catalog

### Category
| Field | Notes |
|-------|-------|
| name, slug (**unique**), description, image | |
| parent → Category | idx, `null` for root categories |
| ancestors[] → Category | materialised path, idx |
| level, sortOrder | |
| isActive (idx), isFeatured | |
| taxRateBp | default 1800 (prices are tax-inclusive) |
| filters[] | `{key, label, type: multi\|range\|boolean}`; `key` is `brand, price, rating, discount, availability, size, color, gender, material` or `attr.<name>` — drives category-specific facets |
| synonyms[] | used by search |
| gender | `men\|women\|kids\|null` |
| seo | `{title, description}` |
| productCount | |

Indexes: `slug` unique, `parent`, `ancestors`, `{parent, sortOrder}`.

### Brand
`name` (**unique**), `slug` (**unique**), `logo`, `description`, `website`, `isActive` (idx), `isFeatured`,
`seller {name, rating, location}`, `productCount`.

### Product
| Field | Notes |
|-------|-------|
| name, slug (**unique**), sku (**unique**, upper-case) | |
| shortDescription (≤ 500), description (≤ 10 000) | |
| rootCategory (idx), category (required), subcategory, categoryPath[] | → Category |
| brand → Brand (required), brandName | brandName is denormalised for search |
| gender | `men\|women\|kids\|unisex\|null` |
| images[] `{url, alt, isFallback}`, videos[] `{url, title}` | |
| attributes | Map<String,String> of category-specific attributes (e.g. `ram`, `storage`, `material`) |
| attrs[] `{k, v}` | facet mirror of product + variant attributes (recomputed) |
| variants[] | embedded **ProductVariant**, at least one required |
| price, maxPrice, compareAtPrice, discountPercent, totalStock, inStock, colors[], sizes[], material | **denormalised**, recomputed from active variants in a `pre('validate')` hook |
| tags[], searchKeywords[], seo | |
| status | `draft\|active\|inactive\|scheduled`; `publishAt` for scheduled publishing |
| isFeatured, isBestseller, isNewArrival | |
| rating | `{average, count, distribution {1..5}}` |
| salesCount, viewCount | |
| warranty, returnPolicyDays (default 7), sizeGuide | |
| deletedAt | soft delete (`null` = live) |
| createdBy, updatedBy → User | |

**ProductVariant** (embedded, has `_id`): `sku` (required, upper-case), `size`, `color`, `colorHex`,
`attributes` (Map), `price` (required, paise), `compareAtPrice` (MRP, paise), `stock` (required, ≥ 0 — the
authoritative stock quantity), `image`, `isActive`.

Indexes (designed for `productSearchService` query shapes):
`{status, deletedAt, categoryPath, price}`, `{status, deletedAt, categoryPath, salesCount -1}`,
`{status, deletedAt, brand, price}`, `{status, deletedAt, createdAt -1}`, `{status, deletedAt, rating.average -1}`,
`colors`, `sizes`, `{attrs.k, attrs.v}`, `variants.sku`, `totalStock`, `{isFeatured, status}`, `{isBestseller, status}`,
`rootCategory`, and the weighted text index `product_text` on name (10), brandName (6), searchKeywords (5), tags (4),
shortDescription (1).

### Inventory
Per-variant warehouse metadata (stock itself is on the variant): `product → Product` (idx), `variantSku`,
`warehouse` (default `MAIN-BLR`), `binLocation`, `lowStockThreshold` (default 5), `reorderQuantity` (default 50),
`supplier {name, contact, email, leadTimeDays}`, `lastRestockedAt`, `lowStockAlertedAt`.
Index: `{variantSku, warehouse}` **unique**.

### InventoryMovement
Stock ledger: `product` (idx), `variantSku` (idx), `type` (`restock, adjustment, sale, cancellation, return, purchase, initial`),
`quantity` (signed delta), `stockAfter`, `reason`, `reference` (order number, PO id…), `unitCost` (paise), `actor → User`.
Index: `createdAt -1`.

### Review
`product`, `user`, `userName`, `order`, `rating` (1–5), `title` (≤ 120), `body` (≤ 3000), `images[]`,
`isVerifiedPurchase`, `status` (`pending\|approved\|rejected`, idx), `moderationNote`, `helpfulCount`,
`helpfulVoters[]` (*select:false*), `reports[] {user, reason, at}`, `reportCount`.
Indexes: `{product, status, createdAt -1}`, `{product, user}` **unique** (one review per user per product).

### RecentlyViewed
`user`, `product`, `viewedAt` (no timestamps). Indexes: `{user, product}` **unique**, `{user, viewedAt -1}`,
`viewedAt` **TTL 90 days**.

### SearchLog
`query` (lower-case, ≤ 200), `user`, `resultCount`, `source` (`search\|voice\|ai`). Indexes: `createdAt -1`, `query`,
`{user, createdAt -1}`. Feeds popular/recent search suggestions.

## Commerce

### Cart
`user → User` (sparse **unique**) or `guestId` (sparse **unique**), `items[] {product, variantSku, quantity (1–10), addedPrice, addedAt}`
(max 50 lines), `couponCode`, `expiresAt` (**TTL** — guest carts expire). `addedPrice` is only used to show price
changes; totals are always recomputed on the server.

### Wishlist
`user` (**unique**), `items[] {product, priceWhenAdded, addedAt}`. Index: `items.product` (price-drop / back-in-stock alerts).

### Order
| Field | Notes |
|-------|-------|
| orderNumber | **unique** |
| user → User (idx) / guestEmail | guest orders have no user |
| guestToken | *select:false*, hashed token that lets a guest view the order (`X-Order-Token`) |
| idempotencyKey | unique per user when present (partial index) |
| items[] | embedded **OrderItem** snapshots |
| shippingAddress | embedded address snapshot (required) |
| shippingMethod | `{id, label, minDays, maxDays}` |
| pricing | `{subtotal, discount, shipping, codFee, tax (included in subtotal), total, currency: INR}` |
| coupon | `{code, discount}` |
| paymentMethod | `online\|cod` |
| paymentStatus | `pending, paid, failed, refunded, partially_refunded, cod_pending` |
| payment → Payment | |
| status | see order statuses below (idx) |
| statusHistory[] | `{status, at, actor → User, actorType: customer\|staff\|system\|payment, reason}` |
| tracking | `{carrier, trackingNumber, url, estimatedDelivery, updatedAt}` |
| stockReserved | stock was decremented for this order |
| cancelReason, deliveredAt, notes | |

**OrderItem** (embedded): `product`, `name`, `slug`, `image`, `brandName`, `category`, `variantSku`, `size`, `color`,
`quantity`, `unitPrice`, `compareAtPrice`, `lineTotal`, `discountShare`, `taxRateBp` (default 1800), `taxAmount`,
`returnPolicyDays`.

Order statuses (`src/constants/index.js`): `pending, confirmed, processing, packed, shipped, out_for_delivery,
delivered, cancelled, return_requested, returned, refund_initiated, refunded, payment_failed`. Allowed manual
transitions are in `ORDER_TRANSITIONS` (mirrored in `shared/constants`).

Indexes: `orderNumber` unique, `user`, `status`, `{user, createdAt -1}`, `createdAt -1`, `{status, createdAt -1}`,
`items.product`, `{user, idempotencyKey}` unique-partial, `{coupon.code, user}`.

### Payment
`order` (idx), `user` (idx), `provider` (`razorpay\|test`), `providerOrderId` (**unique**), `providerPaymentId`
(sparse **unique**), `amount` (paise), `currency`, `status` (`created, captured, failed, refunded, partially_refunded`),
`method`, `failureReason`, `refundedAmount`, `verifiedVia` (`signature\|webhook`), `events[] {type, at, data}`.
Never stores card numbers or CVV.

### WebhookEvent
`provider`, `eventId`, `type`, `processedAt`. Index `{provider, eventId}` **unique** → duplicate webhook deliveries are ignored.

### Coupon
`code` (**unique**, upper-case), `description`, `type` (`percentage\|fixed`), `value` (percent or paise), `maxDiscount`,
`minOrderAmount`, `applicableCategories[]`, `applicableProducts[]`, `applicableBrands[]`, `firstOrderOnly`, `startsAt`,
`expiresAt`, `usageLimit`, `usedCount`, `perUserLimit` (default 1), `isActive`, `isPublic`, `createdBy`.

### Promotion
Scheduled percentage price reduction: `name`, `description`, `discountPercent` (1–90), `categories[]`, `brands[]`,
`products[]`, `startsAt`, `endsAt`, `status` (`scheduled, active, ended, cancelled`, idx), `bannerText`,
`affectedProducts`, `snapshot[] {product, sku, price}` (*select:false*, original prices restored when the campaign ends).

### ReturnRequest
`order` (idx), `user` (idx), `items[] {variantSku, quantity}`, `reason` (`damaged, wrong_item, size_issue, quality,
not_as_described, changed_mind, other`), `comment`, `images[]`, `status` (`requested, approved, rejected, received,
refunded`, idx), `refundAmount`, `decidedBy`, `decisionNote`, `decidedAt`.

### Refund
`order` (idx), `user` (idx), `payment`, `returnRequest`, `amount` (paise), `provider`, `providerRefundId` (sparse
**unique**), `method` (`original_payment\|manual_cod`), `status` (`initiated, processed, failed`), `reason`,
`initiatedBy`, `idempotencyKey` (sparse **unique**), `error`.

## Content & marketing

### ContentBlock
CMS records: `kind` (`page\|home_section\|setting`, idx), `key`, `title`, `body` (markdown/plain text, never raw HTML),
`sectionType` (`hero, promo_banners, featured_categories, product_rail, seasonal, offers, brands, recently_viewed,
testimonials, newsletter, recommended`), `config` (Mixed), `sortOrder`, `isActive`, `seo`, `updatedBy`.
Index `{kind, key}` **unique**. Policy pages (shipping, returns, refunds, cancellation, payment, warranty, size guide,
FAQ, privacy, terms, contact, about) are also synced into the RAG knowledge base.

### Banner
`title`, `subtitle`, `image`, `mobileImage`, `ctaLabel`, `ctaLink` (internal paths only, regex-validated),
`placement` (`hero, promo, seasonal, offer`, idx), `theme` (`light\|dark`), `sortOrder`, `isActive`, `startsAt`, `endsAt`.

### NewsletterSubscriber
`email` (**unique**), `status` (`subscribed\|unsubscribed`), `source`, `unsubscribeTokenHash` (*select:false*).

### Notification
`user` (required), `type` (one of `NOTIFICATION_TYPES`), `title`, `body`, `link` (internal route), `data`, `readAt`,
`channels[] {channel, status, error}`. Indexes: `{user, createdAt -1}`, `{user, readAt}`.

## Support

### Conversation
Customer ↔ support thread: `customer` (idx), `subject`, `status` (`open, pending, closed`, idx), `priority`
(`low, normal, high, urgent`), `assignedTo → User` (idx), `participants[]`, `source` (`web, mobile, ai_handoff`),
`aiConversation`, `order`, `lastMessageAt`, `lastMessagePreview`, `unreadByCustomer`, `unreadByStaff`, `closedAt`.
Index: `{status, lastMessageAt -1}`.

### ChatMessage
`conversation` (required), `sender → User`, `senderType` (`customer, agent, system`), `senderName`, `body` (≤ 5000),
`attachments[] {url, name, mimeType, size}`, `isInternal` (staff-only note), `clientMessageId` (de-dup on reconnect),
`deliveredAt`, `readAt`. Indexes: `{conversation, createdAt}`, `{conversation, clientMessageId}` unique-partial.

### SupportTicket
`ticketNumber` (**unique**), `user` (idx), `conversation`, `aiConversation`, `order`, `subject`, `description`,
`category` (`order, payment, return, product, account, other`), `status` (`open, in_progress, resolved, closed`, idx),
`priority`, `assignedTo`.

## AI

### AIConfiguration
Singleton (`key: 'default'`, **unique**) managed from the admin panel: `enabled`, `voiceEnabled`, `provider` / `model` /
`baseUrl` / `apiKeyEncrypted` (*select:false*, AES-GCM), `fallbackProvider` / `fallbackModel` / `fallbackBaseUrl` /
`fallbackApiKeyEncrypted` (*select:false*), `temperature` (0–2), `maxOutputTokens` (64–8192), `systemPrompt`,
`personality`, `fallbackResponse`, `rag {enabled, topK, minScore, collections[]}`,
`rateLimit {windowSeconds, maxRequests}`, `costPer1kInputTokens`, `costPer1kOutputTokens`, `updatedBy`.
Provider enum: `none, openai-compatible, groq, openrouter, gemini, ollama`.

### AIConversation
`user` (idx) or `guestId` (idx), `title`, `channel` (`web, mobile, voice`), `context {lastProductIds[], focusedProductId,
filters, pendingConfirmation}`, `messageCount`, `escalated`, `lastMessageAt`, `deletedAt`. Index `{user, lastMessageAt -1}`.

### AIMessage
`conversation` (required), `role` (`user, assistant, tool, system`), `content`, `products[]` (product cards from tools),
`comparison`, `actions[]`, `quickReplies[]`, `sources[] {documentId, title, score}`, `toolCalls[] {name, args, success}`,
`intent`, `engine` (`llm, rule-based, fallback`), `feedback {rating: up\|down, comment}`, `unanswered`.
Indexes: `{conversation, createdAt}`, `{unanswered, createdAt -1}`.

### AIUsageLog
Observability without PII: `requestId` (idx), `user`, `conversation`, `kind` (`chat, embedding, voice_interpret,
transcribe`), `provider`, `model`, `engine`, `intent`, `inputTokens`, `outputTokens`, `estimatedCostUsd`, `latencyMs`,
`retrievalMs`, `retrievedDocumentIds[]`, `toolsUsed[]`, `success`, `error`. Indexes: `createdAt -1`, `{success, createdAt -1}`.

### KnowledgeDocument
`title`, `sourceType` (`upload_pdf, upload_text, article, policy, faq, size_guide, warranty, support_doc, category,
brand, product_catalog`), `sourceId` (e.g. `page:return-policy`), `category`, `visibility` (`public\|internal`, idx),
`allowedRoles[]`, `content` (*select:false*), `file {key, url, mimeType, size, originalName}`, `status` (`pending,
processing, indexed, failed`, idx), `version`, `chunkCount`, `embeddingModel`, `error`, `attempts`, `indexedAt`, `createdBy`.

### KnowledgeChunk
`document` (idx), `sourceType`, `sourceId`, `title`, `category`, `chunkIndex`, `text`, `embedding` (number[], *select:false*),
`embeddingModel`, `dimensions`, `version`, `visibility`, `allowedRoles[]`. Index `{visibility, embeddingModel}`.
With `VECTOR_DATABASE_PROVIDER=atlas` an Atlas Vector Search index is required on `embedding`
(see [AI_RAG_ARCHITECTURE.md](./AI_RAG_ARCHITECTURE.md#atlas-vector-search)).

### VoiceCommandLog
`user`, `sessionId`, `platform` (`web\|mobile`), `transcript` (≤ 500), `normalized`, `intent`, `engine`, `action`,
`valid`, `executed`, `resultCount`, `error`, `latencyMs`. Index `createdAt -1`.

## Observability

### AuditLog
Staff actions: `actor`, `actorEmail`, `actorRole`, `action` (idx, e.g. `product.update`), `entityType` (idx), `entityId`,
`summary`, `changes` (changed field names; sensitive values redacted), `ip`, `requestId`. Index `createdAt -1`.

### AnalyticsEvent
First-party analytics: `event` (`product_viewed, search_performed, filter_applied, voice_command_executed, add_to_cart,
checkout_started, purchase_completed, wishlist_updated, ai_conversation_started`), `user`, `sessionId`, `platform`
(`web, mobile, server`), `product`, `properties`. Indexes: `{event, createdAt -1}`, `createdAt` **TTL 365 days**.

## TTL indexes summary

| Collection | Field | Expiry |
|------------|-------|--------|
| refreshtokens | expiresAt | at the stored date |
| carts | expiresAt | at the stored date (guest carts) |
| recentlyvieweds | viewedAt | 90 days |
| analyticsevents | createdAt | 365 days |

Mongoose builds the declared indexes automatically on startup (`autoIndex` default). For large production
collections consider building indexes ahead of deployment.
