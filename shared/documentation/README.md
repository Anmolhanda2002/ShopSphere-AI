# Shared documentation

Cross-application reference material. Full project documentation lives in [`/docs`](../../docs):

| Document | Contents |
|----------|----------|
| [ARCHITECTURE.md](../../docs/ARCHITECTURE.md) | Applications, backend layers, request flow, real-time, jobs |
| [DATABASE_SCHEMA.md](../../docs/DATABASE_SCHEMA.md) | All Mongoose collections, fields and indexes |
| [API_DOCUMENTATION.md](../../docs/API_DOCUMENTATION.md) | Every REST endpoint, auth, permissions, Socket.IO events |
| [AI_RAG_ARCHITECTURE.md](../../docs/AI_RAG_ARCHITECTURE.md) | Assistant, tools, providers, embeddings, RAG pipeline |
| [VOICE_ASSISTANT.md](../../docs/VOICE_ASSISTANT.md) | Voice pipeline, intents, filter state, safety |
| [DEPLOYMENT.md](../../docs/DEPLOYMENT.md) | Docker, production configuration, backups |
| [DEVELOPMENT_GUIDE.md](../../docs/DEVELOPMENT_GUIDE.md) | Local setup, seeding, demo accounts, tests |

## Glossary

| Term | Meaning |
|------|---------|
| paise | Integer minor currency unit used for all stored/returned money (₹1 = 100 paise) |
| variant | Size/colour/configuration of a product; embedded in `Product.variants[]`, holds the authoritative stock |
| guest id | Random client id sent as `X-Guest-Id` so guests can use the cart and the AI assistant |
| filter state | Canonical product-listing filter object shared by the URL, the listing UI, chat and voice |
| navigation target | Allowlisted destination key (e.g. `cart`, `orders`) that the AI/voice layer may return |
| knowledge document / chunk | RAG source document and its embedded text chunks |
| engine | How an assistant answer was produced: `llm`, `rule-based` or `fallback` |

## Using the shared package

`shared/` is a dependency-free ES module package (`@shopsphere/shared`). A Vite or Expo app can import it by
relative path, e.g. `import { ORDER_STATUS_LABELS } from '../../../shared/constants/index.js'`, or add it as a
`file:` dependency. The backend keeps its own CommonJS copy in `backend/src/constants`; run `npm test` inside
`shared/` to verify both are still identical.
