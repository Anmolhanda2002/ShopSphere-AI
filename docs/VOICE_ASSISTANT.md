# Voice assistant

Voice shopping turns a spoken command into a **validated, allowlisted action** that the client executes:
navigation, product search, filter/sort changes that stay in sync with the URL and the real result count, cart and
wishlist actions, comparisons, order status and policy questions.

Code: `backend/src/ai/voice/` — `voiceService.js` (pipeline), `ruleIntentEngine.js` (deterministic NLU),
`intentSchema.js` (zod action schema, intents, risk classes), `filterState.js` (canonical filter state),
`navigation.js` (allowlisted targets). The parser in `services/queryParser.js` and the vocabulary in
`services/catalogVocabulary.js` (live categories, brands, colours, sizes, materials from MongoDB) are shared with
product search and the chat assistant.

## Pipeline

```
 microphone
    │  (1) speech → text
    │      • on-device / browser recognition in the client, or
    │      • POST /api/v1/voice/transcribe (server STT, optional)
    ▼
 POST /api/v1/voice/interpret  { transcript, context: { route, filters, focusedProductId, visibleProductIds, compareIds }, platform, sessionId }
    │  (2) normalise + rule-based intent & entity extraction (spoken numbers, ordinals, quantities,
    │      price phrases, colours, sizes, brands, categories, gender, sort phrases)
    │  (3) low confidence / UNKNOWN → optional LLM interpretation (JSON only, temperature 0)
    │  (4) zod validation against actionSchema (strict: unknown keys, intents, targets rejected)
    │  (5) catalog validation (unknown category/brand reported, not silently applied)
    │  (6) filter state merge/remove → real backend search → result count
    │  (7) VoiceCommandLog + analytics event
    ▼
 response { success, intent, action, engine, risk, requiresConfirmation, message, navigation?, data?, payload? }
    │
    ├─ read-only (navigate / search / filter / sort / compare / answer) → client applies navigation.route
    │  (web) or navigation.screen (Expo Router) and speaks/shows `message`
    └─ cart / wishlist / checkout → client (after confirmation when required) calls
       POST /api/v1/voice/execute { action, payload, confirmed }
```

`GET /api/v1/voice/capabilities` returns whether server transcription is available, the STT provider, the intent
list, navigation targets and tool names, so clients can decide between on-device recognition and uploading audio.

## Speech-to-text

| Mode | Configuration | Notes |
|------|---------------|-------|
| Client-side (default) | `SPEECH_TO_TEXT_PROVIDER=none` | The client recognises speech itself (e.g. the browser's Web Speech API) and sends only the transcript to `/voice/interpret`. `/voice/transcribe` answers `501 STT_NOT_CONFIGURED` |
| Server-side Whisper | `SPEECH_TO_TEXT_PROVIDER=groq` or `openai-compatible`, `SPEECH_TO_TEXT_API_KEY`, optional `SPEECH_TO_TEXT_BASE_URL`, `SPEECH_TO_TEXT_MODEL` (default `whisper-large-v3`) | Client uploads audio (multipart field `audio`: webm, ogg, mpeg, mp4, wav, m4a, aac; max `UPLOAD_MAX_MB`) to `/voice/transcribe` → `{transcript}`. Calls `{base}/audio/transcriptions`; default base is `https://api.groq.com/openai/v1` for `groq`, `https://api.openai.com/v1` otherwise. For OpenAI set `SPEECH_TO_TEXT_MODEL=whisper-1` |

The admin panel can switch voice off (`AIConfiguration.voiceEnabled`); `/voice/interpret` then returns 503.

## Intents

Allowlisted in `intentSchema.js` (and mirrored in `shared/constants` as `VOICE_INTENTS`):

| Risk | Intents | Behaviour |
|------|---------|-----------|
| read | `NAVIGATE`, `SEARCH_PRODUCTS`, `APPLY_FILTERS`, `REMOVE_FILTERS`, `CLEAR_FILTERS`, `SORT_PRODUCTS`, `SHOW_SIMILAR`, `COMPARE_PRODUCTS`, `PRODUCT_DETAILS`, `GET_CART`, `GET_ORDER_STATUS`, `LIST_ORDERS`, `RETURN_ELIGIBILITY`, `KNOWLEDGE_QUESTION`, `GREETING`, `HELP`, `CONFIRM`, `CANCEL`, `UNKNOWN` | executed immediately |
| low | `ADD_TO_CART`, `ADD_TO_WISHLIST`, `UPDATE_CART_QUANTITY` | executed via `/voice/execute` without confirmation |
| low | `HUMAN_SUPPORT` | handled during `/voice/interpret` (opens a support conversation; sign-in required) |
| sensitive | `REMOVE_FROM_CART`, `CHECKOUT` | `requiresConfirmation: true` + `confirmationPrompt`; `/voice/execute` rejects them unless `confirmed: true` |

Checkout by voice only adds the product (if any) and navigates to the checkout page — "Nothing is ordered until you
confirm and pay." Payment is never triggered by voice.

## Example commands

Most rows below are asserted in `backend/tests/ai.test.js`.

| Say | Result |
|-----|--------|
| "Show me men's black shirts under 1000 rupees" | `APPLY_FILTERS` → `{category: mens-clothing, subcategory: shirts, gender: men, color: [Black], maxPrice: 1000}`, route `/products?…`, count equals `GET /products` with the same query |
| "Show me clothes" → "Only men's clothes" → "Black color" → "Under 1500" → "Sort by lowest price" | each turn merges into the previous filter state |
| "Remove the color filter" / "Keep the brand filter but remove the price filter" | `REMOVE_FILTERS` (other filters kept) |
| "Change the maximum price to 2000", "Show only black and blue products" | updates / replaces values |
| "Remove all filters" | `CLEAR_FILTERS` |
| "Show products with at least 20 percent discount", "rating above 4" | `minDiscount: 20`, `minRating: 4` |
| "Show me mobile phones", "Show Nike shoes" | category synonym → `smartphones`; brand `nike` + category `footwear` |
| "Go to my cart", "Open home page", "Show my orders" | `NAVIGATE` (orders/wishlist/profile/addresses/notifications/returns require sign-in → login navigation) |
| "Add two of these to my cart" (product focused) | `ADD_TO_CART` with `quantity: 2` → `/voice/execute` updates the real cart |
| "Add this to my wishlist" with nothing focused | `needsClarification: true` ("Which product do you mean?") |
| "Buy this" | `CHECKOUT`, `requiresConfirmation: true` |
| "Compare the first two", "Which one is cheaper?" | `COMPARE_PRODUCTS` from real stored attributes |
| "What is your return policy?" | `KNOWLEDGE_QUESTION` → answered from RAG with sources |

Product references: "this / it / this one" → `focusedProductId`; "first … sixth / last" → index into
`visibleProductIds`; quantities from digits or words ("two of these", "a couple of these").

## Filter state (`filterState.js`)

Canonical shape shared by voice, chat, the product listing UI and the URL:

```js
{ q, category, subcategory, brand[], color[], size[], material[], gender,
  minPrice, maxPrice,            // rupees
  minRating, minDiscount, inStock, sort, attrs: { ram: ['16GB'] } }
```

* `fromClient` converts URL-style values (comma strings, numeric strings) to typed values.
* `merge(current, patch, {additive})` keeps unrelated keys; `SEARCH_PRODUCTS` starts from an empty state, `APPLY_FILTERS`
  and `SORT_PRODUCTS` merge into the current state.
* `remove(current, keys, values)` removes whole filters (`price` removes min and max) or single values (one colour/brand).
* `validateAgainstCatalog` drops values that do not exist in the live catalog and reports them as `problems`
  (spoken back, e.g. an unknown brand), so the UI never shows a filter that silently does nothing.
* `navigation.filtersToQuery` serialises the state to the listing URL (`/products?category=…&color=Black,Blue&maxPrice=1500&attr_ram=16GB`).

## Navigation allowlist (`navigation.js`)

The AI/voice layer can only return these targets; routes are built server-side from validated params.

| Target | Web route | Expo Router screen |
|--------|-----------|--------------------|
| home | `/` | `/(tabs)` |
| product-listing | `/products` (+ filter query) | `/products` |
| product | `/products/:slug` | `/product/:slug` |
| categories | `/categories` | `/(tabs)/categories` |
| cart | `/cart` | `/(tabs)/cart` |
| wishlist | `/wishlist` | `/wishlist` |
| orders | `/account/orders` | `/orders` |
| order-detail | `/account/orders/:id` | `/orders/:id` |
| profile | `/account/profile` | `/(tabs)/account` |
| addresses | `/account/addresses` | `/addresses` |
| notifications | `/account/notifications` | `/notifications` |
| returns | `/account/returns` | `/orders` |
| checkout | `/checkout` | `/checkout` |
| support | `/support` | `/support` |
| login | `/login` | `/login` |
| assistant | `/assistant` | `/assistant` |

Clients must route only via `navigation.route` / `navigation.screen` — never from free text.

## LLM-assisted interpretation

When the rule engine returns `UNKNOWN` or confidence < 0.5 (except knowledge questions) and an LLM provider is
configured, the transcript (≤ 300 chars) is sent with a strict JSON-only prompt listing the allowed intents, sort
values, navigation targets and the live category/brand slugs. The output is parsed and validated with the same
`actionSchema`; anything invalid is discarded. Without an LLM the rule engine is the only interpreter (fast,
deterministic and unit-tested).

## Logging & privacy

Each interpretation writes a `VoiceCommandLog` (transcript ≤ 500 chars, intent, engine, action summary, validity,
execution, result count, latency) and a `voice_command_executed` analytics event. Audio sent to `/voice/transcribe`
is held in memory for the provider call and not stored.

## Client integration checklist

1. Send `X-Guest-Id` (guests) or the bearer token, and pass `context` (current route, filters, focused product,
   visible product ids) so references like "this" and "the second one" resolve.
2. Apply `navigation` for read-only results and show/speak `message`.
3. For `ADD_TO_CART`, `ADD_TO_WISHLIST`, `UPDATE_CART_QUANTITY` call `/voice/execute` with the returned `payload`.
4. For `requiresConfirmation`, ask the user (`confirmationPrompt`) and only then call `/voice/execute` with `confirmed: true`.
5. When `needsClarification` or `requiresAuth` is set, prompt the user accordingly.
