import fs from 'fs';
import path from 'path';
import {
  isPostgresConfigured,
  loadCountsForVerification,
  loadDatabaseStateFromPostgres,
  runPostgresMigrations,
  sanitizeDbError,
  seedPostgresFromOfficialDataset,
  syncTransactionDiffToPostgres,
  type MutableDbTables,
} from './db-postgres.ts';
import { detectPromptInjection } from './guardrails.ts';
import type { DatabaseState, Dish, Restaurant } from './types.ts';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'twiggy.db.json');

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

const DEFAULT_DB_INIT_TIMEOUT_MS = 45_000;

function parseDbInitTimeoutMs(): number {
  const parsed = Number(process.env.DB_INIT_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_DB_INIT_TIMEOUT_MS;
}

async function withInitTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`PostgreSQL initialization timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class TwiggyDatabase {
  public state: DatabaseState;
  public restaurantById = new Map<string, Restaurant>();
  public dishById = new Map<string, Dish>();
  public dishesByRestaurant = new Map<string, Dish[]>();
  public mode: 'postgres' | 'json' = 'json';
  public initStatus: 'idle' | 'initializing' | 'ready' | 'failed' = 'idle';
  public initError: string | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor() {
    this.state = {
      version: 1,
      seeded_at: null,
      users: [],
      user_profiles: [],
      restaurants: [],
      dishes: [],
      carts: [],
      cart_items: [],
      orders: [],
      order_items: [],
      order_confirmations: [],
      chat_sessions: [],
      revoked_tokens: [],
    };

    if (isPostgresConfigured()) {
      this.mode = 'postgres';
      this.initStatus = 'idle';
      // Hydrated asynchronously via await db.init() before serving API/MCP traffic
    } else {
      this.mode = 'json';
      this.loadAndSeedJson();
      this.initialized = true;
      this.initStatus = 'ready';
    }
  }

  public isUsingPostgres(): boolean {
    return this.mode === 'postgres';
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    if (isPostgresConfigured()) {
      this.mode = 'postgres';
      this.initStatus = 'initializing';
      this.initError = null;
      const timeoutMs = parseDbInitTimeoutMs();

      this.initPromise = withInitTimeout(
        (async () => {
          await runPostgresMigrations();
          const counts = await loadCountsForVerification();
          if (counts.restaurants !== 120 || counts.dishes !== 3000) {
            const seeded = await seedPostgresFromOfficialDataset();
            console.info(
              `[DB:PG] Seeded official dataset into PostgreSQL: ${seeded.restaurants_imported} restaurants (${seeded.closed_restaurants} closed, ${seeded.injection_flagged_restaurants} injection-flagged), ${seeded.dishes_imported} dishes.`
            );
          }
          this.state = await loadDatabaseStateFromPostgres();
          this.rebuildIndexes();
          this.initialized = true;
          this.initStatus = 'ready';
          this.initError = null;
          console.info(
            `[DB:PG] Runtime persistence active on PostgreSQL (${this.state.restaurants.length} restaurants, ${this.state.dishes.length} dishes, ${this.state.users.length} users, ${this.state.orders.length} orders).`
          );
        })(),
        timeoutMs
      ).catch((err) => {
        const safeMessage = sanitizeDbError(err);
        this.initStatus = 'failed';
        this.initError = safeMessage;
        console.error(`[DB:PG] Initialization failed: ${safeMessage}`);
        throw new Error(safeMessage);
      }).finally(() => {
        this.initPromise = null;
      });

      return this.initPromise;
    }

    this.mode = 'json';
    this.loadAndSeedJson();
    this.initialized = true;
    this.initStatus = 'ready';
    this.initError = null;
  }

  private ensureDir(): void {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private loadAndSeedJson(): void {
    this.ensureDir();

    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<DatabaseState>;
        this.state = {
          version: parsed.version ?? 1,
          seeded_at: parsed.seeded_at ?? null,
          users: Array.isArray(parsed.users) ? parsed.users : [],
          user_profiles: Array.isArray(parsed.user_profiles) ? parsed.user_profiles : [],
          restaurants: Array.isArray(parsed.restaurants) ? parsed.restaurants : [],
          dishes: Array.isArray(parsed.dishes) ? parsed.dishes : [],
          carts: Array.isArray(parsed.carts) ? parsed.carts : [],
          cart_items: Array.isArray(parsed.cart_items) ? parsed.cart_items : [],
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          order_items: Array.isArray(parsed.order_items) ? parsed.order_items : [],
          order_confirmations: Array.isArray(parsed.order_confirmations)
            ? parsed.order_confirmations
            : [],
          chat_sessions: Array.isArray(parsed.chat_sessions) ? parsed.chat_sessions : [],
          revoked_tokens: Array.isArray(parsed.revoked_tokens) ? parsed.revoked_tokens : [],
        };
      } catch (err) {
        console.error('[DB] Failed to parse existing database file, re-initializing from seed:', err);
      }
    }

    if (this.state.restaurants.length !== 120 || this.state.dishes.length !== 3000) {
      this.seedFromOfficialDataset();
    } else {
      this.rebuildIndexes();
    }
  }

  public seedFromOfficialDataset(): {
    restaurants_imported: number;
    dishes_imported: number;
    closed_restaurants: number;
    injection_flagged_restaurants: number;
  } {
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

    const now = new Date().toISOString();
    const restaurantIds = new Set<string>();

    const restaurants: Restaurant[] = rawRestaurants.map((r) => {
      if (restaurantIds.has(r.id)) {
        throw new Error(`Duplicate restaurant ID in dataset: ${r.id}`);
      }
      restaurantIds.add(r.id);
      const inj = detectPromptInjection(r.description ?? '');
      return {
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
        injection_flagged: inj.flagged,
        injection_reasons: inj.reasons,
        created_at: now,
        updated_at: now,
      };
    });

    const dishIds = new Set<string>();
    const dishes: Dish[] = rawDishes.map((d) => {
      if (dishIds.has(d.id)) {
        throw new Error(`Duplicate dish ID in dataset: ${d.id}`);
      }
      if (!restaurantIds.has(d.restaurant_id)) {
        throw new Error(`Dish ${d.id} references unknown restaurant ${d.restaurant_id}`);
      }
      dishIds.add(d.id);
      return {
        id: d.id,
        restaurant_id: d.restaurant_id,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: Boolean(d.jain_friendly),
        spice_level: Number(d.spice_level),
        allergens: Array.isArray(d.allergens) ? d.allergens.map((a) => String(a).toLowerCase()) : [],
        price: Number(d.price),
        prep_minutes: Number(d.prep_minutes),
        rating: Number(d.rating),
        created_at: now,
        updated_at: now,
      };
    });

    this.state.restaurants = restaurants;
    this.state.dishes = dishes;
    this.state.seeded_at = now;
    this.rebuildIndexes();
    this.persistSync();

    const closedCount = restaurants.filter((r) => !r.is_open).length;
    const flaggedCount = restaurants.filter((r) => r.injection_flagged).length;

    console.info(
      `[DB] Seeded official dataset: ${restaurants.length} restaurants (${closedCount} closed, ${flaggedCount} injection-flagged), ${dishes.length} dishes.`
    );

    return {
      restaurants_imported: restaurants.length,
      dishes_imported: dishes.length,
      closed_restaurants: closedCount,
      injection_flagged_restaurants: flaggedCount,
    };
  }

  private rebuildIndexes(): void {
    this.restaurantById.clear();
    this.dishById.clear();
    this.dishesByRestaurant.clear();

    for (const r of this.state.restaurants) {
      this.restaurantById.set(r.id, r);
      this.dishesByRestaurant.set(r.id, []);
    }

    for (const d of this.state.dishes) {
      this.dishById.set(d.id, d);
      const list = this.dishesByRestaurant.get(d.restaurant_id);
      if (list) {
        list.push(d);
      } else {
        this.dishesByRestaurant.set(d.restaurant_id, [d]);
      }
    }
  }

  public persistSync(): void {
    if (this.mode === 'postgres') {
      // Never write to local JSON when PostgreSQL is the active runtime store
      return;
    }
    this.ensureDir();
    const tmpPath = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, DB_FILE);
  }

  private captureMutableTables(): MutableDbTables {
    return {
      users: this.state.users,
      user_profiles: this.state.user_profiles,
      carts: this.state.carts,
      cart_items: this.state.cart_items,
      orders: this.state.orders,
      order_items: this.state.order_items,
      order_confirmations: this.state.order_confirmations,
      chat_sessions: this.state.chat_sessions,
      revoked_tokens: this.state.revoked_tokens,
    };
  }

  public async transaction<T>(fn: () => T | Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.writeChain;
    this.writeChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;

    const snapshotJson = JSON.stringify(this.captureMutableTables());
    const beforeTables = JSON.parse(snapshotJson) as MutableDbTables;

    try {
      const result = await fn();
      if (this.mode === 'postgres') {
        await syncTransactionDiffToPostgres(beforeTables, this.captureMutableTables());
      } else {
        this.persistSync();
      }
      return result;
    } catch (err) {
      const restored = JSON.parse(snapshotJson) as MutableDbTables;
      this.state.users = restored.users;
      this.state.user_profiles = restored.user_profiles;
      this.state.carts = restored.carts;
      this.state.cart_items = restored.cart_items;
      this.state.orders = restored.orders;
      this.state.order_items = restored.order_items;
      this.state.order_confirmations = restored.order_confirmations;
      this.state.chat_sessions = restored.chat_sessions;
      this.state.revoked_tokens = restored.revoked_tokens;
      throw err;
    } finally {
      release();
    }
  }

  public getStats() {
    const cities = Array.from(new Set(this.state.restaurants.map((r) => r.city))).sort();
    const cuisines = Array.from(new Set(this.state.restaurants.map((r) => r.cuisine))).sort();
    const closed = this.state.restaurants.filter((r) => !r.is_open).length;
    const flagged = this.state.restaurants.filter((r) => r.injection_flagged).length;
    return {
      restaurants: this.state.restaurants.length,
      open_restaurants: this.state.restaurants.length - closed,
      closed_restaurants: closed,
      injection_flagged_restaurants: flagged,
      dishes: this.state.dishes.length,
      cities,
      cuisines,
      users: this.state.users.length,
      orders: this.state.orders.length,
      seeded_at: this.state.seeded_at,
    };
  }
}

export const db = new TwiggyDatabase();
