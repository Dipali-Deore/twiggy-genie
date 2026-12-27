import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Compass,
  MessageSquare,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Target,
  TrendingUp,
  UserCog,
  Wallet,
} from 'lucide-react';
import { SelectMenu } from '../components/SelectMenu';
import {
  ALL_ALLERGENS,
  ALL_CITIES,
  apiFetch,
  formatAllergenLabel,
  formatINR,
} from '../lib/api';
import type { CartView, DietType, OrderDisplayStatus, OrderRecord, User, ViewRoute } from '../types';

const STATUS_LABELS: Record<OrderDisplayStatus, string> = {
  PLACED: 'Order placed',
  ACCEPTED: 'Order confirmed',
  PREPARING: 'Preparing',
  READY_FOR_PICKUP: 'Ready for pickup',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

function getOrderStatusClass(status: OrderDisplayStatus): string {
  if (status === 'CANCELLED') return 'tg-status-danger';
  if (status === 'DELIVERED') return 'tg-status-safe';
  return 'tg-status-accent';
}

interface DashboardViewProps {
  user: User;
  orders: OrderRecord[];
  onNavigate: (route: ViewRoute) => void;
  onOpenOrder: (orderId: string) => void;
  onQuickPrompt: (prompt: string) => void;
}

export function DashboardView({
  user,
  orders,
  onNavigate,
  onOpenOrder,
  onQuickPrompt,
}: DashboardViewProps) {
  const activeOrders = orders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  );
  const completedOrders = orders.filter((o) => o.status === 'DELIVERED');
  const cancelledOrders = orders.filter((o) => o.status === 'CANCELLED');
  const validOrders = orders.filter((o) => o.status !== 'CANCELLED');
  const totalSpent = validOrders.reduce((sum, o) => sum + o.total, 0);
  const avgOrderValue = validOrders.length > 0 ? totalSpent / validOrders.length : 0;
  const savedBudget = user.profile.budget ?? null;
  const latestValidOrder = validOrders[0] ?? null;
  const lastOrderBudgetRatio =
    savedBudget && savedBudget > 0 && latestValidOrder
      ? Math.min(100, Math.round((latestValidOrder.total / savedBudget) * 100))
      : null;

  const allergenSummary =
    user.profile.allergens.length > 0
      ? `Excluding ${user.profile.allergens.map(formatAllergenLabel).join(', ')}`
      : 'No allergen exclusions';

  return (
    <div className="tg-page">
      {/* Welcome Banner */}
      <section className="tg-card overflow-hidden p-6 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="tg-kicker">Your Dashboard</p>
            <h1 className="tg-title mt-1.5">Welcome back, {user.name}</h1>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-base text-[#44403C]">
              <span className="tg-status-safe">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                Active Safety Profile
              </span>
              <span>
                {user.profile.city} · {user.profile.diet.toUpperCase()} · {allergenSummary}
              </span>
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row sm:items-center">
            <button type="button" onClick={() => onNavigate('chat')} className="tg-btn-primary">
              <MessageSquare className="h-[18px] w-[18px]" aria-hidden="true" />
              Order with Genie
            </button>
            <button
              type="button"
              onClick={() => onNavigate('discover')}
              className="tg-btn-secondary"
            >
              Browse Menus
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* KPI Metrics */}
      <section
        aria-label="Order and spending summary"
        className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:gap-5 2xl:gap-6"
      >
        <div className="tg-card flex h-full flex-col justify-between p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="tg-kpi-label">Active orders</p>
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]"
            >
              <ShoppingBag className="h-5 w-5" />
            </span>
          </div>
          <p className="tg-kpi-value">{activeOrders.length}</p>
          <p className="mt-2 text-[15px] text-[#44403C] tabular-nums">
            {completedOrders.length} delivered · {cancelledOrders.length} cancelled
          </p>
        </div>

        <div className="tg-card flex h-full flex-col justify-between p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="tg-kpi-label">Total spend</p>
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]"
            >
              <Wallet className="h-5 w-5" />
            </span>
          </div>
          <p className="tg-kpi-value break-words">{formatINR(totalSpent)}</p>
          <p className="mt-2 text-[15px] text-[#44403C] tabular-nums">
            Across {validOrders.length} non-cancelled order{validOrders.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="tg-card flex h-full flex-col justify-between p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="tg-kpi-label">Average order value</p>
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]"
            >
              <TrendingUp className="h-5 w-5" />
            </span>
          </div>
          <p className="tg-kpi-value break-words">
            {validOrders.length > 0 ? formatINR(avgOrderValue) : '—'}
          </p>
          <p className="mt-2 text-[15px] text-[#44403C]">Incl. fees, packaging &amp; GST</p>
        </div>

        <div className="tg-card flex h-full flex-col justify-between p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="tg-kpi-label">Saved budget target</p>
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]"
            >
              <Target className="h-5 w-5" />
            </span>
          </div>
          <p className="tg-kpi-value break-words">
            {savedBudget ? formatINR(savedBudget) : '—'}
          </p>
          <p className="mt-2 text-[15px] text-[#44403C]">
            {savedBudget
              ? latestValidOrder
                ? latestValidOrder.total <= savedBudget
                  ? `Latest order within cap (${formatINR(latestValidOrder.total)})`
                  : `Latest exceeded by ${formatINR(latestValidOrder.total - savedBudget)}`
                : 'Applied on every order preview'
              : 'Set a cap in Profile'}
          </p>
        </div>
      </section>

      {/* Budget Progress Indicator */}
      <section aria-label="Budget guardrail status" className="tg-card mt-5 p-5 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold text-[#1C1917] sm:text-[1.375rem]">
              {savedBudget && latestValidOrder
                ? `Most recent order (${latestValidOrder.id}) vs. saved budget`
                : 'Order budget guardrail'}
            </h2>
            <p className="mt-1 text-base text-[#44403C]">
              {savedBudget
                ? latestValidOrder
                  ? latestValidOrder.total <= savedBudget
                    ? `Within your ${formatINR(savedBudget)} cap with ${formatINR(savedBudget - latestValidOrder.total)} remaining.`
                    : `Exceeded your ${formatINR(savedBudget)} cap by ${formatINR(latestValidOrder.total - savedBudget)}.`
                  : `Orders above ${formatINR(savedBudget)} require explicit budget approval at preview.`
                : 'Add a per-order budget cap so previews flag totals that exceed your target.'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            {savedBudget && latestValidOrder && (
              <span
                className={`text-lg font-semibold tabular-nums ${
                  latestValidOrder.total <= savedBudget ? 'text-[#15803D]' : 'text-[#B91C1C]'
                }`}
              >
                {formatINR(latestValidOrder.total)} / {formatINR(savedBudget)}
              </span>
            )}
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="whitespace-nowrap text-base font-semibold text-[#C2410C] hover:text-[#9A3412]"
            >
              {savedBudget ? 'Edit cap' : 'Set budget cap'}
            </button>
          </div>
        </div>
        <div
          className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-[#F2EFE9]"
          role="progressbar"
          aria-valuenow={
            savedBudget && latestValidOrder ? Math.round(latestValidOrder.total) : 0
          }
          aria-valuemin={0}
          aria-valuemax={savedBudget ?? 100}
          aria-label="Most recent order total compared to saved budget"
        >
          <div
            className={`h-full rounded-full transition-all ${
              !savedBudget || !latestValidOrder
                ? 'bg-[#D6CFC2]'
                : latestValidOrder.total <= savedBudget
                  ? 'bg-[#15803D]'
                  : 'bg-[#B91C1C]'
            }`}
            style={{ width: `${lastOrderBudgetRatio ?? 0}%` }}
          />
        </div>
      </section>

      {/* Quick Actions */}
      <section
        aria-label="Quick actions"
        className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3 xl:gap-5 2xl:gap-6"
      >
        <button
          type="button"
          onClick={() => onNavigate('discover')}
          className="tg-card-interactive group flex h-full items-center justify-between gap-4 p-5 text-left"
        >
          <div className="flex items-center gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]"
            >
              <Compass className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[17px] font-semibold text-[#1C1917]">Discover menus</p>
              <p className="text-[15px] text-[#57534E]">Browse kitchens &amp; ratings</p>
            </div>
          </div>
          <ArrowRight
            className="h-4 w-4 shrink-0 text-[#5E5852] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#C2410C]"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="tg-card-interactive group flex h-full items-center justify-between gap-4 p-5 text-left"
        >
          <div className="flex items-center gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]"
            >
              <Package className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[17px] font-semibold text-[#1C1917]">Track orders</p>
              <p className="text-[15px] text-[#57534E]">Live status &amp; receipts</p>
            </div>
          </div>
          <ArrowRight
            className="h-4 w-4 shrink-0 text-[#5E5852] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#C2410C]"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="tg-card-interactive group flex h-full items-center justify-between gap-4 p-5 text-left"
        >
          <div className="flex items-center gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]"
            >
              <UserCog className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[17px] font-semibold text-[#1C1917]">Edit preferences</p>
              <p className="text-[15px] text-[#57534E]">Diet, allergens &amp; budget</p>
            </div>
          </div>
          <ArrowRight
            className="h-4 w-4 shrink-0 text-[#5E5852] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#C2410C]"
            aria-hidden="true"
          />
        </button>
      </section>

      {/* Recent Orders & Quick Prompts */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <section aria-labelledby="recent-orders-heading" className="min-w-0 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2
              id="recent-orders-heading"
              className="font-display text-2xl font-semibold text-[#1C1917]"
            >
              Recent orders
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1.5 text-base font-semibold text-[#C2410C] hover:text-[#9A3412]"
            >
              View all
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {orders.length === 0 ? (
            <div className="tg-card mt-3.5 flex flex-col items-center px-6 py-12 text-center">
              <span
                aria-hidden="true"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FFF1EB] text-[#C2410C]"
              >
                <Package className="h-6 w-6" />
              </span>
              <p className="mt-3.5 font-display text-xl font-semibold text-[#1C1917]">
                No orders placed yet
              </p>
              <p className="mt-1.5 max-w-md text-base text-[#44403C]">
                Explore menus filtered to your diet or ask Genie to build a meal matching your
                budget and spice preference.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('discover')}
                  className="tg-btn-secondary"
                >
                  Browse restaurants
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('chat')}
                  className="tg-btn-primary"
                >
                  Ask Genie
                </button>
              </div>
            </div>
          ) : (
            <div className="tg-card mt-3.5 divide-y divide-[#E6E0D5] overflow-hidden">
              {orders.slice(0, 5).map((o) => {
                const ds = o.display_status ?? o.status;
                const statusText =
                  o.display_status_label ?? STATUS_LABELS[ds] ?? ds.replace(/_/g, ' ');
                const itemCount = o.items.reduce((sum, item) => sum + item.quantity, 0);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => onOpenOrder(o.id)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#FAF8F4]"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-base font-semibold text-[#1C1917]">
                          {o.restaurant_name}
                        </p>
                        <span className={getOrderStatusClass(ds)}>{statusText}</span>
                      </div>
                      <p className="mt-1 text-[15px] text-[#57534E]">
                        <span className="font-mono text-sm">{o.id}</span>
                        {' · '}
                        <span className="tabular-nums">
                          {itemCount} item{itemCount === 1 ? '' : 's'}
                        </span>
                        {' · '}
                        {new Date(o.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="shrink-0 text-lg font-semibold tabular-nums text-[#1C1917]">
                      {formatINR(o.total)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section aria-labelledby="quick-prompts-heading" className="min-w-0 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2
              id="quick-prompts-heading"
              className="font-display text-2xl font-semibold text-[#1C1917]"
            >
              Quick Genie prompts
            </h2>
            <Sparkles className="h-5 w-5 text-[#C2410C]" aria-hidden="true" />
          </div>
          <div className="mt-3.5 space-y-3">
            {[
              `Find the highest-rated ${user.profile.diet} dish in ${user.profile.city} under ${
                user.profile.budget ? `₹${user.profile.budget}` : '₹350'
              }.`,
              'Order something spicy that arrives within 30 minutes.',
              'Show me quick healthy lunch options matching my diet and allergen preferences.',
            ].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onQuickPrompt(p)}
                className="tg-card-interactive group flex w-full items-center justify-between gap-3 px-5 py-4 text-left text-base leading-relaxed text-[#1C1917]"
              >
                <span className="min-w-0">{p}</span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[#C2410C] transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

interface ProfileViewProps {
  token: string;
  user: User;
  onUserUpdated: (
    user: User,
    meta?: { cart?: CartView; invalidatedConfirmations?: number }
  ) => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function ProfileView({ token, user, onUserUpdated, onNotify }: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.profile.city);
  const [address, setAddress] = useState(user.profile.default_address);
  const [diet, setDiet] = useState<DietType>(user.profile.diet);
  const [allergens, setAllergens] = useState<string[]>(user.profile.allergens);
  const [budget, setBudget] = useState(user.profile.budget ? String(user.profile.budget) : '');
  const [spice, setSpice] = useState(
    user.profile.spice_preference !== null ? String(user.profile.spice_preference) : ''
  );
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [cartWarnings, setCartWarnings] = useState<string[]>([]);
  const [invalidatedCount, setInvalidatedCount] = useState(0);

  useEffect(() => {
    setName(user.name);
    setCity(user.profile.city);
    setAddress(user.profile.default_address);
    setDiet(user.profile.diet);
    setAllergens(user.profile.allergens);
    setBudget(user.profile.budget ? String(user.profile.budget) : '');
    setSpice(user.profile.spice_preference !== null ? String(user.profile.spice_preference) : '');
  }, [user]);

  const toggleAllergen = (a: string) => {
    setSaveSuccess(null);
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    if (!name.trim()) {
      setSaveError('Please enter your name.');
      return;
    }
    if (!address.trim()) {
      setSaveError('Please enter a default delivery address.');
      return;
    }
    if (budget && (!Number.isFinite(Number(budget)) || Number(budget) < 50)) {
      setSaveError('Budget cap must be at least ₹50 (or leave blank).');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{
        user: User;
        cart?: CartView;
        invalidated_confirmations?: number;
        profile_change_warnings?: string[];
      }>('/api/profile', {
        method: 'PUT',
        token,
        body: JSON.stringify({
          name: name.trim(),
          city,
          default_address: address.trim(),
          diet,
          allergens,
          budget: budget ? Number(budget) : null,
          spice_preference: spice ? Number(spice) : null,
        }),
      });
      const warnings = res.profile_change_warnings ?? res.cart?.validation_issues ?? [];
      const invalidated = res.invalidated_confirmations ?? 0;
      setCartWarnings(warnings);
      setInvalidatedCount(invalidated);
      onUserUpdated(res.user, { cart: res.cart, invalidatedConfirmations: invalidated });
      const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (warnings.length > 0) {
        onNotify(
          `Profile saved — ${warnings.length} item check(s) in your bag require attention.`,
          'error'
        );
      } else if (invalidated > 0) {
        setSaveSuccess(
          `Preferences saved at ${timeLabel}. Previous order preview was cleared for revalidation.`
        );
        onNotify('Profile saved. Previous order preview was cleared for revalidation.');
      } else {
        setSaveSuccess(`Preferences saved at ${timeLabel}.`);
        onNotify('Dietary, allergen, and delivery preferences updated.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save profile.';
      setSaveError(msg);
      onNotify(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="tg-page">
      <div className="tg-page-header">
        <p className="tg-kicker">Preferences &amp; Guardrails</p>
        <h1 className="tg-title">Profile</h1>
        <p className="mt-1.5 max-w-5xl text-base leading-relaxed text-[#44403C]">
          Changes apply immediately to search results, menu restrictions, cart validation, Genie
          Chat, and remote <span className="font-mono text-[15px]">/mcp</span> calls. Dataset labels are
          not independently restaurant-confirmed — always confirm allergies directly with the
          restaurant.
        </p>
      </div>

      {saveError && (
        <div role="alert" className="tg-notice-danger mt-5 flex items-start gap-2 p-4">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
          <span>{saveError}</span>
        </div>
      )}

      {saveSuccess && (
        <div
          role="status"
          aria-live="polite"
          className="tg-notice-safe mt-5 flex items-start gap-2 p-4"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {(cartWarnings.length > 0 || invalidatedCount > 0) && (
        <div role="alert" className="tg-notice-danger mt-5 p-4">
          <p className="font-semibold">
            {cartWarnings.length > 0
              ? 'Your bag has been revalidated against your updated preferences'
              : 'Previous order preview invalidated'}
          </p>
          {invalidatedCount > 0 && (
            <p className="mt-1">
              {invalidatedCount} active order preview(s) were invalidated. Generate a fresh preview
              before placing an order.
            </p>
          )}
          {cartWarnings.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {cartWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <form
          onSubmit={handleSave}
          noValidate
          className="tg-card space-y-7 p-5 sm:p-7 lg:col-span-8"
        >
          {/* Section 1: Personal & Delivery */}
          <div className="space-y-4">
            <div className="border-b border-[#E6E0D5] pb-2.5">
              <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                Personal &amp; delivery
              </h2>
              <p className="mt-0.5 text-[15px] text-[#57534E]">
                Used to calculate delivery distance, fees, and ETA estimates.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="profile-name" className="tg-label">
                  Name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => {
                    setSaveSuccess(null);
                    setName(e.target.value);
                  }}
                  className="tg-input mt-1.5 bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="profile-city" className="tg-label">
                  City
                </label>
                <SelectMenu
                  id="profile-city"
                  ariaLabel="City"
                  value={city}
                  onChange={(val) => {
                    setSaveSuccess(null);
                    setCity(val);
                  }}
                  searchable
                  searchPlaceholder="Search city…"
                  className="mt-1.5"
                  buttonClassName="bg-[#FAF8F4]"
                  options={ALL_CITIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
            </div>

            <div>
              <label htmlFor="profile-address" className="tg-label">
                Default delivery address
              </label>
              <input
                id="profile-address"
                type="text"
                required
                autoComplete="street-address"
                value={address}
                onChange={(e) => {
                  setSaveSuccess(null);
                  setAddress(e.target.value);
                }}
                className="tg-input mt-1.5 bg-[#FAF8F4]"
              />
            </div>
          </div>

          {/* Section 2: Dietary & Budget Guardrails */}
          <div className="space-y-4">
            <div className="border-b border-[#E6E0D5] pb-2.5">
              <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                Dietary &amp; budget guardrails
              </h2>
              <p className="mt-0.5 text-[15px] text-[#57534E]">
                Enforced server-side across Discover, Genie Chat, and order preview.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="profile-diet" className="tg-label">
                  Diet preference
                </label>
                <SelectMenu
                  id="profile-diet"
                  ariaLabel="Diet preference"
                  value={diet}
                  onChange={(val) => {
                    setSaveSuccess(null);
                    setDiet(val as DietType);
                  }}
                  className="mt-1.5"
                  buttonClassName="bg-[#FAF8F4]"
                  options={[
                    { value: 'veg', label: 'Vegetarian' },
                    { value: 'jain', label: 'Jain' },
                    { value: 'eggetarian', label: 'Eggetarian' },
                    { value: 'nonveg', label: 'Non-Vegetarian' },
                  ]}
                />
              </div>
              <div>
                <label htmlFor="profile-budget" className="tg-label">
                  Budget cap (₹)
                </label>
                <input
                  id="profile-budget"
                  type="number"
                  min={50}
                  value={budget}
                  onChange={(e) => {
                    setSaveSuccess(null);
                    setBudget(e.target.value);
                  }}
                  placeholder="Optional"
                  aria-describedby="profile-budget-help"
                  className="tg-input mt-1.5 bg-[#FAF8F4] tabular-nums"
                />
                <p id="profile-budget-help" className="tg-caption mt-1.5">
                  Total payable cap incl. GST &amp; fees.
                </p>
              </div>
              <div>
                <label htmlFor="profile-spice" className="tg-label">
                  Spice level (0–5)
                </label>
                <SelectMenu
                  id="profile-spice"
                  ariaLabel="Spice level"
                  value={spice}
                  onChange={(val) => {
                    setSaveSuccess(null);
                    setSpice(val);
                  }}
                  className="mt-1.5"
                  buttonClassName="bg-[#FAF8F4]"
                  options={[
                    { value: '', label: 'No preference' },
                    { value: '0', label: '0 — Sweet / None' },
                    { value: '1', label: '1 — Mild' },
                    { value: '2', label: '2 — Medium-mild' },
                    { value: '3', label: '3 — Medium-spicy' },
                    { value: '4', label: '4 — Spicy' },
                    { value: '5', label: '5 — Fiery' },
                  ]}
                />
              </div>
            </div>
          </div>

          {/* Section 3: Allergen Exclusions */}
          <fieldset>
            <div className="border-b border-[#E6E0D5] pb-2.5">
              <legend className="font-display text-2xl font-semibold text-[#1C1917]">
                Excluded allergens
              </legend>
              <p className="tg-caption mt-0.5">
                Selected allergens exclude explicitly matching dishes from search and block cart
                additions. Missing metadata stays marked unverified.
              </p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {ALL_ALLERGENS.map((a) => (
                <label
                  key={a}
                  className={`flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-md border px-3.5 py-2.5 text-[15px] font-semibold transition-colors ${
                    allergens.includes(a)
                      ? 'border-[#C2410C] bg-[#FFF1EB] text-[#9A3412]'
                      : 'border-[#D6CFC2] bg-[#FAF8F4] text-[#44403C] hover:border-[#1C1917]/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={allergens.includes(a)}
                    onChange={() => toggleAllergen(a)}
                    className="h-4 w-4 accent-[#C2410C]"
                  />
                  {formatAllergenLabel(a)}
                </label>
              ))}
            </div>
          </fieldset>

          <button type="submit" disabled={saving} className="tg-btn-primary w-full py-3">
            {saving ? 'Saving preferences…' : 'Save preferences'}
          </button>
        </form>

        <aside className="tg-card p-5 sm:p-6 lg:sticky lg:top-24 lg:col-span-4">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F0FDF4] text-[#15803D]"
            >
              <ShieldCheck className="h-5 w-5" />
            </span>
            <p className="text-[15px] font-bold uppercase tracking-[0.08em] text-[#44403C]">
              Active Safety Profile
            </p>
          </div>
          <h2 className="mt-3 font-display text-2xl font-semibold text-[#1C1917]">
            {user.name}
          </h2>
          <dl className="mt-4 space-y-3 border-t border-[#E6E0D5] pt-4 text-[15px]">
            <div className="flex justify-between gap-3">
              <dt className="text-[#57534E]">City</dt>
              <dd className="text-right font-semibold text-[#1C1917]">{user.profile.city}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[#57534E]">Diet</dt>
              <dd className="text-right">
                <span className="tg-status-safe uppercase">{user.profile.diet}</span>
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[#57534E]">Budget cap</dt>
              <dd className="text-right font-semibold tabular-nums text-[#1C1917]">
                {user.profile.budget ? formatINR(user.profile.budget) : 'No cap'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[#57534E]">Spice preference</dt>
              <dd className="text-right font-semibold tabular-nums text-[#1C1917]">
                {user.profile.spice_preference !== null
                  ? `${user.profile.spice_preference}/5`
                  : 'No preference'}
              </dd>
            </div>
            <div className="border-t border-[#E6E0D5] pt-3">
              <dt className="text-[#57534E]">Excluded allergens</dt>
              <dd className="mt-1 font-medium leading-relaxed text-[#1C1917]">
                {user.profile.allergens.length > 0
                  ? user.profile.allergens.map(formatAllergenLabel).join(', ')
                  : 'None selected'}
              </dd>
            </div>
            <div className="border-t border-[#E6E0D5] pt-3">
              <dt className="text-[#57534E]">Default delivery address</dt>
              <dd className="mt-1 break-words font-medium leading-relaxed text-[#1C1917]">
                {user.profile.default_address}
              </dd>
            </div>
          </dl>
          <p className="tg-notice-warn mt-4">
            Updating your preferences immediately revalidates your active bag and clears outdated
            order previews.
          </p>
        </aside>
      </div>
    </div>
  );
}
