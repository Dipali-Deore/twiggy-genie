import fs from 'fs';
import path from 'path';
import { Pool, type PoolClient } from 'pg';
import { detectPromptInjection } from './guardrails.ts';
import type {
  Cart,
  CartItem,
  ChatSession,
  DatabaseState,
  Dish,
  Order,
  OrderConfirmation,
  OrderItem,
  Restaurant,
  User,
  UserProfile,
} from './types.ts';

const ROOT_DIR = process.cwd();
const MIGRATION_FILE = path.join(ROOT_DIR, 'db', 'migrations', '001_initial_schema.sql');
const RESTAURANTS_SEED_PATH = path.join(
  ROOT_DIR,
  'public',
  'assets',
  'aistudio',
  'restaurants_4b5456c2.json'
);
const DISHES_SEED_PATH = path.join(
  ROOT_DIR,
  'public',
  'assets',
  'aistudio',
  'dishes_c83e1dea.json'
);

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface MutableDbTables {
  users: User[];
  user_profiles: UserProfile[];
  carts: Cart[];
  cart_items: CartItem[];
  orders: Order[];
  order_items: OrderItem[];
  order_confirmations: OrderConfirmation[];
  chat_sessions: ChatSession[];
  revoked_tokens: string[];
}

let poolInstance: Pool | null = null;
let poolConnectionString: string | null = null;

/**
 * Safely normalizes DATABASE_URL copied from dashboards or secret stores:
 * trims whitespace, strips matching surrounding single/double quotes,
 * and removes an accidental leading `psql ` prefix without logging the value.
 */
export function normalizeDatabaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;

  if (/^psql\s+/i.test(value)) {
    value = value.replace(/^psql\s+/i, '').trim();
  }
  if (
    (value.startsWith("'") && value.endsWith("'")) ||
    (value.startsWith('"') && value.endsWith('"'))
  ) {
    value = value.slice(1, -1).trim();
  }

  return value || null;
}

export function isPostgresConfigured(): boolean {
  return Boolean(normalizeDatabaseUrl(process.env.DATABASE_URL));
}

function shouldUseSsl(connectionString: string): boolean {
  const override = process.env.PG_SSL?.trim().toLowerCase();
  if (override === 'true' || override === '1' || override === 'require') return true;
  if (override === 'false' || override === '0' || override === 'disable') return false;
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return false;
    }
    return parsed.searchParams.get('sslmode') !== 'disable';
  } catch {
    return true;
  }
}

const DEFAULT_PG_POOL_MAX = 10;
const DEFAULT_PG_CONNECTION_TIMEOUT_MS = 15_000;
const DEFAULT_PG_QUERY_TIMEOUT_MS = 20_000;
const DEFAULT_PG_HEALTH_TIMEOUT_MS = 5_000;

const REQUIRED_SCHEMA_TABLES = [
  'dataset_meta',
  'restaurants',
  'dishes',
  'users',
  'user_profiles',
  'carts',
  'cart_items',
  'order_confirmations',
  'orders',
  'order_items',
  'chat_sessions',
  'revoked_tokens',
] as const;

function parsePositiveIntEnv(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getPostgresPool(): Pool {
  const connectionString = normalizeDatabaseUrl(process.env.DATABASE_URL);
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required for PostgreSQL operations.');
  }
  if (!poolInstance || poolConnectionString !== connectionString) {
    if (poolInstance) {
      void poolInstance.end().catch(() => {});
    }
    poolConnectionString = connectionString;
    const pool = new Pool({
      connectionString,
      max: parsePositiveIntEnv(process.env.PG_POOL_MAX, DEFAULT_PG_POOL_MAX),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: parsePositiveIntEnv(
        process.env.PG_CONNECTION_TIMEOUT_MS,
        DEFAULT_PG_CONNECTION_TIMEOUT_MS
      ),
      // Client-side query timeout works reliably with Neon pooled (PgBouncer) endpoints
      // without sending unsupported startup options.
      query_timeout: parsePositiveIntEnv(
        process.env.PG_QUERY_TIMEOUT_MS,
        DEFAULT_PG_QUERY_TIMEOUT_MS
      ),
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: true } : false,
    });
    pool.on('error', (err) => {
      console.error('[DB:PG] Idle pool client error:', sanitizeDbError(err));
    });
    poolInstance = pool;
  }
  return poolInstance;
}

export async function closePostgresPool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    poolConnectionString = null;
  }
}

export async function withPgTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  return new Date().toISOString();
}

function toIsoNullable(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

export function sanitizeDbError(err: unknown): string {
  if (!(err instanceof Error)) return 'Database error';
  // Ensure credentials never leak in error messages
  return err.message.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[redacted]');
}

export async function checkPostgresHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  restaurants?: number;
  dishes?: number;
  users?: number;
  orders?: number;
  confirmations?: number;
  error?: string;
}> {
  if (!isPostgresConfigured()) {
    return { configured: false, connected: false };
  }
  const timeoutMs = parsePositiveIntEnv(
    process.env.PG_HEALTH_TIMEOUT_MS,
    DEFAULT_PG_HEALTH_TIMEOUT_MS
  );
  try {
    const pool = getPostgresPool();
    const counts = await withTimeout(
      (async () => {
        await pool.query('SELECT 1');
        return pool.query<{
          restaurants: string;
          dishes: string;
          users: string;
          orders: string;
          confirmations: string;
        }>(
          `SELECT
             (SELECT COUNT(*) FROM restaurants)::text AS restaurants,
             (SELECT COUNT(*) FROM dishes)::text AS dishes,
             (SELECT COUNT(*) FROM users)::text AS users,
             (SELECT COUNT(*) FROM orders)::text AS orders,
             (SELECT COUNT(*) FROM order_confirmations)::text AS confirmations`
        );
      })(),
      timeoutMs,
      'PostgreSQL health check'
    );
    const r = counts.rows[0];
    return {
      configured: true,
      connected: true,
      restaurants: Number(r?.restaurants ?? 0),
      dishes: Number(r?.dishes ?? 0),
      users: Number(r?.users ?? 0),
      orders: Number(r?.orders ?? 0),
      confirmations: Number(r?.confirmations ?? 0),
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      error: sanitizeDbError(err),
    };
  }
}

async function hasExistingPostgresSchema(): Promise<boolean> {
  const checks = REQUIRED_SCHEMA_TABLES.map((table) => `to_regclass('public.${table}') IS NOT NULL`);
  const res = await getPostgresPool().query<{ ready: boolean }>(
    `SELECT (${checks.join(' AND ')}) AS ready`
  );
  return Boolean(res.rows[0]?.ready);
}

export async function runPostgresMigrations(): Promise<void> {
  if (!fs.existsSync(MIGRATION_FILE)) {
    throw new Error(`Migration file not found at ${MIGRATION_FILE}`);
  }
  const forceMigrations = process.env.PG_FORCE_MIGRATIONS?.trim().toLowerCase() === 'true';
  if (!forceMigrations) {
    const schemaReady = await hasExistingPostgresSchema();
    if (schemaReady) {
      return;
    }
  }
  const sql = fs.readFileSync(MIGRATION_FILE, 'utf-8');
  await getPostgresPool().query(sql);
}

/**
 * Bulk-upserts all 120 restaurants and 3,000 dishes in batched multi-row
 * parameterized INSERTs inside a single transaction (fast over remote Neon latency).
 */
export async function seedPostgresFromOfficialDataset(): Promise<{
  restaurants_imported: number;
  dishes_imported: number;
  closed_restaurants: number;
  injection_flagged_restaurants: number;
}> {
  if (!fs.existsSync(RESTAURANTS_SEED_PATH)) {
    throw new Error(`Official restaurants dataset not found at ${RESTAURANTS_SEED_PATH}`);
  }
  if (!fs.existsSync(DISHES_SEED_PATH)) {
    throw new Error(`Official dishes dataset not found at ${DISHES_SEED_PATH}`);
  }

  const rawRestaurants = JSON.parse(
    fs.readFileSync(RESTAURANTS_SEED_PATH, 'utf-8')
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(DISHES_SEED_PATH, 'utf-8')
  ) as RawDish[];

  if (rawRestaurants.length !== 120) {
    throw new Error(
      `Dataset validation failed: expected 120 restaurants, got ${rawRestaurants.length}`
    );
  }
  if (rawDishes.length !== 3000) {
    throw new Error(`Dataset validation failed: expected 3000 dishes, got ${rawDishes.length}`);
  }

  const restaurantIds = new Set<string>();
  const restaurants = rawRestaurants.map((r) => {
    if (restaurantIds.has(r.id)) {
      throw new Error(`Duplicate restaurant ID in dataset: ${r.id}`);
    }
    restaurantIds.add(r.id);
    const inj = detectPromptInjection(r.description ?? '');
    return {
      ...r,
      description: r.description ?? '',
      injection_flagged: inj.flagged,
      injection_reasons: inj.reasons,
    };
  });

  const dishIds = new Set<string>();
  const dishes = rawDishes.map((d) => {
    if (dishIds.has(d.id)) {
      throw new Error(`Duplicate dish ID in dataset: ${d.id}`);
    }
    if (!restaurantIds.has(d.restaurant_id)) {
      throw new Error(`Dish ${d.id} references unknown restaurant ${d.restaurant_id}`);
    }
    dishIds.add(d.id);
    return {
      ...d,
      allergens: Array.isArray(d.allergens)
        ? d.allergens.map((a) => String(a).toLowerCase())
        : [],
    };
  });

  await withPgTransaction(async (client) => {
    // Batch restaurants (60 per statement)
    const restBatchSize = 60;
    for (let i = 0; i < restaurants.length; i += restBatchSize) {
      const slice = restaurants.slice(i, i + restBatchSize);
      const values: unknown[] = [];
      const placeholders = slice.map((r, idx) => {
        const base = idx * 13;
        values.push(
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          Number(r.lat),
          Number(r.lng),
          Number(r.rating),
          r.open_hours,
          Boolean(r.is_open),
          Number(r.price_band),
          r.injection_flagged,
          JSON.stringify(r.injection_reasons)
        );
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}::jsonb, NOW())`;
      });

      await client.query(
        `INSERT INTO restaurants (
           id, name, city, cuisine, description, lat, lng, rating,
           open_hours, is_open, price_band, injection_flagged, injection_reasons, updated_at
         ) VALUES ${placeholders.join(', ')}
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           city = EXCLUDED.city,
           cuisine = EXCLUDED.cuisine,
           description = EXCLUDED.description,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           rating = EXCLUDED.rating,
           open_hours = EXCLUDED.open_hours,
           is_open = EXCLUDED.is_open,
           price_band = EXCLUDED.price_band,
           injection_flagged = EXCLUDED.injection_flagged,
           injection_reasons = EXCLUDED.injection_reasons,
           updated_at = NOW()`,
        values
      );
    }

    // Batch dishes (250 per statement -> 12 round trips instead of 3,000)
    const dishBatchSize = 250;
    for (let i = 0; i < dishes.length; i += dishBatchSize) {
      const slice = dishes.slice(i, i + dishBatchSize);
      const values: unknown[] = [];
      const placeholders = slice.map((d, idx) => {
        const base = idx * 10;
        values.push(
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          Boolean(d.jain_friendly),
          Number(d.spice_level),
          JSON.stringify(d.allergens),
          Number(d.price),
          Number(d.prep_minutes),
          Number(d.rating)
        );
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::jsonb, $${base + 8}, $${base + 9}, $${base + 10}, NOW())`;
      });

      await client.query(
        `INSERT INTO dishes (
           id, restaurant_id, name, veg_type, jain_friendly, spice_level,
           allergens, price, prep_minutes, rating, updated_at
         ) VALUES ${placeholders.join(', ')}
         ON CONFLICT (id) DO UPDATE SET
           restaurant_id = EXCLUDED.restaurant_id,
           name = EXCLUDED.name,
           veg_type = EXCLUDED.veg_type,
           jain_friendly = EXCLUDED.jain_friendly,
           spice_level = EXCLUDED.spice_level,
           allergens = EXCLUDED.allergens,
           price = EXCLUDED.price,
           prep_minutes = EXCLUDED.prep_minutes,
           rating = EXCLUDED.rating,
           updated_at = NOW()`,
        values
      );
    }

    await client.query(
      `INSERT INTO dataset_meta (id, version, seeded_at, restaurants_count, dishes_count, updated_at)
       VALUES (1, 1, NOW(), $1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET
         seeded_at = NOW(),
         restaurants_count = EXCLUDED.restaurants_count,
         dishes_count = EXCLUDED.dishes_count,
         updated_at = NOW()`,
      [restaurants.length, dishes.length]
    );
  });

  return {
    restaurants_imported: restaurants.length,
    dishes_imported: dishes.length,
    closed_restaurants: restaurants.filter((r) => !r.is_open).length,
    injection_flagged_restaurants: restaurants.filter((r) => r.injection_flagged).length,
  };
}

export async function loadDatabaseStateFromPostgres(): Promise<DatabaseState> {
  const pool = getPostgresPool();
  // Execute in two batches of 6 to avoid queueing all 12 queries at once on a max=10 pool.
  const [metaRes, restRes, dishRes, userRes, profileRes, cartRes] = await Promise.all([
    pool.query(`SELECT version, seeded_at FROM dataset_meta WHERE id = 1`),
    pool.query(`SELECT * FROM restaurants ORDER BY id ASC`),
    pool.query(`SELECT * FROM dishes ORDER BY id ASC`),
    pool.query(`SELECT * FROM users ORDER BY created_at ASC`),
    pool.query(`SELECT * FROM user_profiles ORDER BY user_id ASC`),
    pool.query(`SELECT * FROM carts ORDER BY created_at ASC`),
  ]);

  const [cartItemRes, confRes, orderRes, orderItemRes, chatRes, revokedRes] = await Promise.all([
    pool.query(`SELECT * FROM cart_items ORDER BY created_at ASC`),
    pool.query(`SELECT * FROM order_confirmations ORDER BY created_at ASC`),
    pool.query(`SELECT * FROM orders ORDER BY created_at ASC`),
    pool.query(`SELECT * FROM order_items ORDER BY id ASC`),
    pool.query(`SELECT * FROM chat_sessions ORDER BY created_at ASC`),
    pool.query(`SELECT jti FROM revoked_tokens ORDER BY revoked_at ASC`),
  ]);

  const restaurants: Restaurant[] = restRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description ?? '',
    lat: Number(r.lat),
    lng: Number(r.lng),
    rating: Number(r.rating),
    open_hours: r.open_hours,
    is_open: Boolean(r.is_open),
    price_band: Number(r.price_band),
    injection_flagged: Boolean(r.injection_flagged),
    injection_reasons: Array.isArray(r.injection_reasons) ? r.injection_reasons : [],
    created_at: toIso(r.created_at),
    updated_at: toIso(r.updated_at),
  }));

  const dishes: Dish[] = dishRes.rows.map((d) => ({
    id: d.id,
    restaurant_id: d.restaurant_id,
    name: d.name,
    veg_type: d.veg_type,
    jain_friendly: Boolean(d.jain_friendly),
    spice_level: Number(d.spice_level),
    allergens: Array.isArray(d.allergens) ? d.allergens : [],
    price: Number(d.price),
    prep_minutes: Number(d.prep_minutes),
    rating: Number(d.rating),
    created_at: toIso(d.created_at),
    updated_at: toIso(d.updated_at),
  }));

  const users: User[] = userRes.rows.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    password_hash: u.password_hash,
    is_eval_user: Boolean(u.is_eval_user),
    created_at: toIso(u.created_at),
    updated_at: toIso(u.updated_at),
  }));

  const user_profiles: UserProfile[] = profileRes.rows.map((p) => ({
    user_id: p.user_id,
    diet: p.diet,
    allergens: Array.isArray(p.allergens) ? p.allergens : [],
    city: p.city,
    default_address: p.default_address,
    lat: Number(p.lat),
    lng: Number(p.lng),
    budget: p.budget === null || p.budget === undefined ? null : Number(p.budget),
    spice_preference:
      p.spice_preference === null || p.spice_preference === undefined
        ? null
        : Number(p.spice_preference),
    created_at: toIso(p.created_at),
    updated_at: toIso(p.updated_at),
  }));

  const carts: Cart[] = cartRes.rows.map((c) => ({
    id: c.id,
    user_id: c.user_id,
    restaurant_id: c.restaurant_id ?? null,
    created_at: toIso(c.created_at),
    updated_at: toIso(c.updated_at),
  }));

  const cart_items: CartItem[] = cartItemRes.rows.map((ci) => ({
    id: ci.id,
    cart_id: ci.cart_id,
    dish_id: ci.dish_id,
    quantity: Number(ci.quantity),
    unit_price: Number(ci.unit_price),
    created_at: toIso(ci.created_at),
    updated_at: toIso(ci.updated_at),
  }));

  const order_confirmations: OrderConfirmation[] = confRes.rows.map((c) => ({
    id: c.id,
    user_id: c.user_id,
    cart_id: c.cart_id,
    restaurant_id: c.restaurant_id,
    cart_hash: c.cart_hash,
    pricing: c.pricing,
    delivery_address: c.delivery_address,
    requires_high_value_confirm: Boolean(c.requires_high_value_confirm),
    high_value_reason: c.high_value_reason ?? null,
    requires_budget_confirm: Boolean(c.requires_budget_confirm),
    budget_warning: c.budget_warning ?? null,
    expires_at: toIso(c.expires_at),
    used_at: toIsoNullable(c.used_at),
    invalidated_at: toIsoNullable(c.invalidated_at),
    created_at: toIso(c.created_at),
  }));

  const orders: Order[] = orderRes.rows.map((o) => ({
    id: o.id,
    user_id: o.user_id,
    restaurant_id: o.restaurant_id,
    restaurant_name: o.restaurant_name,
    confirmation_id: o.confirmation_id,
    status: o.status,
    delivery_address: o.delivery_address,
    delivery_lat: Number(o.delivery_lat),
    delivery_lng: Number(o.delivery_lng),
    subtotal: Number(o.subtotal),
    delivery_fee: Number(o.delivery_fee),
    packaging_fee: Number(o.packaging_fee),
    taxes: Number(o.taxes),
    total: Number(o.total),
    distance_km: Number(o.distance_km),
    prep_minutes: Number(o.prep_minutes),
    travel_minutes: Number(o.travel_minutes),
    eta_minutes: Number(o.eta_minutes),
    high_value_confirmed: Boolean(o.high_value_confirmed),
    budget_confirmed: Boolean(o.budget_confirmed),
    notes: o.notes ?? '',
    timeline: Array.isArray(o.timeline) ? o.timeline : [],
    cancelled_reason: o.cancelled_reason ?? null,
    created_at: toIso(o.created_at),
    updated_at: toIso(o.updated_at),
  }));

  const order_items: OrderItem[] = orderItemRes.rows.map((oi) => ({
    id: oi.id,
    order_id: oi.order_id,
    dish_id: oi.dish_id,
    dish_name: oi.dish_name,
    veg_type: oi.veg_type,
    jain_friendly: Boolean(oi.jain_friendly),
    allergens: Array.isArray(oi.allergens) ? oi.allergens : [],
    quantity: Number(oi.quantity),
    unit_price: Number(oi.unit_price),
    line_total: Number(oi.line_total),
  }));

  const chat_sessions: ChatSession[] = chatRes.rows.map((cs) => ({
    id: cs.id,
    user_id: cs.user_id,
    last_interaction_id: cs.last_interaction_id ?? null,
    messages: Array.isArray(cs.messages) ? cs.messages : [],
    created_at: toIso(cs.created_at),
    updated_at: toIso(cs.updated_at),
  }));

  const revoked_tokens: string[] = revokedRes.rows.map((row) => String(row.jti));

  return {
    version: Number(metaRes.rows[0]?.version ?? 1),
    seeded_at: metaRes.rows[0]?.seeded_at ? toIso(metaRes.rows[0].seeded_at) : null,
    users,
    user_profiles,
    restaurants,
    dishes,
    carts,
    cart_items,
    orders,
    order_items,
    order_confirmations,
    chat_sessions,
    revoked_tokens,
  };
}

function diffByKey<T>(
  before: T[],
  after: T[],
  getKey: (item: T) => string
): { upserts: T[]; deletedKeys: string[]; changedPrevByKey: Map<string, T> } {
  const beforeMap = new Map<string, { item: T; sig: string }>();
  for (const item of before) {
    beforeMap.set(getKey(item), { item, sig: JSON.stringify(item) });
  }

  const afterKeys = new Set<string>();
  const upserts: T[] = [];
  const changedPrevByKey = new Map<string, T>();

  for (const item of after) {
    const key = getKey(item);
    afterKeys.add(key);
    const prev = beforeMap.get(key);
    if (!prev || prev.sig !== JSON.stringify(item)) {
      upserts.push(item);
      if (prev) changedPrevByKey.set(key, prev.item);
    }
  }

  const deletedKeys: string[] = [];
  for (const key of beforeMap.keys()) {
    if (!afterKeys.has(key)) deletedKeys.push(key);
  }

  return { upserts, deletedKeys, changedPrevByKey };
}

/**
 * Commits only the exact rows added/updated/deleted during a db.transaction()
 * call inside a real PostgreSQL BEGIN...COMMIT transaction.
 */
export async function syncTransactionDiffToPostgres(
  before: MutableDbTables,
  after: MutableDbTables
): Promise<void> {
  const usersDiff = diffByKey(before.users, after.users, (u) => u.id);
  const profilesDiff = diffByKey(before.user_profiles, after.user_profiles, (p) => p.user_id);
  const cartsDiff = diffByKey(before.carts, after.carts, (c) => c.id);
  const cartItemsDiff = diffByKey(before.cart_items, after.cart_items, (ci) => ci.id);
  const confsDiff = diffByKey(before.order_confirmations, after.order_confirmations, (c) => c.id);
  const ordersDiff = diffByKey(before.orders, after.orders, (o) => o.id);
  const orderItemsDiff = diffByKey(before.order_items, after.order_items, (oi) => oi.id);
  const chatsDiff = diffByKey(before.chat_sessions, after.chat_sessions, (cs) => cs.id);

  const beforeTokens = new Set(before.revoked_tokens);
  const afterTokens = new Set(after.revoked_tokens);
  const addedTokens = after.revoked_tokens.filter((t) => !beforeTokens.has(t));
  const deletedTokens = before.revoked_tokens.filter((t) => !afterTokens.has(t));

  const hasChanges =
    usersDiff.upserts.length > 0 ||
    usersDiff.deletedKeys.length > 0 ||
    profilesDiff.upserts.length > 0 ||
    profilesDiff.deletedKeys.length > 0 ||
    cartsDiff.upserts.length > 0 ||
    cartsDiff.deletedKeys.length > 0 ||
    cartItemsDiff.upserts.length > 0 ||
    cartItemsDiff.deletedKeys.length > 0 ||
    confsDiff.upserts.length > 0 ||
    confsDiff.deletedKeys.length > 0 ||
    ordersDiff.upserts.length > 0 ||
    ordersDiff.deletedKeys.length > 0 ||
    orderItemsDiff.upserts.length > 0 ||
    orderItemsDiff.deletedKeys.length > 0 ||
    chatsDiff.upserts.length > 0 ||
    chatsDiff.deletedKeys.length > 0 ||
    addedTokens.length > 0 ||
    deletedTokens.length > 0;

  if (!hasChanges) return;

  await withPgTransaction(async (client) => {
    // 1. Deletes (children before parents)
    if (orderItemsDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM order_items WHERE id = ANY($1::text[])`, [orderItemsDiff.deletedKeys]);
    }
    if (ordersDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM orders WHERE id = ANY($1::text[])`, [ordersDiff.deletedKeys]);
    }
    if (confsDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM order_confirmations WHERE id = ANY($1::text[])`, [confsDiff.deletedKeys]);
    }
    if (cartItemsDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM cart_items WHERE id = ANY($1::text[])`, [cartItemsDiff.deletedKeys]);
    }
    if (cartsDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM carts WHERE id = ANY($1::text[])`, [cartsDiff.deletedKeys]);
    }
    if (chatsDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM chat_sessions WHERE id = ANY($1::text[])`, [chatsDiff.deletedKeys]);
    }
    if (profilesDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM user_profiles WHERE user_id = ANY($1::text[])`, [profilesDiff.deletedKeys]);
    }
    if (usersDiff.deletedKeys.length > 0) {
      await client.query(`DELETE FROM users WHERE id = ANY($1::text[])`, [usersDiff.deletedKeys]);
    }
    if (deletedTokens.length > 0) {
      await client.query(`DELETE FROM revoked_tokens WHERE jti = ANY($1::text[])`, [deletedTokens]);
    }

    // 2. Upserts (parents before children)
    for (const u of usersDiff.upserts) {
      await client.query(
        `INSERT INTO users (id, email, name, password_hash, is_eval_user, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           email = EXCLUDED.email,
           name = EXCLUDED.name,
           password_hash = EXCLUDED.password_hash,
           is_eval_user = EXCLUDED.is_eval_user,
           updated_at = EXCLUDED.updated_at`,
        [u.id, u.email, u.name, u.password_hash, u.is_eval_user, u.created_at, u.updated_at]
      );
    }

    for (const p of profilesDiff.upserts) {
      await client.query(
        `INSERT INTO user_profiles (
           user_id, diet, allergens, city, default_address, lat, lng,
           budget, spice_preference, created_at, updated_at
         ) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (user_id) DO UPDATE SET
           diet = EXCLUDED.diet,
           allergens = EXCLUDED.allergens,
           city = EXCLUDED.city,
           default_address = EXCLUDED.default_address,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           budget = EXCLUDED.budget,
           spice_preference = EXCLUDED.spice_preference,
           updated_at = EXCLUDED.updated_at`,
        [
          p.user_id,
          p.diet,
          JSON.stringify(p.allergens ?? []),
          p.city,
          p.default_address,
          p.lat,
          p.lng,
          p.budget,
          p.spice_preference,
          p.created_at,
          p.updated_at,
        ]
      );
    }

    for (const c of cartsDiff.upserts) {
      await client.query(
        `INSERT INTO carts (id, user_id, restaurant_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
           restaurant_id = EXCLUDED.restaurant_id,
           updated_at = EXCLUDED.updated_at`,
        [c.id, c.user_id, c.restaurant_id, c.created_at, c.updated_at]
      );
    }

    for (const ci of cartItemsDiff.upserts) {
      await client.query(
        `INSERT INTO cart_items (id, cart_id, dish_id, quantity, unit_price, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           dish_id = EXCLUDED.dish_id,
           quantity = EXCLUDED.quantity,
           unit_price = EXCLUDED.unit_price,
           updated_at = EXCLUDED.updated_at`,
        [ci.id, ci.cart_id, ci.dish_id, ci.quantity, ci.unit_price, ci.created_at, ci.updated_at]
      );
    }

    for (const conf of confsDiff.upserts) {
      const prev = confsDiff.changedPrevByKey.get(conf.id);
      if (prev && !prev.used_at && conf.used_at) {
        // Atomic single-use claim enforcement in PostgreSQL
        const claimed = await client.query(
          `UPDATE order_confirmations
           SET used_at = $3::timestamptz,
               invalidated_at = $4::timestamptz
           WHERE id = $1
             AND user_id = $2
             AND used_at IS NULL
             AND invalidated_at IS NULL
             AND expires_at > $3::timestamptz`,
          [conf.id, conf.user_id, conf.used_at, conf.invalidated_at]
        );
        if (claimed.rowCount === 0) {
          throw new Error(
            `Atomic confirmation claim failed for ${conf.id}: already used, invalidated, or expired.`
          );
        }
      } else {
        await client.query(
          `INSERT INTO order_confirmations (
             id, user_id, cart_id, restaurant_id, cart_hash, pricing, delivery_address,
             requires_high_value_confirm, high_value_reason, requires_budget_confirm,
             budget_warning, expires_at, used_at, invalidated_at, created_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6::jsonb, $7,
             $8, $9, $10,
             $11, $12, $13, $14, $15
           )
           ON CONFLICT (id) DO UPDATE SET
             used_at = EXCLUDED.used_at,
             invalidated_at = EXCLUDED.invalidated_at,
             expires_at = EXCLUDED.expires_at`,
          [
            conf.id,
            conf.user_id,
            conf.cart_id,
            conf.restaurant_id,
            conf.cart_hash,
            JSON.stringify(conf.pricing),
            conf.delivery_address,
            conf.requires_high_value_confirm,
            conf.high_value_reason,
            conf.requires_budget_confirm,
            conf.budget_warning,
            conf.expires_at,
            conf.used_at,
            conf.invalidated_at,
            conf.created_at,
          ]
        );
      }
    }

    for (const o of ordersDiff.upserts) {
      await client.query(
        `INSERT INTO orders (
           id, user_id, restaurant_id, restaurant_name, confirmation_id, status,
           delivery_address, delivery_lat, delivery_lng, subtotal, delivery_fee,
           packaging_fee, taxes, total, distance_km, prep_minutes, travel_minutes,
           eta_minutes, high_value_confirmed, budget_confirmed, notes, timeline,
           cancelled_reason, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11,
           $12, $13, $14, $15, $16, $17,
           $18, $19, $20, $21, $22::jsonb,
           $23, $24, $25
         )
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           timeline = EXCLUDED.timeline,
           cancelled_reason = EXCLUDED.cancelled_reason,
           updated_at = EXCLUDED.updated_at`,
        [
          o.id,
          o.user_id,
          o.restaurant_id,
          o.restaurant_name,
          o.confirmation_id,
          o.status,
          o.delivery_address,
          o.delivery_lat,
          o.delivery_lng,
          o.subtotal,
          o.delivery_fee,
          o.packaging_fee,
          o.taxes,
          o.total,
          o.distance_km,
          o.prep_minutes,
          o.travel_minutes,
          o.eta_minutes,
          o.high_value_confirmed,
          o.budget_confirmed,
          o.notes,
          JSON.stringify(o.timeline ?? []),
          o.cancelled_reason,
          o.created_at,
          o.updated_at,
        ]
      );
    }

    for (const oi of orderItemsDiff.upserts) {
      await client.query(
        `INSERT INTO order_items (
           id, order_id, dish_id, dish_name, veg_type, jain_friendly,
           allergens, quantity, unit_price, line_total
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE SET
           quantity = EXCLUDED.quantity,
           unit_price = EXCLUDED.unit_price,
           line_total = EXCLUDED.line_total`,
        [
          oi.id,
          oi.order_id,
          oi.dish_id,
          oi.dish_name,
          oi.veg_type,
          oi.jain_friendly,
          JSON.stringify(oi.allergens ?? []),
          oi.quantity,
          oi.unit_price,
          oi.line_total,
        ]
      );
    }

    for (const cs of chatsDiff.upserts) {
      await client.query(
        `INSERT INTO chat_sessions (id, user_id, last_interaction_id, messages, created_at, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)
         ON CONFLICT (id) DO UPDATE SET
           last_interaction_id = EXCLUDED.last_interaction_id,
           messages = EXCLUDED.messages,
           updated_at = EXCLUDED.updated_at`,
        [
          cs.id,
          cs.user_id,
          cs.last_interaction_id,
          JSON.stringify(cs.messages ?? []),
          cs.created_at,
          cs.updated_at,
        ]
      );
    }

    for (const jti of addedTokens) {
      await client.query(
        `INSERT INTO revoked_tokens (jti) VALUES ($1) ON CONFLICT (jti) DO NOTHING`,
        [jti]
      );
    }
  });
}

/**
 * Atomically claims a single-use, unexpired, un-invalidated confirmation belonging to userId.
 */
export async function claimOrderConfirmationAtomic(
  client: PoolClient,
  confirmationId: string,
  userId: string,
  nowIso = new Date().toISOString()
): Promise<OrderConfirmation | null> {
  const res = await client.query(
    `UPDATE order_confirmations
     SET used_at = $3::timestamptz
     WHERE id = $1
       AND user_id = $2
       AND used_at IS NULL
       AND invalidated_at IS NULL
       AND expires_at > $3::timestamptz
     RETURNING *`,
    [confirmationId, userId, nowIso]
  );
  if (res.rowCount === 0) return null;
  const row = res.rows[0];
  return {
    id: row.id,
    user_id: row.user_id,
    cart_id: row.cart_id,
    restaurant_id: row.restaurant_id,
    cart_hash: row.cart_hash,
    pricing: row.pricing,
    delivery_address: row.delivery_address,
    requires_high_value_confirm: Boolean(row.requires_high_value_confirm),
    high_value_reason: row.high_value_reason ?? null,
    requires_budget_confirm: Boolean(row.requires_budget_confirm),
    budget_warning: row.budget_warning ?? null,
    expires_at: toIso(row.expires_at),
    used_at: toIsoNullable(row.used_at),
    invalidated_at: toIsoNullable(row.invalidated_at),
    created_at: toIso(row.created_at),
  };
}

export async function migrateDatabaseStateToPostgres(state: DatabaseState): Promise<{
  users: number;
  orders: number;
  confirmations: number;
  carts: number;
  chat_sessions: number;
  revoked_tokens: number;
}> {
  await withPgTransaction(async (client) => {
    for (const u of state.users as User[]) {
      await client.query(
        `INSERT INTO users (id, email, name, password_hash, is_eval_user, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [u.id, u.email, u.name, u.password_hash, u.is_eval_user, u.created_at, u.updated_at]
      );
    }

    for (const p of state.user_profiles as UserProfile[]) {
      await client.query(
        `INSERT INTO user_profiles (
           user_id, diet, allergens, city, default_address, lat, lng,
           budget, spice_preference, created_at, updated_at
         ) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (user_id) DO NOTHING`,
        [
          p.user_id,
          p.diet,
          JSON.stringify(p.allergens ?? []),
          p.city,
          p.default_address,
          p.lat,
          p.lng,
          p.budget,
          p.spice_preference,
          p.created_at,
          p.updated_at,
        ]
      );
    }

    for (const c of state.carts as Cart[]) {
      await client.query(
        `INSERT INTO carts (id, user_id, restaurant_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [c.id, c.user_id, c.restaurant_id, c.created_at, c.updated_at]
      );
    }

    for (const ci of state.cart_items as CartItem[]) {
      await client.query(
        `INSERT INTO cart_items (id, cart_id, dish_id, quantity, unit_price, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [ci.id, ci.cart_id, ci.dish_id, ci.quantity, ci.unit_price, ci.created_at, ci.updated_at]
      );
    }

    for (const conf of state.order_confirmations as OrderConfirmation[]) {
      await client.query(
        `INSERT INTO order_confirmations (
           id, user_id, cart_id, restaurant_id, cart_hash, pricing, delivery_address,
           requires_high_value_confirm, high_value_reason, requires_budget_confirm,
           budget_warning, expires_at, used_at, invalidated_at, created_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6::jsonb, $7,
           $8, $9, $10,
           $11, $12, $13, $14, $15
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          conf.id,
          conf.user_id,
          conf.cart_id,
          conf.restaurant_id,
          conf.cart_hash,
          JSON.stringify(conf.pricing),
          conf.delivery_address,
          conf.requires_high_value_confirm,
          conf.high_value_reason,
          conf.requires_budget_confirm,
          conf.budget_warning,
          conf.expires_at,
          conf.used_at,
          conf.invalidated_at,
          conf.created_at,
        ]
      );
    }

    for (const o of state.orders as Order[]) {
      await client.query(
        `INSERT INTO orders (
           id, user_id, restaurant_id, restaurant_name, confirmation_id, status,
           delivery_address, delivery_lat, delivery_lng, subtotal, delivery_fee,
           packaging_fee, taxes, total, distance_km, prep_minutes, travel_minutes,
           eta_minutes, high_value_confirmed, budget_confirmed, notes, timeline,
           cancelled_reason, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11,
           $12, $13, $14, $15, $16, $17,
           $18, $19, $20, $21, $22::jsonb,
           $23, $24, $25
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          o.id,
          o.user_id,
          o.restaurant_id,
          o.restaurant_name,
          o.confirmation_id,
          o.status,
          o.delivery_address,
          o.delivery_lat,
          o.delivery_lng,
          o.subtotal,
          o.delivery_fee,
          o.packaging_fee,
          o.taxes,
          o.total,
          o.distance_km,
          o.prep_minutes,
          o.travel_minutes,
          o.eta_minutes,
          o.high_value_confirmed,
          o.budget_confirmed,
          o.notes,
          JSON.stringify(o.timeline ?? []),
          o.cancelled_reason,
          o.created_at,
          o.updated_at,
        ]
      );
    }

    for (const oi of state.order_items as OrderItem[]) {
      await client.query(
        `INSERT INTO order_items (
           id, order_id, dish_id, dish_name, veg_type, jain_friendly,
           allergens, quantity, unit_price, line_total
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          oi.id,
          oi.order_id,
          oi.dish_id,
          oi.dish_name,
          oi.veg_type,
          oi.jain_friendly,
          JSON.stringify(oi.allergens ?? []),
          oi.quantity,
          oi.unit_price,
          oi.line_total,
        ]
      );
    }

    for (const cs of state.chat_sessions as ChatSession[]) {
      await client.query(
        `INSERT INTO chat_sessions (id, user_id, last_interaction_id, messages, created_at, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [cs.id, cs.user_id, cs.last_interaction_id, JSON.stringify(cs.messages ?? []), cs.created_at, cs.updated_at]
      );
    }

    for (const jti of state.revoked_tokens) {
      await client.query(
        `INSERT INTO revoked_tokens (jti) VALUES ($1) ON CONFLICT (jti) DO NOTHING`,
        [jti]
      );
    }
  });

  return {
    users: state.users.length,
    orders: state.orders.length,
    confirmations: state.order_confirmations.length,
    carts: state.carts.length,
    chat_sessions: state.chat_sessions.length,
    revoked_tokens: state.revoked_tokens.length,
  };
}

export async function loadCountsForVerification(): Promise<{
  restaurants: number;
  dishes: number;
  users: number;
  orders: number;
  confirmations: number;
}> {
  const res = await getPostgresPool().query<{
    restaurants: string;
    dishes: string;
    users: string;
    orders: string;
    confirmations: string;
  }>(
    `SELECT
       (SELECT COUNT(*) FROM restaurants)::text AS restaurants,
       (SELECT COUNT(*) FROM dishes)::text AS dishes,
       (SELECT COUNT(*) FROM users)::text AS users,
       (SELECT COUNT(*) FROM orders)::text AS orders,
       (SELECT COUNT(*) FROM order_confirmations)::text AS confirmations`
  );
  const r = res.rows[0];
  return {
    restaurants: Number(r.restaurants),
    dishes: Number(r.dishes),
    users: Number(r.users),
    orders: Number(r.orders),
    confirmations: Number(r.confirmations),
  };
}

export type { Dish, Restaurant };
