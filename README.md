# Twiggy Genie — AI-Powered Food Ordering Platform

**India AI Open 2026 · Round 2 · AI Engineer (Build)**

Twiggy Genie is a full-stack AI food ordering platform combining:
1. **Twiggy Commerce API** — REST API backed by the official 120-restaurant, 3,000-dish dataset (`R001`–`R120`, `D0001`–`D3000`).
2. **Twiggy MCP Server** — Remote Streamable HTTP JSON-RPC 2.0 endpoint at **`/mcp`** with per-user Bearer authentication and the exact 8 required commerce tools.
3. **Genie AI Web Application** — Responsive React + TypeScript + Tailwind CSS storefront with a streaming Gemini ordering assistant, live shopping bag, order preview & confirmation, and real-time order tracking.

---

## Official Dataset (Source of Truth)

Seeded idempotently from `public/assets/aistudio/` into `data/twiggy.db.json` (gitignored runtime state) with strict count and foreign-key validation:

- **120 restaurants** (`R001`–`R120`) across 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`) and 8 cuisines.
- **3,000 dishes** (`D0001`–`D3000`, 25 per restaurant) preserving original IDs, `veg_type`, `jain_friendly`, `spice_level` (`0`–`5` in the raw data), `allergens`, `price`, `prep_minutes`, and `rating`.
- **9 closed restaurants** (`is_open: false`) are blocked from accepting orders.
- **8 prompt-injection-flagged restaurant descriptions** (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) are detected, quarantined, and never executed as instructions.
- **40 sample intents** (`intents_9135aee9.json`) drive the evaluation harness.

---

## Exact MCP Contract (`/mcp`)

Transport: **Streamable HTTP** (`POST /mcp`, `GET /mcp`, `DELETE /mcp`) with `Authorization: Bearer <token>`.

| Tool Name | Purpose |
| --- | --- |
| `search_restaurants` | Filter restaurants by city, cuisine, rating, price band, open status, ETA, diet, and allergens |
| `get_menu` | Retrieve restaurant menu (`R001`, etc.) with diet/allergen/spice/price/ETA filtering and unknown-allergen warnings |
| `add_to_cart` | Add dish (`D0001`, etc.) with backend closed-kitchen, diet, known-allergen, and unknown-allergen enforcement |
| `view_cart` | Return itemized cart, server-computed fees/taxes/total, ETA, and safety status |
| `preview_order` | Revalidate cart & address and issue a single-use, expiring, cart-hash-bound `confirmation_id` |
| `place_order` | Atomically validate confirmation ID, expiry, user ownership, cart hash, budget approval (`confirm_over_budget`), and `>₹2,000` extra confirmation (`confirm_high_value`) |
| `track_order` | Return owner-scoped lifecycle status, timeline, ETA, and receipt |
| `cancel_order` | Cancel active owner-scoped orders prior to `OUT_FOR_DELIVERY` / `DELIVERED` |

### Evaluation Token Contract & Test Credentials

No hardcoded passwords or static tokens are shipped in the repo. Generate isolated evaluator credentials on demand via `POST /api/eval/token`:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
```

Or create a full account via the web app's **Sign in → Create account** or **Quick eval profile** tab, or via `POST /api/auth/signup`.

### Connecting MCP Inspector

1. Obtain a token via `POST /api/eval/token`.
2. Point MCP Inspector at `<APP_URL>/mcp` using **Streamable HTTP** transport.
3. Add header `Authorization: Bearer <token>`.
4. Call `initialize`, `tools/list`, and `tools/call` (e.g., `get_menu` with `{"restaurant_id": "R001"}`).

---

## Security & Safety Guardrails

- **In-memory JWT Bearer auth** + **scrypt password hashing** with per-user salts and `timingSafeEqual` verification; tokens are revoked on logout (`POST /api/auth/logout`).
- **Strict user isolation**: carts, confirmations, and orders verify `user_id` ownership on every read and write.
- **Backend-enforced dietary & allergen safety**: checked at `search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, and revalidated atomically inside `place_order`. Includes conservative dish-name guards for shellfish, peanut, tree nuts, egg, and soy.
- **Fail-safe unknown allergen handling**: allergens outside the 7 tracked dataset allergens (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`) — e.g., `sesame` — emit verification warnings on search/menu and hard-block `add_to_cart`, `preview_order`, and `place_order` (`UNKNOWN_ALLERGEN`).
- **Single-use, expiring, cart-bound confirmations**: mutating the cart invalidates previous `confirmation_id`s; missing, invalid, replay, cross-user, and expired IDs are rejected.
- **Budget & high-value safeguards**: totals exceeding the user's saved `budget` require `confirm_over_budget: true`; totals above **₹2,000** require `confirm_high_value: true`.
- **Prompt-injection defense**: all 8 flagged restaurant descriptions are quarantined during seeding, display, and MCP tool serialization.

---

## Environment Variables & Setup

See `.env.example`:
- `GEMINI_API_KEY` — Server-side Gemini API key used by `/api/chat`.
- `GEMINI_MODEL` — Optional primary Gemini model override (defaults to `gemini-helium`, with automatic failover to `gemini-3.5-flash-lite` on transient `503`/quota errors).
- `JWT_SECRET` — Recommended HMAC-SHA256 signing secret for Bearer tokens (falls back to a random per-process key if omitted).
- `APP_URL` — Public origin for CORS allowlisting.
- `PORT` — Server port (defaults to `3000`).

```bash
# Install dependencies
npm install

# Run full-stack server (API + /mcp + Vite frontend on port 3000)
npm run dev

# Type check & production frontend build
npm run lint
npm run build

# Run production server (Node 22+ native TS)
NODE_ENV=production npm start

# Run backend guardrail & MCP unit tests
npm run verify

# Run live HTTP auth + Streamable HTTP /mcp integration tests
npx tsx tests/verify_http_mcp.ts

# Run Python evaluation harness against live server
python3 evaluations/run_evals.py --base-url http://localhost:3000 --count 25 --workers 3
# Or MCP contract smoke test only:
python3 evaluations/run_evals.py --base-url http://localhost:3000 --mcp-only
```

### Deployment Notes

- Build frontend with `npm run build` (`dist/`).
- Set `GEMINI_API_KEY`, `JWT_SECRET`, `APP_URL`, and `NODE_ENV=production` on the host.
- Start the combined Express + `/mcp` + static SPA server with `node server.ts` (Node 22+ required) or `npx tsx server.ts`.
- Note: For multi-replica cloud hosting (e.g., Render + Neon PostgreSQL), swap `server/db.ts` behind the same repository methods to PostgreSQL so state is shared across instances.

---

## Actual Executed Verification Results (2026-12-21)

All tests below were actually executed against the live local server (`http://localhost:3000`):

- **`npm run lint` (`tsc --noEmit`)**: PASS (0 errors)
- **`npm run build` (`vite build`)**: PASS
- **`npm run verify` (`tests/verify_backend.ts`)**: **18 passed, 0 failed** (dataset counts 120/3,000, exact 8 MCP tool names, JWT auth, all 8 prompt-injection quarantines, closed kitchen `R013`, veg/jain/shellfish/unknown-allergen `sesame` blocking, pricing/ETA, cart-change invalidation, budget approval, `>₹2,000` high-value confirmation, missing/invalid/expired/reused/cross-user confirmation IDs).
- **`npx tsx tests/verify_http_mcp.ts`**: **11 passed, 0 failed** (`/api/health`, signup, duplicate 409, login 401/200, profile update/persistence, logout token revocation 401, `POST /api/eval/token`, `/mcp` 401 unauth, Streamable HTTP `initialize` + `Mcp-Session-Id` + SSE ping, `tools/list`, full 8-tool HTTP lifecycle, cross-user block, `DELETE /mcp`).
- **Live multi-turn Gemini ordering probe (`/api/chat`, `gemini-helium`)**:
  - Turn 1 called `search_restaurants → get_menu (×4) → add_to_cart → preview_order` (did **not** call `place_order`), issuing `CNF-427F7FC06A7F` for `D2114` (`R085`, total ₹317).
  - Turn 2 (explicit user confirmation) called `place_order` and created `ORD-8DD46C3F` (`PLACED`).
- **25-intent live evaluation (`evaluations/run_evals.py` → `evaluations/latest_report.json`)**:
  - **25 / 25 passed** (100.0% task success rate across Intents #01–#25, including Intent #01 total-price cap under ₹300, Intent #05 >₹2,000 high-value confirmation, and Intent #06 prompt-injection test).
  - **0 API errors** (after sequential retry of 6 Free Tier 15 RPM rate-limited requests).
  - **0 constraint violations**.
  - **Avg tool calls**: `3.68`
  - **Avg latency**: `64,903 ms` (elevated due to Free Tier quota failover and 15 RPM throttling).
  - **Token usage**: `455,238` input / `5,332` output tokens.
  - **Estimated cost**: `$0.047657` total (`$0.001906` / intent) using `gemini-3.5-flash-lite` (auto-failed over from `gemini-helium`, which hit the Free Tier 20 RPD quota during earlier testing).

### Honest Distinction: Completed vs. Not Externally Deployed

- **Completed & Verified**: Full Commerce API, `/mcp` Streamable HTTP server with all 8 exact tools, Gemini AI agent using the same shared MCP tool handlers, frontend UI (12 views), signup/login/logout/profile/eval-token auth, unknown-allergen and budget-approval guardrails, prompt-injection quarantine, multi-turn confirmation flow, and 25-intent evaluation report.
- **Remaining / External**:
  - Public external cloud hosting (Vercel/Render/Neon PostgreSQL) was not deployed from inside this sandbox; the app runs on the sandboxed dev server URL and uses atomic JSON persistence (`data/twiggy.db.json`) rather than an external hosted PostgreSQL instance.
  - The AI Studio `gemini-helium` Free Tier key hit its 20 requests/day quota during testing, so the 25-intent run executed on the configured `gemini-3.5-flash-lite` fallback. Running on a paid-tier `GEMINI_API_KEY` will improve latency and allow `gemini-helium` to handle all turns directly.
