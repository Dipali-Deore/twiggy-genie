import { useState, type FormEvent } from 'react';
import { ALL_ALLERGENS, ALL_CITIES, apiFetch, formatAllergenLabel } from '../lib/api';
import type { DietType, User } from '../types';

interface AuthViewProps {
  onAuthenticated: (token: string, user: User) => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function AuthView({ onAuthenticated, onNotify }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'eval'>('login');
  const [busy, setBusy] = useState(false);

  // Login / Signup
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Profile prefs (signup & eval)
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState('350');

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(res.token, res.user);
      onNotify(`Welcome back, ${res.user.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to sign in.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          city,
          diet,
          allergens,
          budget: budget ? Number(budget) : null,
        }),
      });
      onAuthenticated(res.token, res.user);
      onNotify('Account created with your dietary preferences saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create account.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEvalCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/eval/token', {
        method: 'POST',
        body: JSON.stringify({
          city,
          diet,
          allergens,
          budget: budget ? Number(budget) : null,
        }),
      });
      onAuthenticated(res.token, res.user);
      onNotify('Created fresh evaluation profile via POST /api/eval/token.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not issue evaluation token.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-12 sm:px-6 lg:py-16">
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C2410C]">
          Account & Safety Profile
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917]">
          {mode === 'login'
            ? 'Sign in to Twiggy Genie'
            : mode === 'signup'
            ? 'Create your account'
            : 'Launch evaluation profile'}
        </h1>
        <p className="mt-2 text-sm text-[#57534E]">
          Session tokens are saved in this browser tab&apos;s session storage for isolated cart,
          order, and MCP access.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="mt-8 flex border-b border-[#E6E0D5]">
        {(
          [
            { key: 'login', label: 'Sign in' },
            { key: 'signup', label: 'Create account' },
            { key: 'eval', label: 'Quick eval profile' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setMode(tab.key)}
            className={`flex-1 border-b-2 pb-3 text-sm font-medium transition-colors ${
              mode === tab.key
                ? 'border-[#C2410C] text-[#1C1917]'
                : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mt-6 rounded-md border border-[#E6E0D5] bg-white p-6">
        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#57534E]">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E]">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-[#1C1917] py-3 text-sm font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50"
            >
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <p className="text-center text-xs text-[#78716C]">
              Testing right away? Switch to{' '}
              <button
                type="button"
                onClick={() => setMode('eval')}
                className="font-medium text-[#C2410C] underline underline-offset-2"
              >
                Quick eval profile
              </button>
              .
            </p>
          </form>
        )}

        {(mode === 'signup' || mode === 'eval') && (
          <form
            onSubmit={mode === 'signup' ? handleSignup : handleEvalCreate}
            className="space-y-4"
          >
            {mode === 'eval' && (
              <p className="rounded-md bg-[#F2EFE9] px-3.5 py-2.5 text-xs text-[#57534E]">
                Calls the live <span className="font-mono">POST /api/eval/token</span> endpoint
                to create an isolated user, store these dietary rules, and issue a real Bearer
                JWT usable on <span className="font-mono">/mcp</span>.
              </p>
            )}

            {mode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#57534E]">Full name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#57534E]">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="aarav@example.com"
                      className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E]">Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 8 characters"
                      className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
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
              <div>
                <label className="block text-xs font-medium text-[#57534E]">Diet</label>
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
                <label className="block text-xs font-medium text-[#57534E]">Budget (₹)</label>
                <input
                  type="number"
                  min={50}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="350"
                  className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2.5 text-sm tabular-nums focus:border-[#1C1917] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E]">
                Allergens to block automatically
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ALL_ALLERGENS.map((a) => (
                  <label
                    key={a}
                    className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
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
              disabled={busy}
              className="w-full rounded-md bg-[#C2410C] py-3 text-sm font-semibold text-white hover:bg-[#9A3412] disabled:opacity-50"
            >
              {busy
                ? 'Creating profile…'
                : mode === 'signup'
                ? 'Create account'
                : 'Start with Evaluation Profile'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
