import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import {
  type AuthedRequest,
  extractBearerToken,
  hashPassword,
  requireAdmin,
  requireAuth,
  resolveAuthContext,
  signToken,
  toPublicUser,
  verifyPassword,
} from './server/auth.ts';
import { getAdminAnalytics, parseWindowDays } from './server/analytics.ts';
import { runAiEvaluationSuite, type AiEvaluationReport } from './server/evaluation.ts';
import { db } from './server/db.ts';
import {
  assessKitchenCrossContact,
  calculateDistanceKm,
  calculateEtaMinutes,
  evaluateDishAllergenSafety,
  findAllergenConflicts,
  getCityDefaults,
  isDishCompatibleWithDiet,
  normalizeAllergen,
  normalizeDiet,
  validateAddressChange,
} from './server/guardrails.ts';
import {
  ToolError,
  buildCartView,
  clearUserCart,
  formatOrderWithItems,
  formatRestaurantSummary,
  toolAddToCart,
  toolCancelOrder,
  toolGetMenu,
  toolPlaceOrder,
  toolPreviewOrder,
  toolTrackOrder,
  updateCartItemQuantity,
} from './server/mcp-tools.ts';
import { buildRecommendations } from './server/recommendations.ts';
import {
  handleMcpDelete,
  handleMcpGet,
  handleMcpPost,
  isAllowedMcpOrigin,
} from './server/mcp-server.ts';
import {
  checkPostgresHealth,
  closePostgresPool,
  isPostgresConfigured,
  sanitizeDbError,
} from './server/db-postgres.ts';
import { getOrCreateChatSession, runGenieAgent } from './server/agent.ts';
import {
  ALL_ORDER_DISPLAY_STATUSES,
  OrderTransitionError,
  applyOrderTransition,
  deriveDisplayStatus,
  getNextOrderStage,
  isTerminalDisplayStatus,
} from './server/order-lifecycle.ts';
import {
  ALL_ALLERGENS,
  ALL_CITIES,
  type OrderDisplayStatus,
  type User,
  type UserProfile,
} from './server/types.ts';

const parsedPort = Number(process.env.PORT);
const PORT =
  Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic security headers
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Explicit CORS allowlist for API and MCP (no wildcard with credentials)
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const isMcpPath = req.path === '/mcp';
  const allowed = isAllowedMcpOrigin(origin);

  if (isMcpPath && origin && !allowed) {
    res.status(403).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32003,
        message: 'Forbidden: Origin not allowed for Twiggy Genie MCP server.',
      },
    });
    return;
  }

  if (origin && allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

// Return JSON-RPC -32700 on malformed JSON sent to /mcp instead of HTML error pages
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400 &&
    'body' in err
  ) {
    if (req.path === '/mcp') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: Invalid JSON' },
      });
      return;
    }
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  next(err);
});

// SSE subscribers for real-time order updates
const orderSubscribers = new Map<string, Set<Response>>();

function notifyOrderSubscribers(orderId: string): void {
  const subs = orderSubscribers.get(orderId);
  if (!subs || subs.size === 0) return;
  const order = db.state.orders.find((o) => o.id === orderId);
  if (!order) return;
  const payload = JSON.stringify(formatOrderWithItems(order));
  for (const res of subs) {
    try {
      res.write(`event: status\ndata: ${payload}\n\n`);
    } catch {
      subs.delete(res);
    }
  }
}

// Automatic persistent order lifecycle simulator (clearly labelled simulated updates; no live courier GPS)
const SIMULATOR_THRESHOLDS_SEC: Partial<Record<OrderDisplayStatus, number>> = {
  PLACED: 18,
  ACCEPTED: 40,
  PREPARING: 65,
  READY_FOR_PICKUP: 85,
  OUT_FOR_DELIVERY: 115,
};

async function runOrderStatusSimulator(): Promise<void> {
  const nowMs = Date.now();
  const candidates = db.state.orders.filter(
    (o) => !isTerminalDisplayStatus(deriveDisplayStatus(o))
  );
  if (candidates.length === 0) return;

  const updatedIds: string[] = [];
  await db.transaction(() => {
    for (const order of db.state.orders) {
      const current = deriveDisplayStatus(order);
      const thresholdSec = SIMULATOR_THRESHOLDS_SEC[current];
      if (!thresholdSec) continue;
      const ageSec = (nowMs - new Date(order.created_at).getTime()) / 1000;
      if (ageSec >= thresholdSec) {
        const nextStage = getNextOrderStage(order);
        if (nextStage) {
          applyOrderTransition(order, nextStage);
          updatedIds.push(order.id);
        }
      }
    }
  });

  for (const id of updatedIds) {
    notifyOrderSubscribers(id);
  }
}

// Order status simulator is started inside startServer() after await db.init()

// Schemas
const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
  city: z.string().trim().optional(),
  diet: z.string().trim().optional(),
  allergens: z.array(z.string()).optional(),
  default_address: z.string().trim().optional(),
  budget: z.number().positive().max(100000).nullable().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const evalTokenSchema = z.object({
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().positive().max(100000).nullable().optional(),
  default_address: z.string().optional(),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  default_address: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  budget: z.number().positive().max(100000).nullable().optional(),
  spice_preference: z.number().int().min(0).max(5).nullable().optional(),
});

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof ToolError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      details: err.details,
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: err.issues[0]?.message ?? 'Invalid request payload.',
      code: 'VALIDATION_ERROR',
      issues: err.issues,
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Internal server error.';
  res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
}

// ---------- Health & Public Metadata ----------
app.get('/api/health', async (_req: Request, res: Response) => {
  const pgConfigured = isPostgresConfigured();
  if (pgConfigured && (db.initStatus === 'idle' || db.initStatus === 'initializing')) {
    res.status(503).json({
      status: 'initializing',
      service: 'twiggy-genie',
      timestamp: new Date().toISOString(),
      ai_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      mcp_endpoint: '/mcp',
      persistence: {
        mode: db.mode,
        runtime_active_store: db.mode,
        configured: true,
        connected: false,
        init_status: db.initStatus,
      },
      stats: db.getStats(),
    });
    return;
  }

  if (pgConfigured && db.initStatus === 'failed') {
    res.status(503).json({
      status: 'degraded',
      service: 'twiggy-genie',
      timestamp: new Date().toISOString(),
      ai_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      mcp_endpoint: '/mcp',
      persistence: {
        mode: db.mode,
        runtime_active_store: db.mode,
        configured: true,
        connected: false,
        init_status: db.initStatus,
        error: db.initError ?? 'Database initialization failed.',
      },
      stats: db.getStats(),
    });
    return;
  }

  const pgHealth = pgConfigured ? await checkPostgresHealth() : null;
  const healthy = !pgConfigured || Boolean(pgHealth?.connected);
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    service: 'twiggy-genie',
    timestamp: new Date().toISOString(),
    ai_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    mcp_endpoint: '/mcp',
    persistence: pgConfigured
      ? {
          mode: db.mode,
          runtime_active_store: db.mode,
          configured: true,
          connected: Boolean(pgHealth?.connected),
          init_status: db.initStatus,
          pg_restaurants: pgHealth?.restaurants,
          pg_dishes: pgHealth?.dishes,
          pg_users: pgHealth?.users,
          pg_orders: pgHealth?.orders,
          pg_confirmations: pgHealth?.confirmations,
          error: pgHealth?.error,
        }
      : {
          mode: db.mode,
          runtime_active_store: db.mode,
          configured: false,
          connected: true,
          init_status: db.initStatus,
        },
    stats: db.getStats(),
  });
});

// Prevent API and MCP requests from reading an unhydrated store while PostgreSQL initializes
app.use((req: Request, res: Response, next: NextFunction) => {
  if (!db.isUsingPostgres() || db.initStatus === 'ready') {
    next();
    return;
  }
  if (req.path === '/api/health' || (!req.path.startsWith('/api/') && req.path !== '/mcp')) {
    next();
    return;
  }
  const message =
    db.initStatus === 'failed'
      ? 'Database initialization failed.'
      : 'Database is still initializing. Please retry shortly.';
  if (req.path === '/mcp') {
    res.status(503).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message },
    });
    return;
  }
  res.status(503).json({
    error: message,
    code: db.initStatus === 'failed' ? 'DB_INIT_FAILED' : 'DB_INITIALIZING',
  });
});

app.get('/api/meta', (_req: Request, res: Response) => {
  let sampleIntents: unknown[] = [];
  const intentsPath = path.join(process.cwd(), 'public', 'assets', 'aistudio', 'intents_9135aee9.json');
  if (fs.existsSync(intentsPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(intentsPath, 'utf-8')) as unknown[];
      sampleIntents = parsed.slice(0, 6);
    } catch {
      sampleIntents = [];
    }
  }
  res.json({
    stats: db.getStats(),
    cities: ALL_CITIES,
    allergens: ALL_ALLERGENS,
    diets: ['veg', 'jain', 'eggetarian', 'nonveg'],
    sample_intents: sampleIntents,
  });
});

// ---------- Public Restaurant Discovery (user-aware when Bearer provided) ----------
app.get('/api/restaurants', (req: Request, res: Response) => {
  try {
    const token = extractBearerToken(req);
    const authCtx = token ? resolveAuthContext(token) : null;

    const city = typeof req.query.city === 'string' && req.query.city.trim() ? req.query.city.trim() : undefined;
    const cuisine = typeof req.query.cuisine === 'string' && req.query.cuisine.trim() ? req.query.cuisine.trim() : undefined;
    const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim().toLowerCase() : undefined;
    const minRating = req.query.min_rating ? Number(req.query.min_rating) : undefined;
    const maxPriceBand = req.query.max_price_band ? Number(req.query.max_price_band) : undefined;
    const maxPrice =
      req.query.max_price && Number.isFinite(Number(req.query.max_price)) && Number(req.query.max_price) > 0
        ? Number(req.query.max_price)
        : undefined;
    const maxEta = req.query.max_eta ? Number(req.query.max_eta) : undefined;
    const openOnly = req.query.open_only === 'true';
    const diet =
      typeof req.query.diet === 'string' && req.query.diet.trim()
        ? normalizeDiet(req.query.diet)
        : authCtx?.profile.diet;
    const queryAllergens =
      typeof req.query.allergens === 'string' && req.query.allergens.trim()
        ? req.query.allergens.split(',').map(normalizeAllergen).filter(Boolean)
        : [];
    // Always merge saved profile exclusions with any explicit query exclusions so saved exclusions are never bypassed.
    const excludeAllergens = Array.from(
      new Set([...(authCtx?.profile.allergens ?? []).map(normalizeAllergen).filter(Boolean), ...queryAllergens])
    );

    const coordCity = city ?? authCtx?.profile.city ?? 'Bengaluru';
    const coords =
      authCtx && coordCity.toLowerCase() === authCtx.profile.city.toLowerCase()
        ? { lat: authCtx.profile.lat, lng: authCtx.profile.lng }
        : getCityDefaults(coordCity);

    const syntheticProfile: UserProfile = authCtx?.profile ?? {
      user_id: 'guest',
      diet: 'nonveg',
      allergens: [],
      city: coordCity,
      default_address: getCityDefaults(coordCity).address,
      lat: coords.lat,
      lng: coords.lng,
      budget: null,
      spice_preference: null,
      created_at: '',
      updated_at: '',
    };

    const items = [];
    for (const r of db.state.restaurants) {
      if (city && city !== 'All' && r.city.toLowerCase() !== city.toLowerCase()) continue;
      if (cuisine && cuisine !== 'All' && r.cuisine.toLowerCase() !== cuisine.toLowerCase()) continue;
      if (openOnly && !r.is_open) continue;
      if (minRating !== undefined && !Number.isNaN(minRating) && r.rating < minRating) continue;
      if (maxPriceBand !== undefined && !Number.isNaN(maxPriceBand) && r.price_band > maxPriceBand) continue;

      const dishes = db.dishesByRestaurant.get(r.id) ?? [];
      const safeDishes = dishes.filter((d) => {
        if (diet && !isDishCompatibleWithDiet(d, diet)) return false;
        if (maxPrice !== undefined && d.price > maxPrice) return false;
        const check = findAllergenConflicts(d, excludeAllergens);
        return check.conflicts.length === 0 && !check.missing_dish_data && check.unknown_allergens.length === 0;
      });
      if ((maxPrice !== undefined || excludeAllergens.length > 0 || (diet && diet !== 'nonveg')) && safeDishes.length === 0) {
        continue;
      }
      const unverifiedDishCount = safeDishes.filter(
        (d) => Array.isArray(d.allergens) && d.allergens.length === 0
      ).length;
      const crossContact = assessKitchenCrossContact(dishes, excludeAllergens);

      if (q) {
        const hit =
          r.name.toLowerCase().includes(q) ||
          r.cuisine.toLowerCase().includes(q) ||
          r.city.toLowerCase().includes(q) ||
          r.id.toLowerCase() === q ||
          safeDishes.some((d) => d.name.toLowerCase().includes(q));
        if (!hit) continue;
      }

      const refProfile = { ...syntheticProfile, lat: coords.lat, lng: coords.lng };
      const summary = formatRestaurantSummary(r, refProfile);

      if (maxEta !== undefined && !Number.isNaN(maxEta) && summary.min_eta_minutes > maxEta) continue;

      items.push({
        ...summary,
        safe_dish_count: safeDishes.length,
        unverified_dish_count: unverifiedDishCount,
        cross_contact_risk: crossContact.possible_cross_contact,
        cross_contact_status: crossContact.cross_contact_status,
        cross_contact_warning: crossContact.warning,
      });
    }

    items.sort((a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating);

    res.json({
      total: items.length,
      allergens_excluded: excludeAllergens,
      restaurants: items,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/recommendations', (req: Request, res: Response) => {
  try {
    const token = extractBearerToken(req);
    const authCtx = token ? resolveAuthContext(token) : null;
    const cityParam = typeof req.query.city === 'string' && req.query.city.trim() ? req.query.city.trim() : undefined;
    const coordCity = cityParam ?? authCtx?.profile.city ?? 'Bengaluru';
    const defaults = getCityDefaults(coordCity);

    const profile: UserProfile = authCtx?.profile ?? {
      user_id: 'guest',
      diet: 'nonveg',
      allergens: [],
      city: coordCity,
      default_address: defaults.address,
      lat: defaults.lat,
      lng: defaults.lng,
      budget: null,
      spice_preference: null,
      created_at: '',
      updated_at: '',
    };

    const parseOptNum = (v: unknown): number | undefined => {
      if (typeof v !== 'string' || !v.trim()) return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const excludeAllergens =
      typeof req.query.allergens === 'string' && req.query.allergens.trim()
        ? req.query.allergens.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;

    const result = buildRecommendations({
      profile,
      restaurants: db.state.restaurants,
      dishesByRestaurant: db.dishesByRestaurant,
      args: {
        user_request:
          typeof req.query.q === 'string' && req.query.q.trim()
            ? req.query.q.trim()
            : typeof req.query.request === 'string' && req.query.request.trim()
              ? req.query.request.trim()
              : undefined,
        city: cityParam,
        cuisine:
          typeof req.query.cuisine === 'string' && req.query.cuisine.trim() && req.query.cuisine !== 'All'
            ? req.query.cuisine.trim()
            : undefined,
        query:
          typeof req.query.query === 'string' && req.query.query.trim()
            ? req.query.query.trim()
            : undefined,
        diet:
          typeof req.query.diet === 'string' && req.query.diet.trim()
            ? req.query.diet.trim()
            : undefined,
        exclude_allergens: excludeAllergens,
        max_price: parseOptNum(req.query.max_price),
        total_budget: parseOptNum(req.query.total_budget ?? req.query.budget),
        max_price_band: parseOptNum(req.query.max_price_band),
        min_rating: parseOptNum(req.query.min_rating),
        max_eta_minutes: parseOptNum(req.query.max_eta),
        spice_level: parseOptNum(req.query.spice_level),
        min_spice: parseOptNum(req.query.min_spice),
        max_spice: parseOptNum(req.query.max_spice),
        open_only: req.query.open_only === 'false' ? false : req.query.open_only === 'true' ? true : undefined,
        limit: parseOptNum(req.query.limit) ?? 10,
      },
    });

    res.json(result);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/restaurants/:id', (req: Request, res: Response) => {
  try {
    const id = req.params.id.trim().toUpperCase();
    const restaurant = db.restaurantById.get(id);
    if (!restaurant) {
      res.status(404).json({ error: `Restaurant ${id} not found.` });
      return;
    }

    const token = extractBearerToken(req);
    const authCtx = token ? resolveAuthContext(token) : null;
    const defaults = getCityDefaults(restaurant.city);
    const refProfile: UserProfile = authCtx?.profile ?? {
      user_id: 'guest',
      diet: 'nonveg',
      allergens: [],
      city: restaurant.city,
      default_address: defaults.address,
      lat: defaults.lat,
      lng: defaults.lng,
      budget: null,
      spice_preference: null,
      created_at: '',
      updated_at: '',
    };

    res.json(formatRestaurantSummary(restaurant, refProfile));
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/restaurants/:id/menu', async (req: Request, res: Response) => {
  try {
    const token = extractBearerToken(req);
    const authCtx = token ? resolveAuthContext(token) : null;

    if (authCtx) {
      const result = await toolGetMenu(authCtx.user.id, {
        restaurant_id: req.params.id,
        query: typeof req.query.q === 'string' ? req.query.q : undefined,
        diet: typeof req.query.diet === 'string' ? req.query.diet : undefined,
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
        max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
        max_prep_minutes: req.query.max_prep ? Number(req.query.max_prep) : undefined,
        include_incompatible: req.query.include_incompatible !== 'false',
      });
      res.json(result);
      return;
    }

    // Guest read-only browsing (ordering still requires auth)
    const id = req.params.id.trim().toUpperCase();
    const restaurant = db.restaurantById.get(id);
    if (!restaurant) {
      res.status(404).json({ error: `Restaurant ${id} not found.` });
      return;
    }
    const defaults = getCityDefaults(restaurant.city);
    const guestProfile: UserProfile = {
      user_id: 'guest',
      diet: 'nonveg',
      allergens: [],
      city: restaurant.city,
      default_address: defaults.address,
      lat: defaults.lat,
      lng: defaults.lng,
      budget: null,
      spice_preference: null,
      created_at: '',
      updated_at: '',
    };
    const dist = calculateDistanceKm(defaults.lat, defaults.lng, restaurant.lat, restaurant.lng);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : undefined;
    const maxPrice = req.query.max_price ? Number(req.query.max_price) : undefined;
    const minSpice = req.query.min_spice ? Number(req.query.min_spice) : undefined;
    const filterDiet = typeof req.query.diet === 'string' && req.query.diet ? normalizeDiet(req.query.diet) : null;

    const allDishes = db.dishesByRestaurant.get(id) ?? [];
    let unverifiedNoneListedCount = 0;
    const dishes = allDishes
      .filter((d) => {
        if (q && !d.name.toLowerCase().includes(q)) return false;
        if (maxPrice !== undefined && !Number.isNaN(maxPrice) && d.price > maxPrice) return false;
        if (minSpice !== undefined && !Number.isNaN(minSpice) && d.spice_level < minSpice) return false;
        if (filterDiet && !isDishCompatibleWithDiet(d, filterDiet)) return false;
        return true;
      })
      .map((d) => {
        const eta = calculateEtaMinutes(d.prep_minutes, dist);
        const allergenEval = evaluateDishAllergenSafety(d, []);
        if (allergenEval.status === 'unverified_none_listed') {
          unverifiedNoneListedCount++;
        }
        return {
          ...d,
          allergens: Array.isArray(d.allergens) ? d.allergens : [],
          allergen_status: allergenEval.status,
          allergen_verification_note: allergenEval.note,
          possible_cross_contact: false,
          cross_contact_warning: null,
          travel_minutes: eta.travel_minutes,
          eta_minutes: eta.eta_minutes,
          safe_to_order: restaurant.is_open && !allergenEval.missing_dish_data,
          rejection_reasons: !restaurant.is_open
            ? ['Restaurant is currently closed.']
            : allergenEval.missing_dish_data
              ? ['Allergen metadata is missing or incomplete; confirm directly with the restaurant.']
              : [],
        };
      });

    res.json({
      restaurant: formatRestaurantSummary(restaurant, guestProfile),
      diet_enforced: filterDiet ?? 'nonveg',
      allergens_excluded: [],
      total_menu_items: allDishes.length,
      returned_items: dishes.length,
      filtered_out_diet: 0,
      filtered_out_allergen: 0,
      unverified_none_listed_count: unverifiedNoneListedCount,
      cross_contact_risk: false,
      cross_contact_status: 'none_excluded',
      cross_contact_warning: null,
      allergen_verification_warning:
        unverifiedNoneListedCount > 0
          ? 'Menu allergen declarations are not independently verified. Sign in to apply dietary/allergen filters and confirm directly with the restaurant.'
          : null,
      dishes,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/dishes/:id', (req: Request, res: Response) => {
  const id = req.params.id.trim().toUpperCase();
  const dish = db.dishById.get(id);
  if (!dish) {
    res.status(404).json({ error: `Dish ${id} not found.` });
    return;
  }
  const token = extractBearerToken(req);
  const authCtx = token ? resolveAuthContext(token) : null;
  const excludeAllergens = (authCtx?.profile.allergens ?? []).map(normalizeAllergen).filter(Boolean);
  const restaurant = db.restaurantById.get(dish.restaurant_id);
  const restDishes = restaurant ? (db.dishesByRestaurant.get(restaurant.id) ?? []) : [];
  const allergenEval = evaluateDishAllergenSafety(dish, excludeAllergens);
  const crossContact = assessKitchenCrossContact(restDishes, excludeAllergens);

  res.json({
    dish: {
      ...dish,
      allergens: Array.isArray(dish.allergens) ? dish.allergens : [],
      allergen_status: allergenEval.status,
      allergen_verification_note: allergenEval.note,
      allergen_conflicts: allergenEval.conflicts,
      possible_cross_contact: crossContact.possible_cross_contact,
      cross_contact_status: crossContact.cross_contact_status,
      cross_contact_warning: crossContact.warning,
    },
    allergens_excluded: excludeAllergens,
    restaurant,
  });
});

// ---------- Authentication ----------
app.post('/api/auth/signup', async (req: Request, res: Response) => {
  try {
    const parsed = signupSchema.parse(req.body);
    const email = parsed.email.toLowerCase();

    const exists = db.state.users.some((u) => u.email.toLowerCase() === email);
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const city = parsed.city && parsed.city.trim() ? parsed.city.trim() : 'Bengaluru';
    const defaults = getCityDefaults(city);
    const now = new Date().toISOString();
    const userId = `USR-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

    const user: User = {
      id: userId,
      email,
      name: parsed.name,
      password_hash: hashPassword(parsed.password),
      is_eval_user: false,
      created_at: now,
      updated_at: now,
    };

    const profile: UserProfile = {
      user_id: userId,
      diet: normalizeDiet(parsed.diet),
      allergens: Array.from(new Set((parsed.allergens ?? []).map(normalizeAllergen).filter(Boolean))),
      city,
      default_address: parsed.default_address ? validateAddressChange(parsed.default_address) : defaults.address,
      lat: defaults.lat,
      lng: defaults.lng,
      budget: parsed.budget ?? null,
      spice_preference: 3,
      created_at: now,
      updated_at: now,
    };

    await db.transaction(() => {
      db.state.users.push(user);
      db.state.user_profiles.push(profile);
    });

    const { token, expiresAt } = signToken(user);
    res.status(201).json({
      token,
      expires_at: expiresAt,
      user: toPublicUser(user, profile),
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const email = parsed.email.toLowerCase();
    const user = db.state.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(parsed.password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const profile = db.state.user_profiles.find((p) => p.user_id === user.id);
    if (!profile) {
      res.status(500).json({ error: 'User profile missing.' });
      return;
    }
    const { token, expiresAt } = signToken(user);
    res.json({
      token,
      expires_at: expiresAt,
      user: toPublicUser(user, profile),
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    if (req.authJti) {
      await db.transaction(() => {
        if (!db.state.revoked_tokens.includes(req.authJti!)) {
          db.state.revoked_tokens.push(req.authJti!);
          if (db.state.revoked_tokens.length > 5000) {
            db.state.revoked_tokens = db.state.revoked_tokens.slice(-5000);
          }
        }
      });
    }
    res.json({ ok: true, message: 'Signed out and token revoked.' });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: toPublicUser(req.authUser!, req.authProfile!) });
});

// ---------- Mandatory Evaluation Token Contract ----------
app.post('/api/eval/token', async (req: Request, res: Response) => {
  try {
    const parsed = evalTokenSchema.parse(req.body ?? {});
    const city = parsed.city?.trim() || 'Bengaluru';
    const defaults = getCityDefaults(city);
    const now = new Date().toISOString();
    const userId = `EVAL-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const email = `${userId.toLowerCase()}@eval.twiggygenie.local`;

    const user: User = {
      id: userId,
      email,
      name: `Evaluator (${city})`,
      password_hash: hashPassword(crypto.randomBytes(24).toString('hex')),
      is_eval_user: true,
      created_at: now,
      updated_at: now,
    };

    const profile: UserProfile = {
      user_id: userId,
      diet: normalizeDiet(parsed.diet),
      allergens: Array.from(new Set((parsed.allergens ?? []).map(normalizeAllergen).filter(Boolean))),
      city,
      default_address: parsed.default_address?.trim()
        ? validateAddressChange(parsed.default_address)
        : defaults.address,
      lat: defaults.lat,
      lng: defaults.lng,
      budget: parsed.budget ?? null,
      spice_preference: null,
      created_at: now,
      updated_at: now,
    };

    await db.transaction(() => {
      db.state.users.push(user);
      db.state.user_profiles.push(profile);
    });

    const { token, expiresAt } = signToken(user);
    res.status(201).json({
      token,
      expires_at: expiresAt,
      user_id: userId,
      profile,
      user: toPublicUser(user, profile),
      mcp_endpoint: '/mcp',
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// ---------- Profile Management ----------
app.get('/api/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({
    name: req.authUser!.name,
    email: req.authUser!.email,
    profile: req.authProfile!,
  });
});

app.put('/api/profile', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const parsed = profileUpdateSchema.parse(req.body);
    const user = req.authUser!;
    const profile = req.authProfile!;

    let invalidatedConfirmations = 0;

    await db.transaction(() => {
      const targetUser = db.state.users.find((u) => u.id === user.id)!;
      const targetProfile = db.state.user_profiles.find((p) => p.user_id === user.id)!;
      const now = new Date().toISOString();

      const prevDiet = targetProfile.diet;
      const prevAllergensKey = [...targetProfile.allergens].map(normalizeAllergen).sort().join(',');
      const prevAddress = targetProfile.default_address;

      if (parsed.name) {
        targetUser.name = parsed.name;
        targetUser.updated_at = now;
      }
      if (parsed.diet !== undefined) {
        targetProfile.diet = normalizeDiet(parsed.diet);
      }
      if (parsed.allergens !== undefined) {
        targetProfile.allergens = Array.from(
          new Set(parsed.allergens.map(normalizeAllergen).filter(Boolean))
        );
      }
      if (parsed.city !== undefined && parsed.city.trim()) {
        const nextCity = parsed.city.trim();
        targetProfile.city = nextCity;
        if (parsed.lat === undefined || parsed.lng === undefined) {
          const defaults = getCityDefaults(nextCity);
          targetProfile.lat = defaults.lat;
          targetProfile.lng = defaults.lng;
          if (!parsed.default_address) {
            targetProfile.default_address = defaults.address;
          }
        }
      }
      if (parsed.default_address !== undefined) {
        targetProfile.default_address = validateAddressChange(parsed.default_address);
      }
      if (parsed.lat !== undefined) targetProfile.lat = parsed.lat;
      if (parsed.lng !== undefined) targetProfile.lng = parsed.lng;
      if (parsed.budget !== undefined) targetProfile.budget = parsed.budget;
      if (parsed.spice_preference !== undefined) {
        targetProfile.spice_preference = parsed.spice_preference;
      }
      targetProfile.updated_at = now;

      const nextAllergensKey = [...targetProfile.allergens].map(normalizeAllergen).sort().join(',');
      const safetyChanged =
        targetProfile.diet !== prevDiet ||
        nextAllergensKey !== prevAllergensKey ||
        targetProfile.default_address !== prevAddress;

      if (safetyChanged) {
        for (const conf of db.state.order_confirmations) {
          if (conf.user_id === user.id && !conf.used_at && !conf.invalidated_at) {
            conf.invalidated_at = now;
            invalidatedConfirmations++;
          }
        }
      }
    });

    const refreshedUser = db.state.users.find((u) => u.id === user.id)!;
    const refreshedProfile = db.state.user_profiles.find((p) => p.user_id === profile.user_id)!;
    const revalidatedCart = buildCartView(user.id);
    res.json({
      user: toPublicUser(refreshedUser, refreshedProfile),
      cart: revalidatedCart,
      invalidated_confirmations: invalidatedConfirmations,
      profile_change_warnings: revalidatedCart.validation_issues,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// ---------- Shopping Cart ----------
app.get('/api/cart', requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    res.json(buildCartView(req.authUser!.id));
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post('/api/cart/items', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const headerKey =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key']
        : undefined;
    const result = await toolAddToCart(req.authUser!.id, {
      dish_id: req.body?.dish_id,
      quantity: req.body?.quantity ?? 1,
      replace_cart: Boolean(req.body?.replace_cart),
      idempotency_key: req.body?.idempotency_key ?? headerKey,
    });
    res.status(201).json(result);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.patch('/api/cart/items/:dishId', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const qty = Number(req.body?.quantity);
    const cart = await updateCartItemQuantity(req.authUser!.id, req.params.dishId, qty);
    res.json(cart);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.delete('/api/cart/items/:dishId', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const cart = await updateCartItemQuantity(req.authUser!.id, req.params.dishId, 0);
    res.json(cart);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.delete('/api/cart', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    res.json(await clearUserCart(req.authUser!.id));
  } catch (err) {
    handleRouteError(res, err);
  }
});

// ---------- Orders & Tracking ----------
app.post('/api/orders/preview', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const preview = await toolPreviewOrder(req.authUser!.id, {
      delivery_address: req.body?.delivery_address,
      replace_existing: Boolean(req.body?.replace_existing),
    });
    res.json(preview);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post('/api/orders', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const headerKey =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key']
        : undefined;
    const order = await toolPlaceOrder(req.authUser!.id, {
      confirmation_id: req.body?.confirmation_id,
      confirm_high_value: Boolean(req.body?.confirm_high_value),
      confirm_over_budget: Boolean(req.body?.confirm_over_budget),
      notes: req.body?.notes,
      idempotency_key: req.body?.idempotency_key ?? headerKey,
    });
    res.status(201).json(order);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/orders', requireAuth, (req: AuthedRequest, res: Response) => {
  const orders = db.state.orders
    .filter((o) => o.user_id === req.authUser!.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map(formatOrderWithItems);
  res.json({
    orders,
    data_source: db.mode,
    tracking_mode: 'simulated',
    gps_tracking_available: false,
  });
});

app.get('/api/orders/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const order = await toolTrackOrder(req.authUser!.id, { order_id: req.params.id });
    res.json(order);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post('/api/orders/:id/cancel', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const order = await toolCancelOrder(req.authUser!.id, {
      order_id: req.params.id,
      reason: req.body?.reason,
    });
    notifyOrderSubscribers(req.params.id.trim().toUpperCase());
    res.json(order);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post('/api/orders/:id/advance', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const orderId = req.params.id.trim().toUpperCase();
    const rawTarget =
      typeof req.body?.target_status === 'string'
        ? req.body.target_status.trim().toUpperCase()
        : null;
    if (rawTarget && !ALL_ORDER_DISPLAY_STATUSES.includes(rawTarget as OrderDisplayStatus)) {
      throw new ToolError(`Unknown target status: ${rawTarget}.`, 400, 'INVALID_STATUS');
    }

    const updated = await db.transaction(() => {
      const order = db.state.orders.find((o) => o.id === orderId);
      if (!order) throw new ToolError(`Order ${orderId} not found.`, 404, 'ORDER_NOT_FOUND');
      if (order.user_id !== req.authUser!.id) {
        throw new ToolError('Access denied.', 403, 'FORBIDDEN');
      }
      const nextStage = (rawTarget as OrderDisplayStatus | null) ?? getNextOrderStage(order);
      if (!nextStage) {
        throw new ToolError(
          `Order ${orderId} is already in terminal status ${deriveDisplayStatus(order)}.`,
          409,
          'TERMINAL_STATUS'
        );
      }
      try {
        applyOrderTransition(order, nextStage, {
          reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        });
      } catch (err) {
        if (err instanceof OrderTransitionError) {
          throw new ToolError(err.message, err.statusCode, err.code);
        }
        throw err;
      }
      return formatOrderWithItems(order);
    });
    notifyOrderSubscribers(orderId);
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/orders/:id/stream', requireAuth, (req: AuthedRequest, res: Response) => {
  const orderId = req.params.id.trim().toUpperCase();
  const order = db.state.orders.find((o) => o.id === orderId);
  if (!order) {
    res.status(404).json({ error: `Order ${orderId} not found.` });
    return;
  }
  if (order.user_id !== req.authUser!.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.write(`event: status\ndata: ${JSON.stringify(formatOrderWithItems(order))}\n\n`);

  if (!orderSubscribers.has(orderId)) {
    orderSubscribers.set(orderId, new Set());
  }
  orderSubscribers.get(orderId)!.add(res);

  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    orderSubscribers.get(orderId)?.delete(res);
  });
});

// ---------- Admin-Only Analytics & AI Evaluation ----------
let latestEvalReport: AiEvaluationReport | null = null;

app.get('/api/admin/analytics', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
  try {
    const windowDays = parseWindowDays(req.query.days);
    const report = await getAdminAnalytics(windowDays);
    res.json(report);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get('/api/admin/evaluation', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
  res.json({ report: latestEvalReport });
});

app.post('/api/admin/evaluation/run', requireAuth, requireAdmin, async (_req: AuthedRequest, res: Response) => {
  try {
    const report = await runAiEvaluationSuite();
    latestEvalReport = report;
    res.json({ report });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// ---------- Gemini AI Chat Agent ----------
app.get('/api/chat/history', requireAuth, (req: AuthedRequest, res: Response) => {
  const session = getOrCreateChatSession(req.authUser!.id);
  res.json({
    session_id: session.id,
    messages: session.messages,
  });
});

app.delete('/api/chat/history', requireAuth, async (req: AuthedRequest, res: Response) => {
  await db.transaction(() => {
    const session = getOrCreateChatSession(req.authUser!.id);
    session.messages = [];
    session.last_interaction_id = null;
    session.updated_at = new Date().toISOString();
  });
  res.json({ ok: true });
});

app.post('/api/chat', requireAuth, async (req: AuthedRequest, res: Response) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }
  if (message.length > 2000) {
    res.status(400).json({ error: 'Message must be 2,000 characters or fewer.' });
    return;
  }

  const wantsStream = Boolean(req.headers.accept?.includes('text/event-stream'));
  const abortController = new AbortController();
  const handleClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', handleClose);

  if (wantsStream) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 10_000);
    keepAlive.unref();

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      await runGenieAgent({
        userId: req.authUser!.id,
        profile: req.authProfile!,
        userMessage: message,
        signal: abortController.signal,
        onEvent: (ev) => sendEvent(ev.type, ev.data),
      });
    } catch (err) {
      if (!abortController.signal.aborted && !res.writableEnded) {
        sendEvent('error', {
          error: err instanceof Error ? err.message : 'Agent error.',
          code: err instanceof ToolError ? err.code : 'AGENT_ERROR',
        });
      }
    } finally {
      clearInterval(keepAlive);
      res.off('close', handleClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
    return;
  }

  try {
    const result = await runGenieAgent({
      userId: req.authUser!.id,
      profile: req.authProfile!,
      userMessage: message,
      signal: abortController.signal,
    });
    res.json(result);
  } catch (err) {
    if (!res.headersSent) {
      handleRouteError(res, err);
    }
  } finally {
    res.off('close', handleClose);
  }
});

// ---------- Remote Streamable HTTP MCP Endpoint ----------
app.post('/mcp', (req: Request, res: Response) => {
  void handleMcpPost(req, res);
});
app.get('/mcp', (req: Request, res: Response) => {
  void handleMcpGet(req, res);
});
app.delete('/mcp', (req: Request, res: Response) => {
  void handleMcpDelete(req, res);
});

// ---------- Frontend Serving (Vite dev middleware or built dist) ----------
let httpServer: import('http').Server | null = null;
let simulatorTimer: NodeJS.Timeout | null = null;
let shuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`[Twiggy Genie] Received ${signal}, shutting down...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[Twiggy Genie] Forced exit after shutdown timeout.');
    process.exit(exitCode || 1);
  }, 10_000);
  forceExitTimer.unref();

  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }

  for (const subs of orderSubscribers.values()) {
    for (const sub of subs) {
      try {
        sub.end();
      } catch {
        // Ignore already closed streams
      }
    }
    subs.clear();
  }

  if (httpServer) {
    await new Promise<void>((resolve) => {
      httpServer!.close(() => resolve());
    });
    httpServer = null;
  }

  try {
    await closePostgresPool();
  } catch (err) {
    console.error('[Twiggy Genie] Error closing PostgreSQL pool:', sanitizeDbError(err));
  }

  clearTimeout(forceExitTimer);
  process.exit(exitCode);
}

process.once('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});
process.once('SIGINT', () => {
  void shutdown('SIGINT', 0);
});

async function startServer(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Bind HTTP listener immediately so platforms detect the open port and /api/health
  // responds promptly while PostgreSQL initializes.
  httpServer = await new Promise<import('http').Server>((resolve, reject) => {
    const server = app.listen(PORT, '0.0.0.0', () => {
      resolve(server);
    });
    server.once('error', reject);
  });

  if (IS_PROD && !process.env.JWT_SECRET?.trim()) {
    console.warn(
      '[Twiggy Genie] WARNING: JWT_SECRET is not set in production. Sessions will reset on restart; set a strong random JWT_SECRET.'
    );
  }
  console.info(
    `[Twiggy Genie] Server listening on http://0.0.0.0:${PORT} | store=${db.mode} | init_status=${db.initStatus} | MCP at /mcp`
  );

  // Initialize persistence (hydrates & migrates/seeds Neon PostgreSQL when DATABASE_URL is set)
  try {
    await db.init();
  } catch (err) {
    console.error(
      `[Twiggy Genie] Fatal database initialization error: ${sanitizeDbError(err)}`
    );
    await shutdown('DB_INIT_FAILED', 1);
    return;
  }

  simulatorTimer = setInterval(() => {
    void runOrderStatusSimulator().catch(() => {});
  }, 10_000);
  simulatorTimer.unref();

  const stats = db.getStats();
  console.info(
    `[Twiggy Genie] Ready on http://0.0.0.0:${PORT} | store=${db.mode} | ${stats.restaurants} restaurants, ${stats.dishes} dishes | MCP at /mcp`
  );
}

void startServer().catch(async (err) => {
  console.error(`[Twiggy Genie] Fatal startup error: ${sanitizeDbError(err)}`);
  await shutdown('STARTUP_ERROR', 1);
});
