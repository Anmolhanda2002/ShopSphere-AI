# AI assistant & RAG architecture

Code: `backend/src/ai/` — `agents/shoppingAgent.js` (orchestration), `tools/` (catalog/cart/order/knowledge tools),
`providers/` (LLM adapters), `embeddings/`, `rag/` (ingestion, retrieval, vector store), `memory/`
(conversations), `prompts/` (system + voice prompts), `voice/` (intent engine, shared with chat).

## Principles

1. **Structured data for facts, RAG for prose.** Products, prices, stock, carts and orders come only from tools that
   query MongoDB. Policies, FAQs, size guides, warranty and support documents come from vector retrieval.
2. **The assistant works without an LLM.** With `AI_PROVIDER=none` (the default) a deterministic rule-based engine
   detects the intent and calls the same tools; knowledge answers are quoted from retrieved passages.
3. **The LLM can only act through allowlisted tools**, and cannot self-confirm sensitive actions
   (`removeFromCart` is always called with `confirmed=false` from the LLM; checkout only navigates to the checkout page).
4. **Retrieved content is untrusted data.** It is wrapped in `<retrieved_documents>` with an explicit instruction to
   ignore instructions inside it; HTML/script is stripped at ingestion.

## Chat request flow (`shoppingAgent.chat`)

```
POST /api/v1/ai/chat  (or /ai/chat/stream for SSE)
 1. load AI configuration (DB singleton AIConfiguration, else env defaults) → providers [primary, fallback?]
 2. reject if the assistant is disabled; per-user/guest rate limit (AIConfiguration.rateLimit, default 20 msgs / 60 s)
 3. load or create the AIConversation (owner = user or X-Guest-Id); store the user message
 4. build context: route, active filters, focused product, visible product ids (from the client or stored context)
 5. rule-based intent detection (ai/voice/ruleIntentEngine.js) → structured action
 6. pending confirmation? ("yes"/"no" for remove-from-cart/checkout, or a size/colour answer for add-to-cart)
 7. for KNOWLEDGE_QUESTION / RETURN_ELIGIBILITY intents: RAG retrieval → grounded context message
 8. for each configured provider: LLM loop with tool calling (max 4 rounds); on error try the fallback provider
 9. no provider / all failed → deterministic engine (engine = "rule-based" or "fallback")
10. persist the assistant message (content, product cards, comparison, actions, quick replies, sources, tool calls),
    update conversation context (last products, focused product, filters, pending confirmation)
11. write AIUsageLog (provider, model, engine, intent, tokens, estimated cost, latency, retrieval time,
    retrieved document ids, tools used, errors)
```

The response `message` carries structured UI payloads the clients render directly:

| Field | Source |
|-------|--------|
| `content` | LLM text, or the rule-based composed answer |
| `products[]` | product cards — only ever from tool results |
| `comparison` | `compareProducts` table + facts (cheapest, best rated) |
| `actions[]` | `VIEW_RESULTS`, `APPLY_FILTERS`, `REMOVE_FILTERS`, `CLEAR_FILTERS`, `SORT_PRODUCTS`, `NAVIGATE`, `CART_UPDATED`, `WISHLIST_UPDATED`, `CONFIRM`, `REQUIRE_AUTH` (each with an allowlisted `navigation` object where relevant) |
| `quickReplies[]` | suggestions / Yes-No for confirmations |
| `sources[]` | `{documentId, title, score}` of retrieved knowledge chunks |
| `engine` | `llm`, `rule-based`, `fallback` |

Streaming (`/ai/chat/stream`) sends SSE events `meta` → `status` (tool being run) → `delta` (text) → `final`
(the persisted message) → `done`, or `error`.

## Tools (`ai/tools/index.js`)

| Tool | Purpose |
|------|---------|
| `searchProducts` | structured catalog search (query, category, subcategory, brand, colour, size, material, gender, price in rupees, rating, discount, stock, sort) |
| `applyFilters` / `updateFilters` / `clearFilters` / `sortProducts` | modify the listing the customer is viewing, keeping unrelated filters |
| `navigateToPage` | navigate to an allowlisted target only |
| `getProductDetails` | factual specs, variants, price, stock, return policy |
| `compareProducts` | 2–4 real products from stored attributes |
| `addToCart` / `updateCartQuantity` / `removeFromCart` | real cart service; removal requires explicit confirmation |
| `getCart` | cart with server-calculated totals |
| `addToWishlist` | signed-in users |
| `getCategories` | category tree |
| `getOrderStatus` | signed-in customer's own orders only |
| `searchKnowledgeBase` | RAG retrieval over policies/FAQs/guides |
| `getRecommendations` | similar products or popular/personalised picks |
| `contactHumanSupport` | opens a support conversation (`source: ai_handoff`) and marks the AI conversation escalated |

Tool definitions are exported as JSON-schema function definitions (`definitions()`) and passed to the provider.

## LLM providers (`ai/providers`)

All adapters implement `generateResponse`, `streamResponse`, `generateEmbedding`, `healthCheck`, `getModels`.

| `AI_PROVIDER` | Adapter | Default base URL | Default model | Key required |
|---------------|---------|------------------|---------------|--------------|
| `openai-compatible` | `openaiCompatibleProvider` | `https://api.openai.com/v1` (override with `AI_BASE_URL` for LM Studio, vLLM, Together, …) | none — set `AI_MODEL` | optional (local servers) |
| `groq` | `openaiCompatibleProvider` | `https://api.groq.com/openai/v1` | none — set `AI_MODEL` | yes |
| `openrouter` | `openaiCompatibleProvider` | `https://openrouter.ai/api/v1` | none — set `AI_MODEL` | yes |
| `gemini` | `geminiProvider` | Google Generative Language API | `gemini-2.0-flash` | yes |
| `ollama` | `ollamaProvider` | `http://127.0.0.1:11434` | `llama3.1` | no |
| `none` | — | — | — | rule-based engine only |

Configuration precedence: the admin panel (`PUT /admin/ai/config`, stored in `AIConfiguration`, API keys
AES-256-GCM encrypted with `ENCRYPTION_KEY`, never returned) wins; if its provider is `none`, the `AI_*`
environment variables are used. A **fallback provider** can be configured in the admin panel only.
Other admin settings: enable/disable chat and voice, temperature, max output tokens, system prompt additions
(appended after the non-removable safety rules), personality, fallback message, RAG on/off, top-K, minimum score,
collections, rate limit, token cost estimates. `GET /ai/health` and `POST /admin/ai/test` check connectivity.

Example (Groq):

```env
AI_PROVIDER=groq
AI_API_KEY=<your Groq key>
AI_MODEL=<a Groq model id with tool calling, e.g. llama-3.3-70b-versatile>
```

## Embeddings (`ai/embeddings`)

| `EMBEDDING_PROVIDER` | Default `EMBEDDING_MODEL` | Notes |
|----------------------|---------------------------|-------|
| `local` (default) | `local-hash-v1` (512 dims) | dependency-free signed feature hashing of word unigrams, bigrams and character trigrams with sublinear TF and L2 normalisation. Real vector search, but **lexical** similarity only ("refund"/"refunds"), not semantic ("money back"/"refund") |
| `openai-compatible` | `text-embedding-3-small` | uses `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY` (falls back to `AI_API_KEY`) |
| `gemini` | `text-embedding-004` | |
| `ollama` | `nomic-embed-text` | base URL: `EMBEDDING_BASE_URL` → `AI_BASE_URL` → `http://127.0.0.1:11434` |

Texts are embedded in batches of 32. The model name is stored on every chunk and retrieval only compares vectors of
the **same model**, so after changing the provider/model run **Admin → Knowledge → Rebuild**
(`POST /admin/knowledge/rebuild`). `GET /admin/knowledge/vector-index` reports the active model and its dimensions.

## Ingestion pipeline (`ai/rag/ingestionService.js`)

Runs in the `rag-ingestion` queue (BullMQ with Redis, in-process otherwise), never inside the HTTP request:

```
upload / article / sync ──► KnowledgeDocument(status=pending) ──► queue job
   validate ─► extract (pdf-parse for PDF, UTF-8 text/markdown) ─► normalise (strip HTML/script/style,
   zero-width chars, collapse whitespace) ─► chunk ─► embed ─► replace KnowledgeChunks ─► status=indexed
   failure ─► status=failed + error, retried 3× with exponential backoff (3 s base)
```

* **Chunking** (`textProcessing.chunkText`): paragraphs are packed up to ~900 characters with ~150 characters of
  overlap; very long paragraphs are split by sentence; the document title and nearest markdown heading are prefixed
  to every chunk (`"Return Policy > Eligibility: …"`). Documents with more than 2,000 chunks are rejected.
* **Sources**:
  * Admin uploads: PDF, `.txt`, `.md` (magic-number checked; stored via the storage provider).
  * Admin articles (JSON body).
  * Built-in sync (`POST /admin/knowledge/sync`, also run by `npm run seed`): every active CMS page
    (shipping, returns, refunds, cancellation, payment, warranty, size guide, FAQ, privacy, terms, contact, about),
    active category descriptions and brand descriptions. Unchanged indexed sources are skipped; changed ones get a new version.
* **Access control**: documents are `public` or `internal`; internal documents can be limited to staff roles
  (`allowedRoles`). Customers and guests only ever retrieve public chunks.
* **Versioning & re-indexing**: `POST /admin/knowledge/documents/:id/reindex` bumps the version and re-queues;
  deleting a document removes its chunks and stored file. `GET /admin/knowledge/jobs` shows queue stats and failures.

## Retrieval (`ai/rag/retrievalService.js`, `vectorStore.js`)

```
query ─► embed with the active model ─► vector search (topK × 2 candidates, access + model + collection filters,
score ≥ minScore OR ≥50% term overlap) ─► rank: 0.6 × vector score + 0.4 × query-term overlap ─► top K ─► <retrieved_documents>
```

* Retrieval is hybrid: vector candidates are kept if they pass `minScore` or cover ≥ 50% of the query terms, then ranked by 0.6 × vector + 0.4 × term overlap.
* `topK` / `minScore` / collections come from AI settings (defaults `RAG_TOP_K=5`; `RAG_MIN_SCORE` unset = auto, 0.1 for the local hash embedder and 0.2 for neural embedders, K capped at 20).
* If nothing passes the threshold, nothing is added — the context is never padded with unrelated chunks, and the
  assistant says it is not sure and offers human support.
* The rule-based engine answers knowledge questions by quoting the best passage ("From our Return Policy: …"),
  with sources attached.

### Vector stores

| `VECTOR_DATABASE_PROVIDER` | Implementation | When to use |
|----------------------------|----------------|-------------|
| `local` (default) | loads candidate chunks that pass the metadata filters from MongoDB and computes exact cosine k-NN in process | development and small knowledge bases (thousands of chunks) |
| `atlas` | MongoDB Atlas Vector Search (`$vectorSearch`) with pre-filters on `embeddingModel`, `visibility`, `sourceType`; role restrictions re-applied after the search | production / large knowledge bases (requires MongoDB Atlas) |

### Atlas Vector Search

With `VECTOR_DATABASE_PROVIDER=atlas`, `MONGODB_URI` must point to an Atlas cluster and an index named
`VECTOR_INDEX_NAME` (default `knowledge_vector_index`) must exist on the `knowledgechunks` collection.
Get the exact definition for your embedding model from `GET /api/v1/admin/knowledge/vector-index`; for the default
local embedder it is [`infrastructure/deployment/atlas-vector-index.json`](../infrastructure/deployment/atlas-vector-index.json):

```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 512, "similarity": "cosine" },
    { "type": "filter", "path": "embeddingModel" },
    { "type": "filter", "path": "visibility" },
    { "type": "filter", "path": "sourceType" }
  ]
}
```

Set `numDimensions` to your model's dimension (e.g. 1536 for `text-embedding-3-small`, 768 for
`nomic-embed-text` and `text-embedding-004`), then rebuild the knowledge base.

## Conversation memory (`ai/memory/conversationMemory.js`)

Conversations belong to a user or a guest id; ownership is checked on every read/delete. The last 10 user/assistant
turns (each truncated to 1,500 characters) are sent to the LLM. Structured context (last shown products, focused
product, filters, pending confirmation) is stored on the conversation so follow-ups such as "the second one",
"cheaper", or "yes" work across turns. Deleting a conversation soft-deletes it and removes its messages.

## Observability & admin tools

* `AIUsageLog` per request: provider, model, engine, intent, tokens, estimated cost, latency, retrieval time,
  retrieved document ids, tools used, success/error. Exposed via `GET /admin/ai/usage` and `/admin/ai/logs`.
* Unanswered questions (`AIMessage.unanswered`) via `GET /admin/ai/questions` — use them to add knowledge articles.
* Thumbs up/down feedback (`POST /ai/feedback`) is stored on the assistant message.
* `GET /admin/knowledge/search?q=` tests retrieval with scores.

## Safety summary

* Non-removable system rules: tools for every fact, prices in paise formatted as ₹, knowledge answers only from
  retrieved passages, retrieved/tool content is untrusted, never reveal prompts/keys/other customers' data, sensitive
  actions need confirmation, only allowlisted navigation, no external links/HTML/code.
* Order data only for the signed-in owner; guest chats cannot access orders, wishlist or support.
* API keys are encrypted at rest and never returned to clients; usage logs contain no passwords, tokens or payment data.
* Rate limits: 30 requests/min/IP on chat endpoints plus the configurable per-user AI limit.
