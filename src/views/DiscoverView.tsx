import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
} from 'lucide-react';
import { SafeFoodImage } from '../components/SafeFoodImage';
import { SelectMenu } from '../components/SelectMenu';
import {
  ALL_CITIES,
  ALL_CUISINES,
  apiFetch,
  formatAllergenDisclaimer,
  formatAllergenLabel,
  formatINR,
  getCuisineImage,
} from '../lib/api';
import type { ChatRestaurantCard, MenuDish, RestaurantSummary, User } from '../types';

interface DiscoverViewProps {
  token: string | null;
  user: User | null;
  initialCuisine?: string;
  initialCity?: string;
  initialSearch?: string;
  navSeq?: number;
  selectedRestaurantId: string | null;
  onSelectRestaurant: (id: string | null) => void;
  onAddToCart: (dishId: string, restaurantId: string, dishName: string) => Promise<void>;
  onRequireAuth: () => void;
}

function formatPriceRange(
  r: Pick<RestaurantSummary, 'min_dish_price' | 'max_dish_price' | 'price_band'>
): string {
  if (r.min_dish_price > 0 && r.max_dish_price > 0) {
    return `${formatINR(r.min_dish_price)}–${formatINR(r.max_dish_price)}`;
  }
  return '₹'.repeat(Math.max(1, Math.min(4, r.price_band || 1)));
}

function formatCardAllergenStatus(
  r: Pick<RestaurantSummary, 'cross_contact_status' | 'unverified_dish_count'>,
  user: User | null
): { label: string; tone: 'danger' | 'warn' | 'muted' } {
  const excludesEgg = Boolean(
    user?.profile.allergens.some((a) => a.trim().toLowerCase() === 'egg')
  );
  const hasAllergens = Boolean(user && user.profile.allergens.length > 0);
  const hasRisk = r.cross_contact_status === 'risk_detected';

  if (excludesEgg) {
    return hasRisk
      ? { label: 'Kitchen cross-contact risk · Egg status unverified', tone: 'danger' }
      : { label: 'Egg status unverified · confirm with restaurant', tone: 'warn' };
  }
  if (hasAllergens) {
    return hasRisk
      ? { label: 'Kitchen cross-contact risk · Allergen status unverified', tone: 'danger' }
      : { label: 'Allergen not listed, status unverified', tone: 'warn' };
  }
  return hasRisk
    ? { label: 'Kitchen cross-contact risk · Dataset unverified', tone: 'danger' }
    : { label: 'Allergen labels unverified (dataset)', tone: 'muted' };
}

export function DiscoverView({
  token,
  user,
  initialCuisine = 'All',
  initialCity,
  initialSearch = '',
  navSeq = 0,
  selectedRestaurantId,
  onSelectRestaurant,
  onAddToCart,
  onRequireAuth,
}: DiscoverViewProps) {
  // List state
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<ChatRestaurantCard[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(true);

  const [search, setSearch] = useState(initialSearch);
  const [city, setCity] = useState(initialCity ?? user?.profile.city ?? 'All');
  const [cuisine, setCuisine] = useState(initialCuisine);
  const [openOnly, setOpenOnly] = useState(false);
  const [maxEta, setMaxEta] = useState('');
  const [minRating, setMinRating] = useState('');
  const [maxPriceBand, setMaxPriceBand] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  // Menu detail state
  const [restaurant, setRestaurant] = useState<RestaurantSummary | null>(null);
  const [dishes, setDishes] = useState<MenuDish[]>([]);
  const [filteredDietCount, setFilteredDietCount] = useState(0);
  const [filteredAllergenCount, setFilteredAllergenCount] = useState(0);
  const [crossContactWarning, setCrossContactWarning] = useState<string | null>(null);
  const [allergenWarning, setAllergenWarning] = useState<string | null>(null);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [menuQuery, setMenuQuery] = useState('');
  const [menuMaxPrice, setMenuMaxPrice] = useState('');
  const [menuMinSpice, setMenuMinSpice] = useState('');
  const [hideBlocked, setHideBlocked] = useState(false);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [menuReloadTick, setMenuReloadTick] = useState(0);

  useEffect(() => {
    setCuisine(initialCuisine);
  }, [initialCuisine]);

  useEffect(() => {
    if (navSeq === 0) return;
    setSearch(initialSearch);
    setCity(initialCity ?? user?.profile.city ?? 'All');
    setCuisine(initialCuisine);
  }, [navSeq, initialSearch, initialCity, initialCuisine, user?.profile.city]);

  useEffect(() => {
    if (selectedRestaurantId) return;
    let cancelled = false;
    const load = async () => {
      setLoadingList(true);
      setListError(null);
      try {
        const params = new URLSearchParams();
        if (city && city !== 'All') params.set('city', city);
        if (cuisine && cuisine !== 'All') params.set('cuisine', cuisine);
        if (search.trim()) params.set('q', search.trim());
        if (openOnly) params.set('open_only', 'true');
        if (maxEta) params.set('max_eta', maxEta);
        if (minRating) params.set('min_rating', minRating);
        if (maxPriceBand) params.set('max_price_band', maxPriceBand);

        const data = await apiFetch<{ total: number; restaurants: RestaurantSummary[] }>(
          `/api/restaurants?${params.toString()}`,
          { token }
        );
        if (!cancelled) {
          setRestaurants(data.restaurants);
        }
      } catch (err) {
        if (!cancelled) {
          setRestaurants([]);
          setListError(
            err instanceof Error
              ? err.message
              : 'Unable to load restaurants right now. Please try again.'
          );
        }
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, city, cuisine, search, openOnly, maxEta, minRating, maxPriceBand, selectedRestaurantId, reloadTick]);

  // Fetch personalized dish & restaurant recommendations for Discover
  useEffect(() => {
    if (selectedRestaurantId) return;
    let cancelled = false;
    const loadRecs = async () => {
      setLoadingRecs(true);
      try {
        const params = new URLSearchParams();
        if (city && city !== 'All') params.set('city', city);
        if (cuisine && cuisine !== 'All') params.set('cuisine', cuisine);
        if (search.trim()) params.set('query', search.trim());
        if (openOnly) params.set('open_only', 'true');
        if (maxEta) params.set('max_eta', maxEta);
        if (minRating) params.set('min_rating', minRating);
        if (maxPriceBand) params.set('max_price_band', maxPriceBand);
        params.set('limit', '3');

        const data = await apiFetch<{ recommendations?: ChatRestaurantCard[] }>(
          `/api/recommendations?${params.toString()}`,
          { token }
        );
        if (!cancelled) {
          setRecommendations(
            Array.isArray(data.recommendations)
              ? data.recommendations.filter((rec) => rec.top_recommended_dish)
              : []
          );
        }
      } catch {
        if (!cancelled) setRecommendations([]);
      } finally {
        if (!cancelled) setLoadingRecs(false);
      }
    };
    void loadRecs();
    return () => {
      cancelled = true;
    };
  }, [token, city, cuisine, search, openOnly, maxEta, minRating, maxPriceBand, selectedRestaurantId, reloadTick]);

  useEffect(() => {
    if (!selectedRestaurantId) return;
    let cancelled = false;
    const loadMenu = async () => {
      setLoadingMenu(true);
      setMenuError(null);
      try {
        const params = new URLSearchParams();
        params.set('include_incompatible', hideBlocked ? 'false' : 'true');
        if (menuQuery.trim()) params.set('q', menuQuery.trim());
        if (menuMaxPrice) params.set('max_price', menuMaxPrice);
        if (menuMinSpice) params.set('min_spice', menuMinSpice);

        const data = await apiFetch<{
          restaurant: RestaurantSummary;
          dishes: MenuDish[];
          filtered_out_diet: number;
          filtered_out_allergen: number;
          cross_contact_warning?: string | null;
          allergen_verification_warning?: string | null;
        }>(`/api/restaurants/${selectedRestaurantId}/menu?${params.toString()}`, { token });
        if (!cancelled) {
          setRestaurant(data.restaurant);
          setDishes(data.dishes);
          setFilteredDietCount(data.filtered_out_diet);
          setFilteredAllergenCount(data.filtered_out_allergen);
          setCrossContactWarning(data.cross_contact_warning ?? null);
          setAllergenWarning(data.allergen_verification_warning ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setRestaurant(null);
          setDishes([]);
          setCrossContactWarning(null);
          setAllergenWarning(null);
          setMenuError(
            err instanceof Error ? err.message : 'Unable to load this restaurant menu.'
          );
        }
      } finally {
        if (!cancelled) setLoadingMenu(false);
      }
    };
    void loadMenu();
    return () => {
      cancelled = true;
    };
  }, [selectedRestaurantId, token, menuQuery, menuMaxPrice, menuMinSpice, hideBlocked, menuReloadTick]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      (city && city !== 'All') ||
      (cuisine && cuisine !== 'All') ||
      openOnly ||
      maxEta ||
      minRating ||
      maxPriceBand
  );

  const clearFilters = useCallback(() => {
    setSearch('');
    setCity('All');
    setCuisine('All');
    setOpenOnly(false);
    setMaxEta('');
    setMinRating('');
    setMaxPriceBand('');
  }, []);

  if (selectedRestaurantId) {
    return (
      <div className="tg-page">
        <button
          type="button"
          onClick={() => onSelectRestaurant(null)}
          className="tg-btn-ghost px-0"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to restaurants
        </button>

        {loadingMenu && !restaurant ? (
          <div className="mt-6 space-y-6" role="status" aria-live="polite">
            <span className="sr-only">Loading restaurant menu…</span>
            <div className="grid grid-cols-1 gap-6 border-b border-[#E6E0D5] pb-8 lg:grid-cols-12 lg:gap-8">
              <div className="aspect-[16/10] animate-pulse rounded-lg bg-[#E6E0D5]/70 lg:col-span-5" />
              <div className="space-y-3 py-2 lg:col-span-7">
                <div className="h-3 w-40 animate-pulse rounded bg-[#E6E0D5]" />
                <div className="h-9 w-2/3 animate-pulse rounded bg-[#E6E0D5]" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-[#E6E0D5]/80" />
                <div className="h-16 w-full animate-pulse rounded bg-[#E6E0D5]/60" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-40 animate-pulse rounded-lg border border-[#E6E0D5] bg-white"
                />
              ))}
            </div>
          </div>
        ) : menuError ? (
          <div role="alert" className="tg-notice-danger mt-6 p-8 text-center">
            <AlertCircle className="mx-auto h-6 w-6 text-[#B91C1C]" aria-hidden="true" />
            <h2 className="mt-2 font-display text-xl font-semibold text-[#1C1917]">
              Could not load menu
            </h2>
            <p className="mt-1 text-sm text-[#991B1B]">{menuError}</p>
            <button
              type="button"
              onClick={() => setMenuReloadTick((n) => n + 1)}
              className="tg-btn-secondary mt-4"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
          </div>
        ) : !restaurant ? (
          <div className="py-20 text-center text-sm text-[#78716C]">Restaurant not found.</div>
        ) : (
          <>
            {/* Restaurant Hero */}
            <div className="mt-5 grid grid-cols-1 items-stretch gap-6 border-b border-[#E6E0D5] pb-8 lg:grid-cols-12 lg:gap-8">
              <div className="min-w-0 lg:col-span-5">
                <SafeFoodImage
                  src={getCuisineImage(restaurant.cuisine)}
                  alt={restaurant.name}
                  fallbackLabel={restaurant.name}
                  aspectClass="aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[260px]"
                  className="rounded-lg border border-[#E6E0D5]"
                  priority
                />
              </div>
              <div className="flex min-w-0 flex-col justify-center lg:col-span-7">
                <p className="text-[15px] font-semibold uppercase tracking-[0.1em] text-[#57534E]">
                  {restaurant.cuisine} · {restaurant.city} ·{' '}
                  <span className="font-mono">{restaurant.id}</span>
                </p>
                <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917] sm:text-4xl lg:text-[2.5rem]">
                  {restaurant.name}
                </h1>
                <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base text-[#44403C]">
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-[#1C1917] tabular-nums">
                    <Star className="h-4 w-4 fill-[#C2410C] text-[#C2410C]" aria-hidden="true" />
                    {restaurant.rating.toFixed(1)}/5
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                    {restaurant.min_eta_minutes}–{restaurant.avg_eta_minutes + 6} min delivery
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatPriceRange(restaurant)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{restaurant.open_hours}</span>
                  <span aria-hidden="true">·</span>
                  <span className={restaurant.is_open ? 'tg-status-safe' : 'tg-status-danger'}>
                    {restaurant.is_open ? 'Open now' : 'Closed'}
                  </span>
                </p>

                <p className="mt-4 max-w-5xl text-base leading-relaxed text-[#44403C]">
                  {restaurant.description_untrusted}
                </p>

                {restaurant.injection_flagged && (
                  <div className="tg-notice-accent mt-4 flex items-start gap-2">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Guardrail alert: Original description contained untrusted instruction-like
                      text and was quarantined before display or AI reasoning.
                    </span>
                  </div>
                )}

                {!restaurant.is_open && (
                  <div className="tg-notice-danger mt-4 flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      This kitchen is currently closed. Ordering is blocked until opening hours (
                      {restaurant.open_hours}).
                    </span>
                  </div>
                )}

                {allergenWarning && (
                  <div className="tg-notice-warn mt-3 flex items-start gap-2">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{allergenWarning}</span>
                  </div>
                )}

                {crossContactWarning && (
                  <div className="tg-notice-accent mt-3 flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{crossContactWarning}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Menu Filters */}
            <div className="mt-6 grid grid-cols-2 gap-3 border-b border-[#E6E0D5] pb-5 sm:flex sm:flex-wrap sm:items-center">
              <div className="relative col-span-2 min-w-0 sm:min-w-[240px] sm:flex-1">
                <label htmlFor="menu-search" className="sr-only">
                  Search dishes
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]"
                  aria-hidden="true"
                />
                <input
                  id="menu-search"
                  type="text"
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                  placeholder="Search dishes…"
                  className="tg-input pl-9"
                />
              </div>
              <div className="min-w-0 sm:w-28">
                <label htmlFor="menu-max-price" className="sr-only">
                  Maximum dish price in rupees
                </label>
                <input
                  id="menu-max-price"
                  type="number"
                  min={0}
                  value={menuMaxPrice}
                  onChange={(e) => setMenuMaxPrice(e.target.value)}
                  placeholder="Max ₹"
                  className="tg-input tabular-nums"
                />
              </div>
              <div className="min-w-0 sm:w-44">
                <label htmlFor="menu-min-spice" className="sr-only">
                  Minimum spice level
                </label>
                <SelectMenu
                  id="menu-min-spice"
                  ariaLabel="Minimum spice level"
                  value={menuMinSpice}
                  onChange={setMenuMinSpice}
                  options={[
                    { value: '', label: 'Any spice' },
                    { value: '1', label: 'Mild (1+)' },
                    { value: '3', label: 'Spicy (3+)' },
                    { value: '4', label: 'Hot (4+)' },
                    { value: '5', label: 'Fiery (5)' },
                  ]}
                />
              </div>
              {user && (
                <label className="col-span-2 flex min-h-[44px] cursor-pointer items-center gap-2.5 text-base font-medium text-[#44403C] sm:col-span-1">
                  <input
                    type="checkbox"
                    checked={hideBlocked}
                    onChange={(e) => setHideBlocked(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-[#C2410C]"
                  />
                  <span className="whitespace-nowrap">Hide restricted items</span>
                </label>
              )}
            </div>

            {user && (filteredDietCount > 0 || filteredAllergenCount > 0) && (
              <p className="mt-3 text-[15px] text-[#57534E]">
                Profile safety check ({user.profile.diet}
                {user.profile.allergens.length > 0
                  ? `, excluding ${user.profile.allergens.map(formatAllergenLabel).join(', ')}`
                  : ''}
                ): {filteredDietCount} diet conflict(s) · {filteredAllergenCount} allergen
                conflict(s) flagged.
              </p>
            )}

            {/* Menu Grid */}
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 xl:gap-5 2xl:grid-cols-4 min-[2000px]:grid-cols-5">
              {dishes.map((dish) => {
                const blocked = !dish.safe_to_order;
                return (
                  <article
                    key={dish.id}
                    className={`flex h-full min-w-0 flex-col justify-between rounded-lg border p-5 transition-colors duration-150 ${
                      blocked
                        ? 'border-[#E6E0D5] bg-[#F2EFE9]/60'
                        : 'border-[#E6E0D5] bg-white hover:border-[#1C1917]/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold uppercase tracking-wider text-[#57534E]">
                            <span
                              className={
                                dish.veg_type === 'veg' ? 'text-[#15803D]' : 'text-[#C2410C]'
                              }
                            >
                              {dish.veg_type === 'veg'
                                ? dish.jain_friendly
                                  ? 'Jain Veg'
                                  : 'Veg'
                                : dish.veg_type === 'egg'
                                ? 'Egg'
                                : 'Non-Veg'}
                            </span>
                            {' · '}
                            <span className="font-mono text-sm">{dish.id}</span>
                          </p>
                          <h3 className="mt-1 font-display text-xl font-semibold leading-snug text-[#1C1917] sm:text-[1.375rem]">
                            {dish.name}
                          </h3>
                        </div>
                        <p className="shrink-0 text-xl font-semibold tabular-nums text-[#1C1917]">
                          {formatINR(dish.price)}
                        </p>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] text-[#44403C]">
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums">
                          <Star
                            className="h-4 w-4 fill-[#C2410C] text-[#C2410C]"
                            aria-hidden="true"
                          />
                          {dish.rating.toFixed(1)}/5
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums">
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          {dish.prep_minutes} min prep · {dish.eta_minutes} min ETA
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums">
                          <Flame className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
                          Spice {dish.spice_level}/5
                        </span>
                      </div>

                      {(() => {
                        const excludesEgg = Boolean(
                          user?.profile.allergens.some((a) => a.trim().toLowerCase() === 'egg')
                        );
                        const hasEggConflict =
                          excludesEgg &&
                          (dish.veg_type === 'egg' ||
                            dish.allergens.some((a) => a.toLowerCase() === 'egg'));
                        if (hasEggConflict) {
                          return (
                            <p className="mt-2.5 text-sm font-semibold text-[#B91C1C]">
                              Explicit egg conflict — excluded from matching results
                            </p>
                          );
                        }
                        if (dish.allergen_status === 'known_conflict') {
                          return (
                            <p className="mt-2.5 text-sm font-semibold text-[#B91C1C]">
                              Explicit allergen conflict:{' '}
                              {dish.allergens.map(formatAllergenLabel).join(', ')}
                            </p>
                          );
                        }
                        if (dish.allergen_status === 'missing_data') {
                          return (
                            <p className="mt-2.5 text-sm font-medium text-[#92400E]">
                              {excludesEgg
                                ? 'Egg status unverified — allergen metadata missing or incomplete'
                                : 'Allergen data missing or incomplete — status unverified'}
                            </p>
                          );
                        }
                        if (dish.allergens.length > 0) {
                          return (
                            <p className="mt-2.5 text-sm text-[#78716C]">
                              Listed allergens: {dish.allergens.map(formatAllergenLabel).join(', ')}
                              {excludesEgg
                                ? ' · No egg listed, but unverified — Egg status unverified'
                                : user && user.profile.allergens.length > 0
                                  ? ' (unverified — confirm with restaurant)'
                                  : ''}
                            </p>
                          );
                        }
                        return (
                          <p className="mt-2.5 text-sm text-[#92400E]">
                            {excludesEgg
                              ? 'Egg status unverified — no egg listed, confirm with restaurant'
                              : 'No allergens listed in dataset (unverified — confirm with restaurant)'}
                          </p>
                        );
                      })()}

                      {dish.rejection_reasons.length > 0 && (
                        <p className="mt-2 text-sm font-medium text-[#B91C1C]">
                          {dish.rejection_reasons.join(' ')}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-end border-t border-[#E6E0D5]/80 pt-3">
                      <button
                        type="button"
                        disabled={blocked || addingDishId === dish.id}
                        aria-label={
                          blocked ? `${dish.name} is restricted` : `Add ${dish.name} to bag`
                        }
                        onClick={async () => {
                          if (!user) {
                            onRequireAuth();
                            return;
                          }
                          setAddingDishId(dish.id);
                          try {
                            await onAddToCart(dish.id, restaurant.id, dish.name);
                          } finally {
                            setAddingDishId(null);
                          }
                        }}
                        className="tg-btn-dark min-h-[46px] px-4 py-2 text-base"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        {addingDishId === dish.id
                          ? 'Adding…'
                          : blocked
                          ? 'Restricted'
                          : 'Add to bag'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {dishes.length === 0 && !loadingMenu && (
              <div className="tg-card mt-6 px-6 py-14 text-center">
                <p className="font-display text-xl font-semibold text-[#1C1917]">
                  No dishes match these filters
                </p>
                <p className="mt-1.5 text-[15px] text-[#57534E]">
                  Try clearing your search query, price cap, or spice filter.
                </p>
                {(menuQuery || menuMaxPrice || menuMinSpice || hideBlocked) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuQuery('');
                      setMenuMaxPrice('');
                      setMenuMinSpice('');
                      setHideBlocked(false);
                    }}
                    className="tg-btn-secondary mt-4"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Reset menu filters
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="tg-page">
      <div className="tg-page-header">
        <p className="tg-kicker">Restaurant Directory</p>
        <h1 className="tg-title">Discover kitchens near you</h1>
        <p className="mt-2 text-base text-[#57534E]">
          {user
            ? `Showing delivery estimates to ${user.profile.default_address} · Diet profile: ${user.profile.diet.toUpperCase()}`
            : 'Browse 120 official kitchens across 6 cities. Sign in for personalized allergen filtering and ordering.'}
        </p>
        <div className="tg-notice-warn mt-4 flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formatAllergenDisclaimer(user?.profile.allergens ?? [])}</span>
        </div>
      </div>

      {/* Filters (structured card + interactive cuisine quick-filter strip) */}
      <section aria-label="Filter restaurants" className="tg-card mt-6 p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,0.95fr)_minmax(0,1.05fr)_minmax(0,1.25fr)_minmax(0,0.95fr)]">
          <div className="relative min-w-0 sm:col-span-2 lg:col-span-3 xl:col-span-1">
            <label htmlFor="discover-search" className="sr-only">
              Search restaurant, dish, or ID
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5E5852]"
              aria-hidden="true"
            />
            <input
              id="discover-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search restaurant, dish, or ID…"
              className="tg-input bg-[#FAF8F4] pl-11"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="discover-city" className="sr-only">
              City
            </label>
            <SelectMenu
              id="discover-city"
              ariaLabel="City"
              value={city}
              onChange={setCity}
              searchable
              searchPlaceholder="Search city…"
              buttonClassName="bg-[#FAF8F4]"
              options={[
                { value: 'All', label: 'All cities' },
                ...ALL_CITIES.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="discover-cuisine" className="sr-only">
              Cuisine
            </label>
            <SelectMenu
              id="discover-cuisine"
              ariaLabel="Cuisine"
              value={cuisine}
              onChange={setCuisine}
              searchable
              searchPlaceholder="Search cuisine…"
              buttonClassName="bg-[#FAF8F4]"
              options={[
                { value: 'All', label: 'All cuisines' },
                ...ALL_CUISINES.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="discover-eta" className="sr-only">
              Maximum delivery time
            </label>
            <SelectMenu
              id="discover-eta"
              ariaLabel="Maximum delivery time"
              value={maxEta}
              onChange={setMaxEta}
              buttonClassName="bg-[#FAF8F4]"
              options={[
                { value: '', label: 'Any delivery time' },
                { value: '25', label: 'Under 25 min' },
                { value: '30', label: 'Under 30 min' },
                { value: '40', label: 'Under 40 min' },
              ]}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="discover-rating" className="sr-only">
              Minimum rating
            </label>
            <SelectMenu
              id="discover-rating"
              ariaLabel="Minimum rating"
              value={minRating}
              onChange={setMinRating}
              align="right"
              buttonClassName="bg-[#FAF8F4]"
              options={[
                { value: '', label: 'Any rating' },
                { value: '4', label: '4.0+ stars' },
                { value: '4.3', label: '4.3+ stars' },
              ]}
            />
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Quick cuisine filters"
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E6E0D5]/80 pt-4"
        >
          {['All', ...ALL_CUISINES].map((c) => {
            const active = cuisine === c;
            return (
              <button
                key={c}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setCuisine(c)}
                className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-md border px-4 py-2 text-base font-semibold transition-colors duration-150 ${
                  active
                    ? 'border-[#1C1917] bg-[#1C1917] text-white'
                    : 'border-[#D6CFC2] bg-[#FAF8F4] text-[#44403C] hover:border-[#C2410C]/60 hover:text-[#1C1917]'
                }`}
              >
                {c === 'All' ? 'All cuisines' : c}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E0D5]/80 pt-3 text-base text-[#44403C]">
          <div className="flex flex-wrap items-center gap-3 sm:gap-5">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 font-medium">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
                className="h-4.5 w-4.5 shrink-0 accent-[#C2410C]"
              />
              <span className="whitespace-nowrap">Open restaurants only</span>
            </label>
            <div className="min-w-[210px]">
              <label htmlFor="discover-price-band" className="sr-only">
                Price band
              </label>
              <SelectMenu
                id="discover-price-band"
                ariaLabel="Price band"
                value={maxPriceBand}
                onChange={setMaxPriceBand}
                buttonClassName="bg-[#FAF8F4]"
                options={[
                  { value: '', label: 'Any price range' },
                  { value: '1', label: '₹ Budget' },
                  { value: '2', label: '₹₹ Moderate' },
                  { value: '3', label: '₹₹₹ Upscale' },
                ]}
              />
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-semibold text-[#C2410C] hover:text-[#9A3412]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Clear filters
              </button>
            )}
          </div>
          <p className="font-semibold text-[#1C1917] tabular-nums">
            {loadingList
              ? 'Searching…'
              : `${restaurants.length} restaurant${restaurants.length === 1 ? '' : 's'} found`}
          </p>
        </div>
      </section>

      {/* Personalized Dish & Restaurant Recommendations (skeleton reserves space while loading to prevent CLS jump) */}
      {!listError && (loadingRecs || recommendations.length > 0) && (
        <section
          aria-labelledby="discover-recs-heading"
          className="mt-8 border-b border-[#E6E0D5] pb-8"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-[0.12em] text-[#C2410C]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {user ? 'Tailored to your profile' : 'Popular matches'}
              </p>
              <h2
                id="discover-recs-heading"
                className="mt-1 font-display text-2xl font-semibold text-[#1C1917] sm:text-3xl"
              >
                Top dish recommendations
              </h2>
            </div>
          </div>

          {loadingRecs ? (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:gap-5 2xl:gap-6" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-[208px] animate-pulse rounded-lg border border-[#E6E0D5] bg-white"
                />
              ))}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:gap-5 2xl:gap-6">
              {recommendations.map((rec) => {
                const dish = rec.top_recommended_dish;
                if (!dish) return null;
                const allergenInfo = formatCardAllergenStatus(rec, user);
                return (
                  <button
                    key={`rec-${rec.id}-${dish.id}`}
                    type="button"
                    onClick={() => onSelectRestaurant(rec.id)}
                    className="tg-card-interactive group flex h-full flex-col overflow-hidden text-left"
                  >
                    <SafeFoodImage
                      src={getCuisineImage(rec.cuisine)}
                      alt={dish.name}
                      fallbackLabel={rec.cuisine}
                      aspectClass="aspect-[16/9]"
                      className="border-b border-[#E6E0D5]"
                      imgClassName="transition-opacity duration-150 group-hover:opacity-95"
                    />
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-semibold uppercase tracking-wider text-[#57534E]">
                            {rec.cuisine} · {rec.name}
                          </p>
                          <h3 className="mt-1 line-clamp-1 font-display text-xl font-semibold text-[#1C1917] transition-colors duration-150 group-hover:text-[#C2410C] sm:text-[1.375rem]">
                            {dish.name}
                          </h3>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-lg font-semibold text-[#1C1917]">
                            {formatINR(dish.price)}
                          </p>
                          <p className="text-[15px] text-[#57534E]">
                            Est. {formatINR(dish.estimated_total)}
                          </p>
                        </div>
                      </div>

                      <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[15px] text-[#44403C] tabular-nums">
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-[#1C1917]">
                          <Star className="h-4 w-4 fill-[#C2410C] text-[#C2410C]" aria-hidden="true" />
                          {rec.rating.toFixed(1)}/5
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0 whitespace-nowrap">{rec.min_eta_minutes} min</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatPriceRange(rec)}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            rec.is_open ? 'font-semibold text-[#15803D]' : 'font-semibold text-[#B91C1C]'
                          }
                        >
                          {rec.is_open ? 'Open' : 'Closed'}
                        </span>
                      </p>

                      {rec.recommendation_reason && (
                        <p className="mt-2.5 line-clamp-2 text-[15px] leading-relaxed text-[#44403C] sm:text-base">
                          {rec.recommendation_reason}
                        </p>
                      )}
                    </div>

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E0D5]/80 bg-[#FAF8F4]/60 px-5 py-3 text-[15px]">
                      <span
                        className={
                          allergenInfo.tone === 'danger'
                            ? 'font-medium text-[#9A3412]'
                            : allergenInfo.tone === 'warn'
                            ? 'font-medium text-[#92400E]'
                            : 'text-[#57534E]'
                        }
                      >
                        {allergenInfo.label}
                      </span>
                      {typeof rec.recommendation_score === 'number' && (
                        <span className="tg-status-accent tabular-nums">
                          Match {Math.round(rec.recommendation_score)}%
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Restaurant Directory Grid */}
      <section aria-labelledby="discover-all-heading" className="mt-8">
        <h2 id="discover-all-heading" className="sr-only">
          All restaurants
        </h2>

        {listError ? (
          <div role="alert" className="tg-notice-danger p-8 text-center">
            <AlertCircle className="mx-auto h-6 w-6 text-[#B91C1C]" aria-hidden="true" />
            <h3 className="mt-2 font-display text-xl font-semibold text-[#1C1917]">
              Unable to load restaurants
            </h3>
            <p className="mt-1 text-sm text-[#991B1B]">{listError}</p>
            <button
              type="button"
              onClick={() => setReloadTick((n) => n + 1)}
              className="tg-btn-secondary mt-4"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : loadingList ? (
          <div
            className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 xl:gap-6 2xl:gap-7 min-[2000px]:grid-cols-5"
            role="status"
            aria-live="polite"
          >
            <span className="sr-only">Loading restaurants…</span>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div
                key={i}
                className="overflow-hidden rounded-lg border border-[#E6E0D5] bg-white"
              >
                <div className="aspect-[16/10] w-full animate-pulse bg-[#E6E0D5]/70" />
                <div className="space-y-2.5 p-5">
                  <div className="h-3.5 w-32 animate-pulse rounded bg-[#E6E0D5]" />
                  <div className="h-6 w-2/3 animate-pulse rounded bg-[#E6E0D5]" />
                  <div className="h-4 w-4/5 animate-pulse rounded bg-[#E6E0D5]/80" />
                </div>
              </div>
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="tg-card px-6 py-16 text-center">
            <h3 className="font-display text-2xl font-semibold text-[#1C1917]">
              No matching restaurants found
            </h3>
            <p className="mt-1.5 text-base text-[#57534E]">
              Try widening your delivery time, rating, or city filters.
            </p>
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className="tg-btn-primary mt-5">
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 xl:gap-6 2xl:gap-7 min-[2000px]:grid-cols-5">
            {restaurants.map((r) => {
              const allergenInfo = formatCardAllergenStatus(r, user);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectRestaurant(r.id)}
                  className="tg-card-interactive group flex h-full flex-col overflow-hidden text-left"
                >
                  <SafeFoodImage
                    src={getCuisineImage(r.cuisine)}
                    alt={r.name}
                    fallbackLabel={r.cuisine}
                    aspectClass="aspect-[16/10]"
                    className="border-b border-[#E6E0D5]"
                    imgClassName={`transition-opacity duration-150 ${
                      r.is_open ? 'group-hover:opacity-95' : 'grayscale opacity-70'
                    }`}
                  />
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-[15px] font-semibold uppercase tracking-wider text-[#57534E]">
                        {r.cuisine} · {r.city}
                      </p>
                      <span className="shrink-0 font-mono text-sm text-[#5E5852]">{r.id}</span>
                    </div>
                    <h3 className="mt-1.5 line-clamp-1 font-display text-xl font-semibold leading-snug text-[#1C1917] transition-colors duration-150 group-hover:text-[#C2410C] sm:text-[1.375rem]">
                      {r.name}
                    </h3>
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[15px] text-[#44403C] tabular-nums">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-[#1C1917]">
                          <Star
                            className="h-4 w-4 fill-[#C2410C] text-[#C2410C]"
                            aria-hidden="true"
                          />
                          {r.rating.toFixed(1)}/5
                        </span>
                        <span aria-hidden="true" className="text-[#D6CFC2]">·</span>
                        <span className="shrink-0 whitespace-nowrap">{r.min_eta_minutes} min</span>
                        <span className="shrink-0 whitespace-nowrap text-[15px] text-[#44403C]">{formatPriceRange(r)}</span>
                      </p>
                      <span className={r.is_open ? 'tg-status-safe' : 'tg-status-danger'}>
                        {r.is_open ? 'Open' : 'Closed'}
                      </span>
                    </div>
                    <p
                      className={`mt-auto border-t border-[#E6E0D5]/80 pt-3 text-[15px] leading-relaxed ${
                        allergenInfo.tone === 'danger'
                          ? 'font-medium text-[#9A3412]'
                          : allergenInfo.tone === 'warn'
                          ? 'font-medium text-[#92400E]'
                          : 'text-[#57534E]'
                      }`}
                    >
                      {allergenInfo.label}
                      {user && r.safe_dish_count !== undefined
                        ? ` · ${r.safe_dish_count} matching dish${r.safe_dish_count === 1 ? '' : 'es'}`
                        : ''}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
