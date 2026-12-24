import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, MessageSquare, ShieldCheck } from 'lucide-react';
import {
  ALL_ALLERGENS,
  ALL_CITIES,
  apiFetch,
  formatAllergenLabel,
  formatINR,
} from '../lib/api';
import type { DietType, OrderRecord, User, ViewRoute } from '../types';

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
  const totalSpent = orders
    .filter((o) => o.status !== 'CANCELLED')
    .reduce((sum, o) => sum + o.total, 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E0D5] pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C2410C]">
            Dashboard
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917]">
            Welcome, {user.name}
          </h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-[#57534E]">
            <ShieldCheck className="h-4 w-4 text-[#15803D]" />
            {user.profile.city} · {user.profile.diet.toUpperCase()}
            {user.profile.allergens.length > 0
              ? ` · Blocking ${user.profile.allergens.map(formatAllergenLabel).join(', ')}`
              : ' · No allergen blocks'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('chat')}
          className="inline-flex items-center gap-2 rounded-md bg-[#C2410C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#9A3412]"
        >
          <MessageSquare className="h-4 w-4" />
          Open Genie Chat
        </button>
      </div>

      {/* Metrics */}
      <div className="mt-8 grid gap-6 sm:grid-cols-3">
        <div className="rounded-md border border-[#E6E0D5] bg-white p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-[#78716C]">
            Active orders
          </p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#1C1917]">
            {activeOrders.length}
          </p>
        </div>
        <div className="rounded-md border border-[#E6E0D5] bg-white p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-[#78716C]">
            Completed spend
          </p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#1C1917]">
            {formatINR(totalSpent)}
          </p>
        </div>
        <div className="rounded-md border border-[#E6E0D5] bg-white p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-[#78716C]">
            Saved budget target
          </p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#1C1917]">
            {user.profile.budget ? formatINR(user.profile.budget) : '—'}
          </p>
        </div>
      </div>

      {/* Active orders & quick prompts */}
      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <div>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">Recent orders</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-[#C2410C] hover:text-[#9A3412]"
            >
              View all
            </button>
          </div>
          {orders.length === 0 ? (
            <div className="mt-3 rounded-md border border-[#E6E0D5] bg-white p-6 text-sm text-[#78716C]">
              No orders placed yet.
            </div>
          ) : (
            <div className="mt-3 divide-y divide-[#E6E0D5] rounded-md border border-[#E6E0D5] bg-white">
              {orders.slice(0, 4).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onOpenOrder(o.id)}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-[#FAF8F4]"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#1C1917]">{o.restaurant_name}</p>
                    <p className="text-xs text-[#57534E]">
                      <span className="font-mono">{o.id}</span> · {o.status.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-[#1C1917]">
                    {formatINR(o.total)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <h2 className="font-display text-xl font-semibold text-[#1C1917]">
            Quick Genie prompts
          </h2>
          <div className="mt-3 space-y-2.5">
            {[
              `Find the highest-rated ${user.profile.diet} dish in ${user.profile.city} under ${
                user.profile.budget ? `₹${user.profile.budget}` : '₹350'
              }.`,
              `Order something spicy that arrives within 30 minutes.`,
              `Show me quick healthy lunch options safe for my profile.`,
            ].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onQuickPrompt(p)}
                className="flex w-full items-center justify-between gap-3 rounded-md border border-[#E6E0D5] bg-white px-4 py-3.5 text-left text-sm text-[#1C1917] hover:border-[#C2410C]"
              >
                <span>{p}</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#C2410C]" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface ProfileViewProps {
  token: string;
  user: User;
  onUserUpdated: (user: User) => void;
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
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ user: User }>('/api/profile', {
        method: 'PUT',
        token,
        body: JSON.stringify({
          name,
          city,
          default_address: address,
          diet,
          allergens,
          budget: budget ? Number(budget) : null,
          spice_preference: spice ? Number(spice) : null,
        }),
      });
      onUserUpdated(res.user);
      onNotify('Safety profile and delivery address updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C2410C]">
        Preferences & Guardrails
      </p>
      <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917]">Profile</h1>
      <p className="mt-1 text-sm text-[#57534E]">
        Changes apply immediately to search results, menu restrictions, cart validation, Genie
        Chat, and remote <span className="font-mono text-xs">/mcp</span> calls.
      </p>

      <form
        onSubmit={handleSave}
        className="mt-6 space-y-5 rounded-md border border-[#E6E0D5] bg-white p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">City</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
            >
              {ALL_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#57534E]">
            Default delivery address
          </label>
          <input
            type="text"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Diet preference</label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as DietType)}
              className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-Vegetarian</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Budget cap (₹)</label>
            <input
              type="number"
              min={50}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="Optional"
              className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm tabular-nums focus:border-[#1C1917] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E]">Spice level (0–5)</label>
            <select
              value={spice}
              onChange={(e) => setSpice(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
            >
              <option value="">No preference</option>
              <option value="0">0 — Sweet / None</option>
              <option value="1">1 — Mild</option>
              <option value="2">2 — Medium-mild</option>
              <option value="3">3 — Medium-spicy</option>
              <option value="4">4 — Spicy</option>
              <option value="5">5 — Fiery</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#57534E]">
            Excluded allergens
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ALL_ALLERGENS.map((a) => (
              <label
                key={a}
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${
                  allergens.includes(a)
                    ? 'border-[#C2410C] bg-[#FFF1EB] text-[#9A3412]'
                    : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#57534E]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={allergens.includes(a)}
                  onChange={() => toggleAllergen(a)}
                  className="h-3.5 w-3.5 accent-[#C2410C]"
                />
                {formatAllergenLabel(a)}
              </label>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-md bg-[#C2410C] py-3 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save preferences'}
        </button>
      </form>
    </div>
  );
}
