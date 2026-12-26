import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { SafeFoodImage } from '../components/SafeFoodImage';
import { ALL_ALLERGENS, ALL_CITIES, HERO_IMAGE, apiFetch, formatAllergenLabel } from '../lib/api';
import type { DietType, User } from '../types';

interface AuthViewProps {
  onAuthenticated: (token: string, user: User) => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function AuthView({ onAuthenticated, onNotify }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'eval'>('login');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const handleSwitchMode = (next: 'login' | 'signup' | 'eval') => {
    setMode(next);
    setErrorMsg(null);
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(res.token, res.user);
      onNotify(`Welcome back, ${res.user.name}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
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
      const msg = err instanceof Error ? err.message : 'Unable to create account.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEvalCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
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
      const msg = err instanceof Error ? err.message : 'Could not issue evaluation token.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tg-page">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10 xl:gap-12 2xl:gap-16">
        {/* Left editorial context panel (desktop) */}
        <aside className="hidden lg:col-span-6 lg:block">
          <div className="tg-card overflow-hidden">
            <SafeFoodImage
              src={HERO_IMAGE}
              alt="Twiggy Genie dining spread"
              fallbackLabel="Twiggy Genie"
              aspectClass="aspect-[16/10] lg:aspect-[16/10] xl:min-h-[400px]"
              className="border-b border-[#E6E0D5]"
            />
            <div className="p-6 xl:p-7">
              <p className="tg-kicker">Account &amp; Safety Profile</p>
              <h2 className="mt-2 font-display text-2xl font-semibold text-[#1C1917] xl:text-[1.75rem]">
                Personalized dining rules enforced everywhere
              </h2>
              <ul className="mt-4 space-y-3 text-[15px] text-[#57534E]">
                <li className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" aria-hidden="true" />
                  <span>Dietary &amp; allergen rules applied across Discover, Cart, Chat, and MCP.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#C2410C]" aria-hidden="true" />
                  <span>Isolated session storage keeps your bag, orders, and previews private.</span>
                </li>
              </ul>
            </div>
          </div>
        </aside>

        {/* Right authentication card */}
        <div className="min-w-0 lg:col-span-6">
          <div>
            <p className="tg-kicker lg:hidden">Account &amp; Safety Profile</p>
            <h1 className="tg-title mt-1.5 lg:mt-0">
              {mode === 'login'
                ? 'Sign in to Twiggy Genie'
                : mode === 'signup'
                ? 'Create your account'
                : 'Launch evaluation profile'}
            </h1>
            <p className="mt-2 text-[15px] text-[#57534E]">
              Session tokens are saved in this browser tab&apos;s session storage for isolated cart,
              order, and MCP access.
            </p>
          </div>

          {/* Mode Switcher */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-6 flex w-full min-w-0 border-b border-[#E6E0D5]"
          >
            {(
              [
                { key: 'login', label: 'Sign in' },
                { key: 'signup', label: 'Sign up' },
                { key: 'eval', label: 'Eval profile' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                role="tab"
                type="button"
                aria-selected={mode === tab.key}
                onClick={() => handleSwitchMode(tab.key)}
                className={`min-h-[46px] flex-1 whitespace-nowrap border-b-2 px-2 pb-2.5 text-[15px] font-medium transition-colors duration-150 ${
                  mode === tab.key
                    ? 'border-[#C2410C] text-[#1C1917]'
                    : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="tg-card mt-6 p-4 sm:p-6 lg:p-8">
            {errorMsg && (
              <div role="alert" className="tg-notice-danger mb-4 flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <span className="min-w-0 break-words">{errorMsg}</span>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="auth-login-email" className="block text-sm font-medium text-[#57534E]">
                    Email
                  </label>
                  <input
                    id="auth-login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="tg-input mt-1.5 bg-[#FAF8F4]"
                  />
                </div>
                <div>
                  <label htmlFor="auth-login-password" className="block text-sm font-medium text-[#57534E]">
                    Password
                  </label>
                  <input
                    id="auth-login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="tg-input mt-1.5 bg-[#FAF8F4]"
                  />
                </div>
                <button type="submit" disabled={busy} className="tg-btn-dark w-full py-3">
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
                <p className="text-center text-sm text-[#78716C]">
                  Testing right away? Switch to{' '}
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('eval')}
                    className="font-medium text-[#C2410C] underline underline-offset-2"
                  >
                    Eval profile
                  </button>
                  .
                </p>
              </form>
            )}

            {(mode === 'signup' || mode === 'eval') && (
              <form
                onSubmit={mode === 'signup' ? handleSignup : handleEvalCreate}
                className="space-y-5"
              >
                {mode === 'eval' && (
                  <p className="rounded-md bg-[#F2EFE9] px-4 py-3 text-sm leading-relaxed text-[#57534E]">
                    Calls the live <span className="font-mono text-[13px]">POST /api/eval/token</span> endpoint
                    to create an isolated user, store these dietary rules, and issue a real Bearer
                    JWT usable on <span className="font-mono text-[13px]">/mcp</span>.
                  </p>
                )}

                {mode === 'signup' && (
                  <>
                    <div>
                      <label htmlFor="auth-signup-name" className="block text-sm font-medium text-[#57534E]">
                        Full name
                      </label>
                      <input
                        id="auth-signup-name"
                        type="text"
                        required
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="tg-input mt-1 bg-[#FAF8F4]"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="auth-signup-email" className="block text-sm font-medium text-[#57534E]">
                          Email
                        </label>
                        <input
                          id="auth-signup-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="aarav@example.com"
                          className="tg-input mt-1.5 bg-[#FAF8F4]"
                        />
                      </div>
                      <div>
                        <label htmlFor="auth-signup-password" className="block text-sm font-medium text-[#57534E]">
                          Password
                        </label>
                        <input
                          id="auth-signup-password"
                          type="password"
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Min 8 characters"
                          className="tg-input mt-1 bg-[#FAF8F4]"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="auth-pref-city" className="block text-sm font-medium text-[#57534E]">
                      City
                    </label>
                    <select
                      id="auth-pref-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="tg-input mt-1.5 bg-[#FAF8F4]"
                    >
                      {ALL_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="auth-pref-diet" className="block text-sm font-medium text-[#57534E]">
                      Diet
                    </label>
                    <select
                      id="auth-pref-diet"
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as DietType)}
                      className="tg-input mt-1.5 bg-[#FAF8F4]"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Vegetarian</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="auth-pref-budget" className="block text-sm font-medium text-[#57534E]">
                      Budget (₹)
                    </label>
                    <input
                      id="auth-pref-budget"
                      type="number"
                      min={50}
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      placeholder="350"
                      className="tg-input mt-1.5 bg-[#FAF8F4] tabular-nums"
                    />
                  </div>
                </div>

                <fieldset>
                  <legend className="block text-sm font-medium text-[#57534E]">
                    Allergens to exclude automatically
                  </legend>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                    {ALL_ALLERGENS.map((a) => (
                      <label
                        key={a}
                        className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3.5 py-2 text-sm font-medium transition-colors duration-150 ${
                          allergens.includes(a)
                            ? 'border-[#C2410C] bg-[#FFF1EB] text-[#9A3412]'
                            : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#57534E] hover:border-[#1C1917]/40'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={allergens.includes(a)}
                          onChange={() => toggleAllergen(a)}
                          className="h-4 w-4 shrink-0 accent-[#C2410C]"
                        />
                        <span className="truncate">{formatAllergenLabel(a)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <button type="submit" disabled={busy} className="tg-btn-primary w-full py-3">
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
      </div>
    </div>
  );
}
