# Twiggy Genie — Deployment Guide (Neon PostgreSQL + Render + Vercel)

This repository includes ready-to-use deployment configurations without fabricating live URLs or credentials. Follow these steps to deploy and verify Twiggy Genie in production.

## Architecture

- **Database:** Neon PostgreSQL (`db/migrations/001_initial_schema.sql`)
- **Backend API & Remote MCP Server (`/mcp`):** Render Web Service (`render.yaml`, Express 4 + `@modelcontextprotocol/sdk` Streamable HTTP)
- **Frontend SPA:** Vercel (`vercel.json`, React + Vite + Tailwind CSS)

> **Persistence status note:** `server/db.ts` currently runs the JSON-file store (`data/twiggy.db.json`) so existing local/sandbox flows remain unbroken until a live PostgreSQL instance is provisioned and verified. `server/db-postgres.ts`, `db/migrations/001_initial_schema.sql`, `scripts/seed_postgres.ts`, and `scripts/migrate_json_to_postgres.ts` provide the complete Neon/PostgreSQL schema, idempotent seeding, JSON migration, health check, and atomic single-use confirmation claim helper. Setting `DATABASE_URL` activates live PostgreSQL connectivity checks in `/api/health`.

---

## 1. Provision Neon PostgreSQL

1. Create a project and database in Neon (PostgreSQL 15+).
2. Copy the pooled or direct connection string (`postgresql://...?sslmode=require`).
3. Apply the schema and seed the official 120 restaurants & 3,000 dishes idempotently:

```bash
export DATABASE_URL="postgresql://<user>:<password>@<endpoint>.neon.tech/<db>?sslmode=require"
export PG_SSL="true"
npx tsx scripts/seed_postgres.ts
```

Expected verification output: `restaurants: 120`, `dishes: 3000`.

Optional — migrate existing local JSON records (`users`, `user_profiles`, `carts`, `orders`, `order_confirmations`, `chat_sessions`, `revoked_tokens`) without deleting `data/twiggy.db.json`:

```bash
npx tsx scripts/migrate_json_to_postgres.ts
```

---

## 2. Deploy Backend & `/mcp` on Render

1. Connect the GitHub repository in Render and select **Blueprint** (`render.yaml`) or create a Node Web Service with:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npx tsx server.ts`
   - **Health Check Path:** `/api/health`
2. Configure environment variables in Render Dashboard:
   - `NODE_ENV` = `production`
   - `PORT` = `10000`
   - `JWT_SECRET` = strong random 32-byte hex secret (`generateValue: true` in `render.yaml`)
   - `GEMINI_API_KEY` = your Gemini API key (server-side only; never prefix with `VITE_`)
   - `DATABASE_URL` = your Neon PostgreSQL connection string (`sslmode=require`)
   - `PG_SSL` = `true`
   - `APP_URL` = your Vercel HTTPS URL (e.g. `https://<your-vercel-app>.vercel.app`)
   - `ALLOWED_ORIGINS` = comma-separated allowed browser HTTPS origins (e.g. `https://<your-vercel-app>.vercel.app`)
   - `MCP_ALLOWED_ORIGINS` = optional additional HTTPS origins allowed on `/mcp`
3. Deploy and note the live Render HTTPS URL (`<RENDER_URL>`).

---

## 3. Deploy Frontend on Vercel

1. Import the same repository in Vercel (`vercel.json` is detected automatically).
2. Configure environment variable in Vercel:
   - `VITE_API_BASE_URL` = `<RENDER_URL>` (no trailing slash)
3. Deploy and note the live Vercel HTTPS URL (`<VERCEL_URL>`).
4. Add `<VERCEL_URL>` to `ALLOWED_ORIGINS` and `APP_URL` in Render (if not already set with a custom domain).

---

## 4. Post-Deployment Live Verification Checklist

Run these commands against your live deployed backend URL (`<RENDER_URL>`):

```bash
# 1. Health & database connectivity
curl -sf "<RENDER_URL>/api/health" | jq .

# 2. Mint an isolated eval token
curl -sf -X POST "<RENDER_URL>/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | jq .

# 3. Verify all 8 MCP tools end-to-end using the official @modelcontextprotocol/sdk Client
BASE_URL="<RENDER_URL>" npx tsx tests/verify_remote_mcp.ts

# 4. Run full HTTP auth, Origin/CORS, session ownership, and Streamable HTTP suite
BASE_URL="<RENDER_URL>" npx tsx tests/verify_http_mcp.ts

# 5. Run live Gemini evaluation suite (25+ intents)
python3 evaluations/run_evals.py --base-url "<RENDER_URL>" --count 25
```

Confirm:
- `/api/health` returns HTTP `200`, `ai_configured: true`, `persistence.connected: true`, `restaurants: 120`, `dishes: 3000`.
- `verify_remote_mcp.ts` passes all 8 tools over HTTPS Streamable HTTP `/mcp`.
- `verify_http_mcp.ts` rejects missing/invalid Bearer tokens (`401`), disallowed origins (`403`), and cross-user session access/deletion (`403`).
- `run_evals.py` completes with zero constraint violations.
