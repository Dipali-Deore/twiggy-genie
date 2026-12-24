# Twiggy Genie — Architecture

## System Overview

```text
┌───────────────────────────┐        ┌──────────────────────────────┐
│   Genie AI Web App        │        │  External MCP Client / Eval  │
│   React + Vite + Tailwind │        │  Inspector / run_evals.py    │
└─────────────┬─────────────┘        └──────────────┬───────────────┘
              │ HTTPS (Bearer JWT)                  │ Streamable HTTP
              │ /api/* + SSE                        │ POST/GET/DELETE /mcp
              ▼                                     ▼
┌───────────────────────────────────────────────────────────────────┐
│                Express Full-Stack Server (server.ts)              │
│                                                                   │
│  ┌────────────────┐  ┌──────────────────┐  ┌───────────────────┐  │
│  │ Auth & Tokens  │  │  Gemini Agent    │  │  MCP Server       │  │
│  │ server/auth.ts │  │  server/agent.ts │  │  server/mcp-      │  │
│  │ scrypt + JWT   │  │  helium → lite   │  │  server.ts        │  │
│  └───────┬────────┘  └────────┬─────────┘  └─────────┬─────────┘  │
│          │                    │ (exact same handlers)│            │
│          ▼                    ▼                      ▼            │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │        Shared Commerce & Guardrail Layer                    │  │
│  │        server/mcp-tools.ts  +  server/guardrails.ts         │  │
│  │   • Diet & known/unknown allergen gates                     │  │
│  │   • Distance/ETA calculator  • Prompt-injection sanitizer   │  │
│  │   • Server-side INR pricing  • Single-use confirmation ID   │  │
│  │   • Budget approval gate     • >₹2,000 extra confirmation   │  │
│  └────────────────────────────┬────────────────────────────────┘  │
│                               ▼                                   │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │        Transactional Persistent Store (server/db.ts)        │  │
│  │        data/twiggy.db.json (gitignored, atomic rollback)    │  │
│  │        Seeded: 120 restaurants · 3,000 dishes · 6 cities    │  │
│  └─────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────┘
```

## Normalized Data Tables

1. `users` — `id`, `email`, `name`, `password_hash` (`scrypt`), `is_eval_user`, timestamps.
2. `user_profiles` — `user_id` (FK), `diet`, `allergens[]`, `city`, `default_address`, `lat`, `lng`, `budget`, `spice_preference`.
3. `restaurants` — Official `R001`–`R120` records plus `injection_flagged` and `injection_reasons`.
4. `dishes` — Official `D0001`–`D3000` records linked via `restaurant_id` (FK).
5. `carts` — Per-user active cart scoped by `user_id` and `restaurant_id`.
6. `cart_items` — `cart_id`, `dish_id`, `quantity`, `unit_price`.
7. `order_confirmations` — `id` (`CNF-...`), `user_id`, `cart_id`, `cart_hash` (SHA-256), `pricing`, `delivery_address`, `requires_high_value_confirm`, `requires_budget_confirm`, `expires_at`, `used_at`, `invalidated_at`.
8. `orders` — `id` (`ORD-...`), `user_id`, `restaurant_id`, `confirmation_id`, `status`, pricing, ETA breakdown, `high_value_confirmed`, `budget_confirmed`, `timeline[]`, `cancelled_reason`.
9. `order_items` — Immutable line-item snapshots captured at `place_order`.
10. `chat_sessions` — Per-user conversation history with `last_interaction_id` and structured tool-call traces.
11. `revoked_tokens` — Revoked JWT `jti` identifiers populated on logout.

## MCP Flow & Shared Tool Execution

External MCP clients call `POST /mcp` (JSON-RPC 2.0 `initialize`, `ping`, `tools/list`, `tools/call`) with `Authorization: Bearer <token>`, supporting both JSON responses and Streamable HTTP SSE (`Accept: text/event-stream`). The internal Gemini AI agent (`server/agent.ts`) declares the exact same `MCP_TOOL_DEFINITIONS` schemas and executes the exact same `executeMcpTool(name, userId, args)` dispatcher — guaranteeing zero behavior drift between web chat and remote MCP evaluators.

## Confirmation, Budget & High-Value Safety Flow

```text
add_to_cart(dish_id, quantity)
   ├─ verifies restaurant.is_open === true
   ├─ verifies diet compatibility (veg / jain / eggetarian / nonveg)
   ├─ verifies known allergens (label + conservative dish-name guard)
   ├─ fails safely (UNKNOWN_ALLERGEN) for untracked allergens (e.g. sesame)
   └─ invalidates any unused order_confirmations for this cart

preview_order(delivery_address?)
   ├─ revalidates open status, diet, and known/unknown allergens
   ├─ computes Haversine distance, ETA = prep + travel, INR fees & 5% GST
   ├─ checks requires_budget_confirm (total > saved budget)
   ├─ checks requires_high_value_confirm (total > ₹2,000)
   ├─ hashes (user_id, cart_id, restaurant_id, address, sorted items)
   └─ issues single-use CNF-... token expiring in 10 minutes

place_order(confirmation_id, confirm_over_budget?, confirm_high_value?)
   └─ inside db.transaction():
       1. confirmation exists & belongs to authenticated user
       2. unused, non-invalidated, and unexpired
       3. live cart hash === confirmation.cart_hash
       4. restaurant still open; every dish revalidated for diet & allergens
       5. if total > user.budget -> requires confirm_over_budget === true
       6. if total > ₹2,000 -> requires confirm_high_value === true
       7. creates order + order_items, marks used_at, clears cart atomically
```

## Security Decisions

- **No secrets in frontend or git**: `GEMINI_API_KEY` and `JWT_SECRET` stay strictly server-side; `.gitignore` excludes `.env*` (except `.env.example`) and runtime `data/`.
- **In-memory JWT storage**: Browser holds Bearer tokens in React memory instead of `localStorage`/`sessionStorage` to reduce XSS exfiltration risk.
- **Scrypt password hashing**: Per-user random 16-byte salts with `crypto.timingSafeEqual` verification; `password_hash` is never serialized in API responses.
- **Token revocation**: `POST /api/auth/logout` records the token `jti` in `revoked_tokens`, returning `401` on subsequent reuse.
- **Fail-safe unknown allergen policy**: Because the dataset tracks exactly 7 allergens (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`), any untracked allergen is explicitly flagged and blocked from ordering instead of silently passing.
- **Prompt-injection quarantine**: Restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) are treated strictly as untrusted data, neutralized on display and MCP tool responses, and backed by hard server-side confirmation checks.
- **Resilient LLM routing & cost accounting**: `server/agent.ts` tries `PRIMARY_MODEL` (`gemini-helium` or `GEMINI_MODEL` env override) with automatic cooldown failover to `gemini-3.5-flash-lite` on transient `503`/daily-quota `429` errors, and tracks actual input/output token counts and estimated USD cost per request.
