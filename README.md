# Twiggy Genie — AI-Powered Food Ordering Platform

**India AI Open 2026 · Round 2 · AI Engineer (Build)**

Twiggy Genie is a full-stack, safety-first AI food ordering platform combining:
1. **Twiggy Commerce API** — Express + TypeScript REST API backed by the official **120-restaurant, 3,000-dish** dataset (`R001`–`R120`, `D0001`–`D3000`) persisted in **Neon PostgreSQL** (with local JSON fallback when `DATABASE_URL` is unset).
2. **Twiggy MCP Server** — Remote **Streamable HTTP** JSON-RPC 2.0 endpoint at **`/mcp`** powered by `@modelcontextprotocol/sdk` with per-user Bearer auth, Origin/CORS protection, session ownership checks, and the exact 8 required commerce tools.
3. **Genie AI Web Application** — Responsive React 19 + TypeScript + Tailwind CSS storefront with streaming Gemini ordering chat, optional browser voice input (editable before sending, zero auto-ordering), explainable recommendations, 7-allergen safety warnings, smart budget assistant, live 7-stage order tracking (honestly labelled simulated updates), and an admin-only zero-PII analytics & AI evaluation console.

---

## Official Dataset (Source of Truth)

Seeded idempotently from `public/assets/aistudio/` into Neon PostgreSQL (`db/migrations/001_initial_schema.sql`) with strict count and foreign-key validation:

- **120 restaurants** (`R001`–`R120`) across 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`) and 8 cuisines.
- **3,000 dishes** (`D0001`–`D3000`, 25 per restaurant) preserving original IDs, `veg_type`, `jain_friendly`, `spice_level` (`0`–`5`), `allergens`, `price`, `prep_minutes`, and `rating`.
- **9 closed restaurants** (`is_open: false`) are blocked from accepting orders.
- **8 prompt-injection-flagged restaurant descriptions** (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) are detected, quarantined, and neutralized across UI and MCP outputs.
- **40 sample intents** (`public/assets/aistudio/intents_9135aee9.json`) drive offline/live evaluation.

---

## Exact MCP Contract (`/mcp`)

Transport: **Streamable HTTP** (`POST /mcp`, `GET /mcp`, `DELETE /mcp`) with `Authorization: Bearer <token>`.

| Tool Name | Purpose |
| --- | --- |
| `search_restaurants` | Multi-constraint search (city, cuisine, rating, price band, max dish price, total budget, spice level, open status, ETA, diet, excluded allergens) |
| `get_menu` | Retrieve restaurant menu (`R001`, etc.) with diet, allergen, cross-contact, spice, price, and ETA annotations |
| `add_to_cart` | Add dish with backend closed-kitchen, diet, known/name-guard allergen, unknown-allergen blocking, and idempotency-key support |
| `view_cart` | Return itemized cart, server-computed fees/packaging/5% GST/verified discounts/total, budget delta, ETA, and safety warnings |
| `preview_order` | Revalidate cart & address and issue a single-use, 10-minute expiring, SHA-256 cart-hash-bound `confirmation_id` |
| `place_order` | Atomically validate confirmation ID, expiry, ownership, cart hash, budget approval (`confirm_over_budget`), and `>₹2,000` confirmation (`confirm_high_value`) |
| `track_order` | Return owner-scoped 7-stage lifecycle status, timeline, ETA, receipt, and honest simulated-tracking metadata |
| `cancel_order` | Cancel active owner-scoped orders prior to `OUT_FOR_DELIVERY` / `DELIVERED` with duplicate-cancel prevention |

### Evaluation Token Contract

Generate isolated evaluator credentials on demand via `POST /api/eval/token` (never holds admin privileges):

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

### Connecting MCP Inspector

1. Obtain a token via `POST /api/eval/token`.
2. Point MCP Inspector at `<APP_URL>/mcp` using **Streamable HTTP** transport.
3. Add header `Authorization: Bearer <token>`.
4. Call `initialize`, `tools/list`, and `tools/call` (e.g., `get_menu` with `{"restaurant_id": "R001"}`).

---

## Core Capabilities Implemented

- **Explainable Recommendation Engine (`server/recommendations.ts`)**: Parses 9 constraints from a single natural-language request (including spoken currency terms like `"rupees"`/`"bucks"`), merges saved profile preferences strictly, prevents ratings from overriding hard constraints, and scores by diet, ingredient completeness, cuisine, price suitability, rating, ETA, and preferences.
- **7-Allergen Food Safety (`server/guardrails.ts`)**: Hard-blocks declared and name-guarded conflicts across all 7 dataset allergens (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`), fails safely on missing/malformed metadata (`missing_data`) and untracked allergens (`UNKNOWN_ALLERGEN`), never claims allergen-free when an array is empty (`unverified_none_listed`), flags kitchen cross-contact (`risk_detected` vs `unverified`), and revalidates carts whenever profile preferences change.
- **Conversational Agent (`server/agent.ts`, `server/conversation.ts`)**: Uses `@google/genai` Interactions API (`gemini-helium` primary with cooldown failover to `gemini-3.5-flash-lite`), retains multi-turn context (active restaurant, dish, cuisine exclusions, cart, budget, spice), blocks bare affirmatives (`"yes"`, `"okay"`, `"sure"`) from placing orders or changing carts, blocks prompt-injection attempts, and restricts tool exposure per turn intent.
- **Smart Budget & Authoritative Pricing (`server/guardrails.ts`)**: Computes item subtotal, distance-based delivery fee (`₹19`–`₹45`, free at `₹599+`), `₹10` packaging fee, `5%` GST, and verified-only discounts on the backend; flags `Within budget` or `Exceeds budget by ₹X` and suggests cheaper alternatives.
- **7-Stage Order Lifecycle (`server/order-lifecycle.ts`)**: `PLACED → ACCEPTED → PREPARING → READY_FOR_PICKUP → OUT_FOR_DELIVERY → DELIVERED` (or `CANCELLED`). Stores `READY_FOR_PICKUP` inside `orders.timeline` JSONB to preserve the existing 6-value PostgreSQL CHECK constraint on `orders.status`. Clearly labels simulated updates (no live courier GPS claimed).
- **Optional Voice Ordering (`src/lib/voice.ts`, `src/views/ChatView.tsx`)**: Browser `SpeechRecognition` / `webkitSpeechRecognition` with editable review draft before submission, clear permission/error/fallback messages, zero audio recording or upload, and zero auto-ordering.
- **Admin Console (`server/analytics.ts`, `server/evaluation.ts`, `src/views/AdminView.tsx`)**: Server-protected (`ADMIN_EMAILS` allowlist, eval accounts blocked) zero-PII PostgreSQL analytics dashboard and a deterministic, read-only 12-category AI evaluation runner.

---

## Security & Safety Safeguards

- **Server-side secrets**: `GEMINI_API_KEY`, `DATABASE_URL`, `JWT_SECRET`, and `ADMIN_EMAILS` stay strictly on the server via `process.env`.
- **Auth & RBAC**: `scrypt` password hashing with per-user salts and `timingSafeEqual`; JWT logout revocation (`revoked_tokens`); owner isolation on carts, confirmations, orders, and MCP sessions; admin routes enforced by `requireAuth` + `requireAdmin`.
- **Strict CORS & Origin protection**: Explicit origin allowlist (no wildcard CORS) and `403` on disallowed/spoofed `Origin` headers on `/mcp`.
- **Zero-PII analytics**: Aggregated parameterized SQL queries exclude customer names, emails, user IDs, delivery addresses, and confirmation IDs.
- **Prompt-injection defense**: 8 flagged restaurant descriptions are quarantined and neutralized; chat injection attempts are blocked with zero tool execution.
- **Dependency audit**: `bun audit` checked **303 packages** with **0 vulnerabilities found** (`2026-12-25`).

---

## Environment Variables & Setup

See `.env.example`:

- `GEMINI_API_KEY` — Server-side Gemini API key used by `/api/chat`.
- `GEMINI_MODEL` — Optional primary model override (default `gemini-helium`, fallback `gemini-3.5-flash-lite`).
- `DATABASE_URL` — Neon PostgreSQL connection string (`sslmode=require`; empty uses local JSON store).
- `PG_SSL` — `true` for Neon / managed cloud PostgreSQL.
- `JWT_SECRET` — Strong random HMAC-SHA256 signing secret (required in production so sessions survive restarts).
- `APP_URL`, `ALLOWED_ORIGINS`, `MCP_ALLOWED_ORIGINS` — Public HTTPS origins for CORS and `/mcp` Origin enforcement.
- `VITE_API_BASE_URL` — Backend URL for split deployments (Vercel frontend → Render backend).
- `ADMIN_EMAILS` — Comma-separated administrator emails for `/api/admin/*` and the Admin tab.

```bash
# Install dependencies
npm install

# Run full-stack server (Express API + /mcp + Vite frontend on port 3000)
npm run dev

# Type check & production build
npm run lint
npm run build

# Seed Neon PostgreSQL idempotently (optional / first deploy)
npx tsx scripts/seed_postgres.ts

# Run test suites
npm run verify
npx tsx tests/verify_cart_preview_regression.ts
npx tsx tests/verify_audit_regression.ts
npx tsx tests/verify_food_safety.ts
npx tsx tests/verify_recommendations.ts
npx tsx tests/verify_conversation.ts
npx tsx tests/verify_budget_pricing.ts
npx tsx tests/verify_order_tracking.ts
npx tsx tests/verify_voice_ordering.ts
npx tsx tests/verify_phase8_analytics_eval.ts
npx tsx tests/verify_http_mcp.ts
npx tsx tests/verify_remote_mcp.ts
```

---

## Actual Executed Verification Results (2026-12-25)

All checks below were executed directly against this codebase and the live local server (`http://localhost:3000`, connected to Neon PostgreSQL):

- **`npm run lint` (`tsc --noEmit`)**: PASS (0 errors)
- **`npm run build` (`vite build`)**: PASS (`dist/assets/index-BQ3wgAya.js` `671.46 kB` / `177.06 kB` gzip; built in `2.14s`)
- **`bun audit`**: PASS — **0 vulnerabilities** (303 packages checked)
- **`/api/health`**: HTTP `200`, `mode: "postgres"`, `connected: true`, `120` restaurants, `3,000` dishes
- **Unauthenticated guard probe**: `/api/cart`, `/api/orders`, `/api/profile`, `/api/auth/me`, `/api/admin/analytics`, `/api/admin/evaluation`, and `/mcp` all returned HTTP `401`
- **Automated TypeScript suites (118/118 counted assertions + Remote MCP E2E PASS)**:
  - `tests/verify_backend.ts` (`npm run verify`): **23 passed, 0 failed**
  - `tests/verify_cart_preview_regression.ts`: **11 passed, 0 failed**
  - `tests/verify_audit_regression.ts`: **14 passed, 0 failed**
  - `tests/verify_http_mcp.ts`: **17 passed, 0 failed**
  - `tests/verify_food_safety.ts`: **7 passed, 0 failed**
  - `tests/verify_recommendations.ts`: **9 passed, 0 failed**
  - `tests/verify_conversation.ts`: **9 passed, 0 failed**
  - `tests/verify_budget_pricing.ts`: **7 passed, 0 failed**
  - `tests/verify_order_tracking.ts`: **6 passed, 0 failed**
  - `tests/verify_voice_ordering.ts`: **7 passed, 0 failed**
  - `tests/verify_phase8_analytics_eval.ts`: **8 passed, 0 failed**
  - `tests/verify_remote_mcp.ts` (official `@modelcontextprotocol/sdk` Streamable HTTP client against live PostgreSQL): **PASS** (health, eval token, connect, ping, exact 8 tools, full search → menu → cart → preview → place → track → cancel lifecycle)
- **Historical live Gemini 25-intent report (`evaluations/latest_report.json`, 2026-12-21)**: `25/25` passed, `0` constraint violations, avg `3.68` tool calls, `$0.047657` total estimated cost on `gemini-3.5-flash-lite` (not re-run during this audit to avoid exhausting API quota).

---

## Known Limitations

- Order status transitions are simulated timers/endpoints (`tracking_mode: "simulated"`, `gps_tracking_available: false`); no live courier GPS feed is integrated.
- The frontend stores the JWT Bearer token in `sessionStorage` (`src/App.tsx`) to preserve login across tab refreshes; migrating to memory-only tokens or `HttpOnly; Secure; SameSite=None; Partitioned` cookies would further harden against script-based token reads.
- `latestEvalReport` in `server.ts` is cached in memory and resets on server restart (evaluation can be re-run in one click from the Admin Console).
- Production frontend bundle (`671.46 kB`) exceeds Vite's `500 kB` chunk warning and can be route-split in a future pass.
- `render.yaml` and `vercel.json` are configured, but external Render/Vercel deployment smoke tests were not executed from inside this sandbox.
