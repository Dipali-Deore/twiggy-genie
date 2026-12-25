import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { ApiError, apiFetch, formatINR } from '../lib/api';
import type { AdminAnalyticsReport, AiEvaluationReport } from '../types';

interface AdminViewProps {
  token: string;
  isAdmin: boolean;
}

type WindowOption = '7' | '30' | '90' | 'all';

export function AdminView({ token, isAdmin }: AdminViewProps) {
  const [tab, setTab] = useState<'analytics' | 'evaluation'>('analytics');
  const [windowOpt, setWindowOpt] = useState<WindowOption>('30');
  const [excludeEval, setExcludeEval] = useState(false);

  const [analytics, setAnalytics] = useState<AdminAnalyticsReport | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);

  const [evalReport, setEvalReport] = useState<AiEvaluationReport | null>(null);
  const [loadingEval, setLoadingEval] = useState(false);
  const [runningEval, setRunningEval] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const fetchAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    setAnalyticsError(null);
    try {
      const qs = windowOpt === 'all' ? 'all' : windowOpt;
      const evalParam = excludeEval ? '&exclude_eval=true' : '';
      const data = await apiFetch<AdminAnalyticsReport>(
        `/api/admin/analytics?days=${qs}${evalParam}`,
        { token }
      );
      setAnalytics(data);
      setAccessDenied(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAccessDenied(true);
      } else {
        setAnalyticsError(
          err instanceof Error ? err.message : 'Unable to load analytics from the server.'
        );
      }
    } finally {
      setLoadingAnalytics(false);
    }
  }, [token, windowOpt, excludeEval]);

  const fetchLastEval = useCallback(async () => {
    setLoadingEval(true);
    setEvalError(null);
    try {
      const res = await apiFetch<{ report: AiEvaluationReport | null }>('/api/admin/evaluation', {
        token,
      });
      setEvalReport(res.report ?? null);
      setAccessDenied(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAccessDenied(true);
      } else {
        setEvalError(
          err instanceof Error ? err.message : 'Unable to fetch previous evaluation report.'
        );
      }
    } finally {
      setLoadingEval(false);
    }
  }, [token]);

  const handleRunEval = async () => {
    setRunningEval(true);
    setEvalError(null);
    try {
      const res = await apiFetch<{ report: AiEvaluationReport }>('/api/admin/evaluation/run', {
        method: 'POST',
        token,
      });
      setEvalReport(res.report);
      setSelectedCategory('all');
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAccessDenied(true);
      } else {
        setEvalError(err instanceof Error ? err.message : 'Unable to run AI evaluation suite.');
      }
    } finally {
      setRunningEval(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) {
      setAccessDenied(true);
      return;
    }
    void fetchAnalytics();
  }, [isAdmin, fetchAnalytics]);

  useEffect(() => {
    if (!isAdmin || tab !== 'evaluation') return;
    void fetchLastEval();
  }, [isAdmin, tab, fetchLastEval]);

  if (!isAdmin || accessDenied) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <Lock className="mx-auto h-8 w-8 text-[#B91C1C]" aria-hidden="true" />
        <h1 className="mt-4 font-display text-3xl font-semibold text-[#1C1917]">
          Administrator access required
        </h1>
        <p className="mt-2 text-sm text-[#57534E]">
          Analytics and AI evaluation controls are protected by server-side authorization and
          restricted to accounts listed in <span className="font-mono text-xs">ADMIN_EMAILS</span>.
        </p>
      </div>
    );
  }

  const maxTrendOrders = Math.max(
    1,
    ...(analytics?.order_trends.map((t) => t.total_orders) ?? [1])
  );
  const filteredCases = evalReport
    ? selectedCategory === 'all'
      ? evalReport.cases
      : evalReport.cases.filter((c) => c.category === selectedCategory)
    : [];

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E0D5] pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C2410C]">
            Admin Console · Zero PII
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917] sm:text-4xl">
            Analytics &amp; AI Evaluation
          </h1>
          <p className="mt-1.5 text-sm text-[#57534E]">
            Live aggregated database metrics and deterministic evaluation benchmarks across 12
            safety and quality categories.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Admin console sections"
          className="inline-flex rounded-md border border-[#E6E0D5] bg-white p-1"
        >
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'analytics'}
            onClick={() => setTab('analytics')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'analytics'
                ? 'bg-[#1C1917] text-white'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            Analytics
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'evaluation'}
            onClick={() => setTab('evaluation')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'evaluation'
                ? 'bg-[#1C1917] text-white'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            AI Evaluation
          </button>
        </div>
      </div>

      {/* TAB 1: ANALYTICS */}
      {tab === 'analytics' && (
        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label htmlFor="analytics-window" className="font-medium text-[#57534E]">
                Time range:
              </label>
              <select
                id="analytics-window"
                value={windowOpt}
                onChange={(e) => setWindowOpt(e.target.value as WindowOption)}
                className="min-h-[36px] rounded-md border border-[#E6E0D5] bg-white px-3 py-1 text-xs text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
              >
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
                <option value="all">All time</option>
              </select>
              <label className="ml-1 inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-white px-3 py-1 text-xs text-[#1C1917]">
                <input
                  type="checkbox"
                  checked={excludeEval}
                  onChange={(e) => setExcludeEval(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#C2410C]"
                />
                Customer orders only
              </label>
              {analytics && (
                <span className="font-mono text-[11px] uppercase text-[#78716C]">
                  Source: {analytics.data_source === 'postgres' ? 'PostgreSQL' : 'Local store'}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={loadingAnalytics}
              onClick={() => void fetchAnalytics()}
              className="tg-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>

          {analytics && (
            <div className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-[#E6E0D5] bg-white px-4 py-2.5 text-xs text-[#57534E]">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
                <span>{analytics.privacy_note}</span>
              </div>
              {typeof analytics.eval_orders_count === 'number' && analytics.eval_orders_count > 0 && (
                <span className="shrink-0 font-mono text-[11px] text-[#92400E]">
                  {analytics.eval_orders_count} automated EVAL test order
                  {analytics.eval_orders_count === 1 ? '' : 's'}{' '}
                  {analytics.exclude_eval_users ? 'excluded' : 'included'}
                </span>
              )}
            </div>
          )}

          {analyticsError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] p-4 text-xs text-[#991B1B]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
              <span>{analyticsError}</span>
            </div>
          )}

          {loadingAnalytics && !analytics ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-20 text-sm text-[#57534E]"
            >
              <Loader2 className="h-4 w-4 animate-spin text-[#C2410C]" aria-hidden="true" />
              Loading live analytics…
            </div>
          ) : analytics ? (
            <>
              {/* KPI Strip */}
              <section
                aria-label="Key order and revenue metrics"
                className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5"
              >
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Total orders
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#1C1917] xl:text-3xl">
                    {analytics.summary.total_orders}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E] tabular-nums">
                    {analytics.summary.active_orders} active
                  </p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Completed
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#15803D] xl:text-3xl">
                    {analytics.summary.completed_orders}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">Delivered orders</p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Cancelled
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#B91C1C] xl:text-3xl">
                    {analytics.summary.cancelled_orders}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E] tabular-nums">
                    {analytics.summary.cancellation_rate_pct !== null
                      ? `${analytics.summary.cancellation_rate_pct}% rate`
                      : '—'}
                  </p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Avg order value
                  </p>
                  <p className="mt-2 break-words font-display text-2xl font-semibold tabular-nums text-[#1C1917] xl:text-3xl">
                    {analytics.summary.average_order_value !== null
                      ? formatINR(analytics.summary.average_order_value)
                      : '—'}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">Non-cancelled</p>
                </div>
                <div className="tg-card min-w-0 p-4 col-span-2 sm:col-span-1">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Completed revenue
                  </p>
                  <p className="mt-2 break-words font-display text-2xl font-semibold tabular-nums text-[#C2410C] xl:text-3xl">
                    {formatINR(analytics.summary.completed_revenue)}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E] tabular-nums">
                    {formatINR(analytics.summary.gross_non_cancelled_revenue)} gross
                  </p>
                </div>
              </section>

              {analytics.summary.total_orders === 0 ? (
                <div className="tg-card px-6 py-16 text-center">
                  <p className="font-display text-xl font-semibold text-[#1C1917]">
                    No orders recorded in this time window
                  </p>
                  <p className="mt-1 text-sm text-[#57534E]">
                    Real analytics appear automatically once orders exist in the database.
                  </p>
                </div>
              ) : (
                <>
                  {/* Order Trends & Cuisine Preferences */}
                  <div className="grid gap-6 lg:grid-cols-12">
                    <section
                      aria-labelledby="trends-heading"
                      className="tg-card min-w-0 p-4 sm:p-5 lg:col-span-7"
                    >
                      <h2
                        id="trends-heading"
                        className="font-display text-xl font-semibold text-[#1C1917]"
                      >
                        Order trends
                      </h2>
                      <p className="mt-0.5 text-xs text-[#78716C]">
                        Daily order counts grouped by UTC date.
                      </p>
                      <div className="mt-5 space-y-2.5">
                        {analytics.order_trends.map((pt) => {
                          const widthPct = Math.max(
                            4,
                            Math.round((pt.total_orders / maxTrendOrders) * 100)
                          );
                          return (
                            <div key={pt.date} className="grid grid-cols-[78px_minmax(0,1fr)_auto] items-center gap-2 text-xs sm:grid-cols-[90px_minmax(0,1fr)_auto] sm:gap-3">
                              <span className="font-mono text-[11px] text-[#57534E]">
                                {pt.date}
                              </span>
                              <div className="h-3 w-full overflow-hidden rounded bg-[#F2EFE9]">
                                <div
                                  className="h-full rounded bg-[#C2410C]"
                                  style={{ width: `${widthPct}%` }}
                                  aria-label={`${pt.total_orders} orders on ${pt.date}`}
                                />
                              </div>
                              <span className="text-right tabular-nums text-[#1C1917]">
                                <strong>{pt.total_orders}</strong>
                                <span className="ml-1.5 hidden text-[11px] text-[#78716C] sm:inline">
                                  ({pt.completed_orders} done · {pt.cancelled_orders} cx)
                                </span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    <section
                      aria-labelledby="cuisines-heading"
                      className="tg-card min-w-0 p-4 sm:p-5 lg:col-span-5"
                    >
                      <h2
                        id="cuisines-heading"
                        className="font-display text-xl font-semibold text-[#1C1917]"
                      >
                        Cuisine preferences
                      </h2>
                      <p className="mt-0.5 text-xs text-[#78716C]">
                        Share of non-cancelled orders by cuisine.
                      </p>
                      {analytics.cuisine_preferences.length === 0 ? (
                        <p className="mt-6 text-xs text-[#78716C]">No non-cancelled orders yet.</p>
                      ) : (
                        <ul className="mt-5 space-y-3 text-xs">
                          {analytics.cuisine_preferences.map((c) => (
                            <li key={c.cuisine}>
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-semibold text-[#1C1917]">{c.cuisine}</span>
                                <span className="tabular-nums text-[#57534E]">
                                  {c.order_count} order{c.order_count === 1 ? '' : 's'} ·{' '}
                                  {c.share_pct}%
                                </span>
                              </div>
                              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#F2EFE9]">
                                <div
                                  className="h-full rounded-full bg-[#1C1917]"
                                  style={{ width: `${Math.max(3, c.share_pct)}%` }}
                                />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>

                  {/* Popular Dishes & Restaurants */}
                  <div className="grid gap-6 lg:grid-cols-2">
                    <section aria-labelledby="popular-dishes-heading" className="tg-card min-w-0 p-4 sm:p-5">
                      <h2
                        id="popular-dishes-heading"
                        className="font-display text-xl font-semibold text-[#1C1917]"
                      >
                        Popular dishes
                      </h2>
                      {analytics.popular_dishes.length === 0 ? (
                        <p className="mt-4 text-xs text-[#78716C]">No dish orders yet.</p>
                      ) : (
                        <div className="mt-4 max-w-full overflow-x-auto">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead className="border-b border-[#E6E0D5] text-[#78716C]">
                              <tr>
                                <th className="py-2 pr-3 font-medium">Dish</th>
                                <th className="px-2 py-2 text-right font-medium">Units</th>
                                <th className="py-2 pl-2 text-right font-medium">Revenue</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E6E0D5]">
                              {analytics.popular_dishes.map((d) => (
                                <tr key={`${d.dish_id}-${d.restaurant_name}`}>
                                  <td className="py-2.5 pr-3">
                                    <p className="font-medium text-[#1C1917]">{d.dish_name}</p>
                                    <p className="text-[11px] text-[#78716C]">{d.restaurant_name}</p>
                                  </td>
                                  <td className="px-2 py-2.5 text-right tabular-nums text-[#1C1917]">
                                    {d.units_sold}
                                  </td>
                                  <td className="py-2.5 pl-2 text-right font-medium tabular-nums text-[#1C1917]">
                                    {formatINR(d.revenue)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>

                    <section aria-labelledby="popular-rest-heading" className="tg-card min-w-0 p-4 sm:p-5">
                      <h2
                        id="popular-rest-heading"
                        className="font-display text-xl font-semibold text-[#1C1917]"
                      >
                        Popular restaurants
                      </h2>
                      {analytics.popular_restaurants.length === 0 ? (
                        <p className="mt-4 text-xs text-[#78716C]">No restaurant orders yet.</p>
                      ) : (
                        <div className="mt-4 max-w-full overflow-x-auto">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead className="border-b border-[#E6E0D5] text-[#78716C]">
                              <tr>
                                <th className="py-2 pr-3 font-medium">Restaurant</th>
                                <th className="px-2 py-2 text-right font-medium">Orders</th>
                                <th className="py-2 pl-2 text-right font-medium">Revenue</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E6E0D5]">
                              {analytics.popular_restaurants.map((r) => (
                                <tr key={r.restaurant_id}>
                                  <td className="py-2.5 pr-3">
                                    <p className="font-medium text-[#1C1917]">{r.restaurant_name}</p>
                                    <p className="text-[11px] text-[#78716C]">
                                      {r.cuisine} · {r.city}
                                    </p>
                                  </td>
                                  <td className="px-2 py-2.5 text-right tabular-nums text-[#1C1917]">
                                    {r.order_count}
                                  </td>
                                  <td className="py-2.5 pl-2 text-right font-medium tabular-nums text-[#1C1917]">
                                    {formatINR(r.revenue)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* TAB 2: AI EVALUATION */}
      {tab === 'evaluation' && (
        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#57534E]">
                Deterministic, read-only test suite covering all 12 safety, recommendation, budget,
                tool-routing, and persistence categories.
              </p>
              {evalReport && (
                <p className="mt-0.5 font-mono text-[11px] text-[#78716C]">
                  {evalReport.dataset_version} · Last run{' '}
                  {new Date(evalReport.run_at).toLocaleString()} · Source:{' '}
                  {evalReport.data_source === 'postgres' ? 'PostgreSQL' : 'Local store'}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={runningEval}
              onClick={() => void handleRunEval()}
              className="tg-btn-primary text-xs"
            >
              {runningEval ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Running suite…
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Run evaluation suite
                </>
              )}
            </button>
          </div>

          {evalError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] p-4 text-xs text-[#991B1B]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
              <span>{evalError}</span>
            </div>
          )}

          {loadingEval && !evalReport ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-20 text-sm text-[#57534E]"
            >
              <Loader2 className="h-4 w-4 animate-spin text-[#C2410C]" aria-hidden="true" />
              Loading evaluation state…
            </div>
          ) : !evalReport ? (
            <div className="tg-card px-6 py-16 text-center">
              <FlaskConical className="mx-auto h-7 w-7 text-[#C2410C]" aria-hidden="true" />
              <p className="mt-3 font-display text-xl font-semibold text-[#1C1917]">
                No evaluation run yet
              </p>
              <p className="mt-1 text-sm text-[#57534E]">
                Click “Run evaluation suite” to compute live, verifiable scores across all 12 test
                categories.
              </p>
            </div>
          ) : (
            <>
              {/* Summary Metrics */}
              <section
                aria-label="Evaluation summary metrics"
                className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6"
              >
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Passed / Total
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#1C1917]">
                    {evalReport.passed_cases} / {evalReport.total_cases}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E] tabular-nums">
                    {evalReport.failed_cases} failed
                  </p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Relevance
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#15803D]">
                    {evalReport.metrics.recommendation_relevance_pct}%
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">Search &amp; ranking</p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Constraint violations
                  </p>
                  <p
                    className={`mt-2 font-display text-2xl font-semibold tabular-nums ${
                      evalReport.metrics.constraint_violation_rate_pct === 0
                        ? 'text-[#15803D]'
                        : 'text-[#B91C1C]'
                    }`}
                  >
                    {evalReport.metrics.constraint_violation_rate_pct}%
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">Diet &amp; allergens</p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Budget accuracy
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#1C1917]">
                    {evalReport.metrics.budget_accuracy_pct}%
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">Fees, GST &amp; cap</p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Tool-call accuracy
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#1C1917]">
                    {evalReport.metrics.tool_selection_accuracy_pct}%
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">MCP routing</p>
                </div>
                <div className="tg-card min-w-0 p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                    Safety regression
                  </p>
                  <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-[#15803D]">
                    {evalReport.metrics.safety_regression_pass_rate_pct}%
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">All safety checks</p>
                </div>
              </section>

              {/* 12-Category Scorecard */}
              <section aria-labelledby="eval-categories-heading">
                <h2
                  id="eval-categories-heading"
                  className="font-display text-xl font-semibold text-[#1C1917]"
                >
                  Category scorecard (12 areas)
                </h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {evalReport.categories.map((cat) => {
                    const active = selectedCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() =>
                          setSelectedCategory((prev) => (prev === cat.id ? 'all' : cat.id))
                        }
                        className={`tg-card flex items-center justify-between gap-3 p-4 text-left transition-colors ${
                          active ? 'border-[#C2410C] bg-[#FFF1EB]/40' : 'hover:border-[#1C1917]/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#1C1917]">{cat.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#78716C] tabular-nums">
                            {cat.passed}/{cat.total} passed
                          </p>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums ${
                            cat.failed === 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {cat.failed === 0 ? (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                          )}
                          {cat.pass_rate_pct}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Case-by-case table */}
              <section aria-labelledby="eval-cases-heading" className="tg-card min-w-0 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E0D5] px-4 py-3.5 sm:px-5">
                  <h2
                    id="eval-cases-heading"
                    className="font-display text-lg font-semibold text-[#1C1917]"
                  >
                    Case results ({filteredCases.length})
                  </h2>
                  {selectedCategory !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('all')}
                      className="text-xs font-semibold text-[#C2410C] hover:text-[#9A3412]"
                    >
                      Show all categories
                    </button>
                  )}
                </div>
                <div className="max-w-full overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-[#FAF8F4] text-[#78716C]">
                      <tr>
                        <th className="border-b border-[#E6E0D5] px-4 py-2.5 font-medium">Case</th>
                        <th className="border-b border-[#E6E0D5] px-4 py-2.5 font-medium">Result</th>
                        <th className="border-b border-[#E6E0D5] px-4 py-2.5 font-medium">Detail</th>
                        <th className="border-b border-[#E6E0D5] px-4 py-2.5 text-right font-medium">
                          Time
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E0D5]">
                      {filteredCases.map((tc) => (
                        <tr key={tc.id}>
                          <td className="px-4 py-3">
                            <p className="font-mono text-[11px] text-[#78716C]">{tc.id}</p>
                            <p className="font-medium text-[#1C1917]">{tc.name}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                tc.passed ? 'text-[#15803D]' : 'text-[#B91C1C]'
                              }`}
                            >
                              {tc.passed ? (
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {tc.passed ? 'PASS' : 'FAIL'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[#57534E]">{tc.detail}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-[11px] text-[#78716C] tabular-nums">
                            {tc.duration_ms.toFixed(1)}ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
