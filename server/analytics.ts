import { db } from './db.ts';
import { getPostgresPool, isPostgresConfigured } from './db-postgres.ts';
import { roundINR } from './guardrails.ts';

export interface AnalyticsSummary {
  total_orders: number;
  active_orders: number;
  completed_orders: number;
  cancelled_orders: number;
  average_order_value: number | null;
  completed_revenue: number;
  gross_non_cancelled_revenue: number;
  cancellation_rate_pct: number | null;
}

export interface PopularDishMetric {
  dish_id: string;
  dish_name: string;
  restaurant_name: string;
  units_sold: number;
  order_count: number;
  revenue: number;
}

export interface PopularRestaurantMetric {
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  city: string;
  order_count: number;
  completed_orders: number;
  revenue: number;
}

export interface OrderTrendPoint {
  date: string;
  total_orders: number;
  completed_orders: number;
  cancelled_orders: number;
  completed_revenue: number;
}

export interface CuisinePreferenceMetric {
  cuisine: string;
  order_count: number;
  completed_orders: number;
  revenue: number;
  share_pct: number;
}

export interface AdminAnalyticsReport {
  data_source: 'postgres' | 'json';
  window_days: number | null;
  exclude_eval_users: boolean;
  eval_orders_count: number;
  generated_at: string;
  summary: AnalyticsSummary;
  popular_dishes: PopularDishMetric[];
  popular_restaurants: PopularRestaurantMetric[];
  order_trends: OrderTrendPoint[];
  cuisine_preferences: CuisinePreferenceMetric[];
  privacy_note: string;
}

const PRIVACY_NOTE =
  'Aggregated anonymous operational metrics only. No customer names, emails, user IDs, or delivery addresses are included.';

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Validates and bounds an optional analytics window in days.
 * Returns null for "all time".
 */
export function parseWindowDays(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '' || raw === 'all') {
    return null;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.floor(n);
  if (rounded < 1) return 1;
  if (rounded > 365) return 365;
  return rounded;
}

/**
 * Computes strictly anonymous, aggregated analytics directly from PostgreSQL
 * using parameterized queries whenever Postgres is configured and ready.
 */
export async function getAdminAnalytics(
  windowDays: number | null,
  options?: { excludeEvalUsers?: boolean }
): Promise<AdminAnalyticsReport> {
  const generatedAt = new Date().toISOString();
  const excludeEvalUsers = Boolean(options?.excludeEvalUsers);

  if (isPostgresConfigured() && db.isUsingPostgres() && db.initStatus === 'ready') {
    const pool = getPostgresPool();
    const cutoffIso =
      windowDays !== null
        ? new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString()
        : null;
    const params: unknown[] = cutoffIso ? [cutoffIso] : [];
    const conditions: string[] = [];
    if (cutoffIso) conditions.push('o.created_at >= $1::timestamptz');
    if (excludeEvalUsers) {
      conditions.push("o.user_id NOT LIKE 'EVAL-%'");
    }
    const whereOrders = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const whereOrdersAndNonCancelled =
      conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')} AND o.status <> 'CANCELLED'`
        : "WHERE o.status <> 'CANCELLED'";
    const whereEvalOnly = cutoffIso
      ? "WHERE o.created_at >= $1::timestamptz AND o.user_id LIKE 'EVAL-%'"
      : "WHERE o.user_id LIKE 'EVAL-%'";

    const [summaryRes, evalCountRes, dishesRes, restaurantsRes, trendsRes, cuisinesRes] =
      await Promise.all([
        pool.query(
          `
          SELECT
            COUNT(*)::int AS total_orders,
            COUNT(*) FILTER (WHERE o.status NOT IN ('DELIVERED', 'CANCELLED'))::int AS active_orders,
            COUNT(*) FILTER (WHERE o.status = 'DELIVERED')::int AS completed_orders,
            COUNT(*) FILTER (WHERE o.status = 'CANCELLED')::int AS cancelled_orders,
            AVG(o.total) FILTER (WHERE o.status <> 'CANCELLED') AS avg_order_value,
            COALESCE(SUM(o.total) FILTER (WHERE o.status = 'DELIVERED'), 0) AS completed_revenue,
            COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'CANCELLED'), 0) AS gross_non_cancelled_revenue
          FROM orders o
          ${whereOrders}
          `,
          params
        ),
        pool.query(
          `SELECT COUNT(*)::int AS eval_orders_count FROM orders o ${whereEvalOnly}`,
          params
        ),
      pool.query(
        `
        SELECT
          oi.dish_id,
          oi.dish_name,
          o.restaurant_name,
          COALESCE(SUM(oi.quantity), 0)::int AS units_sold,
          COUNT(DISTINCT o.id)::int AS order_count,
          COALESCE(SUM(oi.line_total), 0) AS revenue
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        ${whereOrdersAndNonCancelled}
        GROUP BY oi.dish_id, oi.dish_name, o.restaurant_name
        ORDER BY units_sold DESC, revenue DESC
        LIMIT 10
        `,
        params
      ),
      pool.query(
        `
        SELECT
          o.restaurant_id,
          o.restaurant_name,
          COALESCE(r.cuisine, 'Unknown') AS cuisine,
          COALESCE(r.city, 'Unknown') AS city,
          COUNT(*)::int AS order_count,
          COUNT(*) FILTER (WHERE o.status = 'DELIVERED')::int AS completed_orders,
          COALESCE(SUM(o.total), 0) AS revenue
        FROM orders o
        LEFT JOIN restaurants r ON r.id = o.restaurant_id
        ${whereOrdersAndNonCancelled}
        GROUP BY o.restaurant_id, o.restaurant_name, r.cuisine, r.city
        ORDER BY order_count DESC, revenue DESC
        LIMIT 10
        `,
        params
      ),
      pool.query(
        `
        SELECT
          TO_CHAR(DATE_TRUNC('day', o.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
          COUNT(*)::int AS total_orders,
          COUNT(*) FILTER (WHERE o.status = 'DELIVERED')::int AS completed_orders,
          COUNT(*) FILTER (WHERE o.status = 'CANCELLED')::int AS cancelled_orders,
          COALESCE(SUM(o.total) FILTER (WHERE o.status = 'DELIVERED'), 0) AS completed_revenue
        FROM orders o
        ${whereOrders}
        GROUP BY day
        ORDER BY day ASC
        LIMIT 90
        `,
        params
      ),
      pool.query(
        `
        SELECT
          COALESCE(r.cuisine, 'Unknown') AS cuisine,
          COUNT(*)::int AS order_count,
          COUNT(*) FILTER (WHERE o.status = 'DELIVERED')::int AS completed_orders,
          COALESCE(SUM(o.total), 0) AS revenue
        FROM orders o
        LEFT JOIN restaurants r ON r.id = o.restaurant_id
        ${whereOrdersAndNonCancelled}
        GROUP BY r.cuisine
        ORDER BY order_count DESC, revenue DESC
        `,
        params
      ),
    ]);

    const sRow = summaryRes.rows[0] ?? {};
    const evalOrdersCount = toNum(evalCountRes.rows[0]?.eval_orders_count);
    const totalOrders = toNum(sRow.total_orders);
    const cancelledOrders = toNum(sRow.cancelled_orders);
    const totalCuisineOrders = cuisinesRes.rows.reduce((sum, r) => sum + toNum(r.order_count), 0);

    return {
      data_source: 'postgres',
      window_days: windowDays,
      exclude_eval_users: excludeEvalUsers,
      eval_orders_count: evalOrdersCount,
      generated_at: generatedAt,
      summary: {
        total_orders: totalOrders,
        active_orders: toNum(sRow.active_orders),
        completed_orders: toNum(sRow.completed_orders),
        cancelled_orders: cancelledOrders,
        average_order_value:
          sRow.avg_order_value === null || sRow.avg_order_value === undefined
            ? null
            : roundINR(toNum(sRow.avg_order_value)),
        completed_revenue: roundINR(toNum(sRow.completed_revenue)),
        gross_non_cancelled_revenue: roundINR(toNum(sRow.gross_non_cancelled_revenue)),
        cancellation_rate_pct:
          totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 1000) / 10 : null,
      },
      popular_dishes: dishesRes.rows.map((r) => ({
        dish_id: String(r.dish_id),
        dish_name: String(r.dish_name),
        restaurant_name: String(r.restaurant_name),
        units_sold: toNum(r.units_sold),
        order_count: toNum(r.order_count),
        revenue: roundINR(toNum(r.revenue)),
      })),
      popular_restaurants: restaurantsRes.rows.map((r) => ({
        restaurant_id: String(r.restaurant_id),
        restaurant_name: String(r.restaurant_name),
        cuisine: String(r.cuisine),
        city: String(r.city),
        order_count: toNum(r.order_count),
        completed_orders: toNum(r.completed_orders),
        revenue: roundINR(toNum(r.revenue)),
      })),
      order_trends: trendsRes.rows.map((r) => ({
        date: String(r.day),
        total_orders: toNum(r.total_orders),
        completed_orders: toNum(r.completed_orders),
        cancelled_orders: toNum(r.cancelled_orders),
        completed_revenue: roundINR(toNum(r.completed_revenue)),
      })),
      cuisine_preferences: cuisinesRes.rows.map((r) => {
        const count = toNum(r.order_count);
        return {
          cuisine: String(r.cuisine),
          order_count: count,
          completed_orders: toNum(r.completed_orders),
          revenue: roundINR(toNum(r.revenue)),
          share_pct:
            totalCuisineOrders > 0 ? Math.round((count / totalCuisineOrders) * 1000) / 10 : 0,
        };
      }),
      privacy_note: PRIVACY_NOTE,
    };
  }

  // Local JSON store fallback (when DATABASE_URL is intentionally unset)
  const cutoffMs =
    windowDays !== null ? Date.now() - windowDays * 24 * 60 * 60 * 1000 : null;
  const windowOrders = db.state.orders.filter((o) =>
    cutoffMs === null ? true : new Date(o.created_at).getTime() >= cutoffMs
  );
  const evalOrdersCount = windowOrders.filter((o) => o.user_id.startsWith('EVAL-')).length;
  const scopedOrders = excludeEvalUsers
    ? windowOrders.filter((o) => !o.user_id.startsWith('EVAL-'))
    : windowOrders;
  const nonCancelled = scopedOrders.filter((o) => o.status !== 'CANCELLED');
  const completed = scopedOrders.filter((o) => o.status === 'DELIVERED');
  const cancelled = scopedOrders.filter((o) => o.status === 'CANCELLED');
  const active = scopedOrders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  );

  const nonCancelledIds = new Set(nonCancelled.map((o) => o.id));
  const orderById = new Map(nonCancelled.map((o) => [o.id, o]));

  const dishMap = new Map<string, PopularDishMetric & { orderIds: Set<string> }>();
  for (const item of db.state.order_items) {
    if (!nonCancelledIds.has(item.order_id)) continue;
    const ord = orderById.get(item.order_id);
    if (!ord) continue;
    const key = `${item.dish_id}::${ord.restaurant_name}`;
    const existing = dishMap.get(key) ?? {
      dish_id: item.dish_id,
      dish_name: item.dish_name,
      restaurant_name: ord.restaurant_name,
      units_sold: 0,
      order_count: 0,
      revenue: 0,
      orderIds: new Set<string>(),
    };
    existing.units_sold += item.quantity;
    existing.revenue += item.line_total;
    existing.orderIds.add(item.order_id);
    existing.order_count = existing.orderIds.size;
    dishMap.set(key, existing);
  }

  const restMap = new Map<string, PopularRestaurantMetric>();
  const cuisineMap = new Map<string, { cuisine: string; order_count: number; completed_orders: number; revenue: number }>();
  for (const o of nonCancelled) {
    const rest = db.restaurantById.get(o.restaurant_id);
    const cuisine = rest?.cuisine ?? 'Unknown';
    const city = rest?.city ?? 'Unknown';
    const rEntry = restMap.get(o.restaurant_id) ?? {
      restaurant_id: o.restaurant_id,
      restaurant_name: o.restaurant_name,
      cuisine,
      city,
      order_count: 0,
      completed_orders: 0,
      revenue: 0,
    };
    rEntry.order_count += 1;
    if (o.status === 'DELIVERED') rEntry.completed_orders += 1;
    rEntry.revenue += o.total;
    restMap.set(o.restaurant_id, rEntry);

    const cEntry = cuisineMap.get(cuisine) ?? {
      cuisine,
      order_count: 0,
      completed_orders: 0,
      revenue: 0,
    };
    cEntry.order_count += 1;
    if (o.status === 'DELIVERED') cEntry.completed_orders += 1;
    cEntry.revenue += o.total;
    cuisineMap.set(cuisine, cEntry);
  }

  const trendMap = new Map<string, OrderTrendPoint>();
  for (const o of scopedOrders) {
    const date = new Date(o.created_at).toISOString().slice(0, 10);
    const point = trendMap.get(date) ?? {
      date,
      total_orders: 0,
      completed_orders: 0,
      cancelled_orders: 0,
      completed_revenue: 0,
    };
    point.total_orders += 1;
    if (o.status === 'DELIVERED') {
      point.completed_orders += 1;
      point.completed_revenue += o.total;
    } else if (o.status === 'CANCELLED') {
      point.cancelled_orders += 1;
    }
    trendMap.set(date, point);
  }

  const grossRevenue = nonCancelled.reduce((sum, o) => sum + o.total, 0);
  const completedRevenue = completed.reduce((sum, o) => sum + o.total, 0);
  const totalCuisineOrders = nonCancelled.length;

  return {
    data_source: 'json',
    window_days: windowDays,
    exclude_eval_users: excludeEvalUsers,
    eval_orders_count: evalOrdersCount,
    generated_at: generatedAt,
    summary: {
      total_orders: scopedOrders.length,
      active_orders: active.length,
      completed_orders: completed.length,
      cancelled_orders: cancelled.length,
      average_order_value:
        nonCancelled.length > 0 ? roundINR(grossRevenue / nonCancelled.length) : null,
      completed_revenue: roundINR(completedRevenue),
      gross_non_cancelled_revenue: roundINR(grossRevenue),
      cancellation_rate_pct:
        scopedOrders.length > 0
          ? Math.round((cancelled.length / scopedOrders.length) * 1000) / 10
          : null,
    },
    popular_dishes: Array.from(dishMap.values())
      .map(({ orderIds: _orderIds, ...rest }) => ({ ...rest, revenue: roundINR(rest.revenue) }))
      .sort((a, b) => b.units_sold - a.units_sold || b.revenue - a.revenue)
      .slice(0, 10),
    popular_restaurants: Array.from(restMap.values())
      .map((r) => ({ ...r, revenue: roundINR(r.revenue) }))
      .sort((a, b) => b.order_count - a.order_count || b.revenue - a.revenue)
      .slice(0, 10),
    order_trends: Array.from(trendMap.values())
      .map((t) => ({ ...t, completed_revenue: roundINR(t.completed_revenue) }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-90),
    cuisine_preferences: Array.from(cuisineMap.values())
      .map((c) => ({
        ...c,
        revenue: roundINR(c.revenue),
        share_pct:
          totalCuisineOrders > 0 ? Math.round((c.order_count / totalCuisineOrders) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.order_count - a.order_count || b.revenue - a.revenue),
    privacy_note: PRIVACY_NOTE,
  };
}
