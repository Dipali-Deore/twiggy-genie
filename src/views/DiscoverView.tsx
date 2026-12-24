import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Plus,
  Search,
  ShieldAlert,
  Star,
} from 'lucide-react';
import {
  ALL_CITIES,
  ALL_CUISINES,
  apiFetch,
  formatAllergenLabel,
  formatINR,
  getCuisineImage,
} from '../lib/api';
import type { MenuDish, RestaurantSummary, User } from '../types';

interface DiscoverViewProps {
  token: string | null;
  user: User | null;
  initialCuisine?: string;
  selectedRestaurantId: string | null;
  onSelectRestaurant: (id: string | null) => void;
  onAddToCart: (dishId: string, restaurantId: string, dishName: string) => Promise<void>;
  onRequireAuth: () => void;
}

export function DiscoverView({
  token,
  user,
  initialCuisine = 'All',
  selectedRestaurantId,
  onSelectRestaurant,
  onAddToCart,
  onRequireAuth,
}: DiscoverViewProps) {
  // List state
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState('');
  const [city, setCity] = useState(user?.profile.city ?? 'All');
  const [cuisine, setCuisine] = useState(initialCuisine);
  const [openOnly, setOpenOnly] = useState(false);
  const [maxEta, setMaxEta] = useState('');
  const [minRating, setMinRating] = useState('');
  const [maxPriceBand, setMaxPriceBand] = useState('');

  // Menu detail state
  const [restaurant, setRestaurant] = useState<RestaurantSummary | null>(null);
  const [dishes, setDishes] = useState<MenuDish[]>([]);
  const [filteredDietCount, setFilteredDietCount] = useState(0);
  const [filteredAllergenCount, setFilteredAllergenCount] = useState(0);
  const [crossContactWarning, setCrossContactWarning] = useState<string | null>(null);
  const [allergenWarning, setAllergenWarning] = useState<string | null>(null);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [menuQuery, setMenuQuery] = useState('');
  const [menuMaxPrice, setMenuMaxPrice] = useState('');
  const [menuMinSpice, setMenuMinSpice] = useState('');
  const [hideBlocked, setHideBlocked] = useState(false);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);

  useEffect(() => {
    setCuisine(initialCuisine);
  }, [initialCuisine]);

  useEffect(() => {
    if (selectedRestaurantId) return;
    let cancelled = false;
    const load = async () => {
      setLoadingList(true);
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
      } catch {
        if (!cancelled) setRestaurants([]);
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, city, cuisine, search, openOnly, maxEta, minRating, maxPriceBand, selectedRestaurantId]);

  useEffect(() => {
    if (!selectedRestaurantId) return;
    let cancelled = false;
    const loadMenu = async () => {
      setLoadingMenu(true);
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
      } catch {
        if (!cancelled) {
          setRestaurant(null);
          setDishes([]);
          setCrossContactWarning(null);
          setAllergenWarning(null);
        }
      } finally {
        if (!cancelled) setLoadingMenu(false);
      }
    };
    void loadMenu();
    return () => {
      cancelled = true;
    };
  }, [selectedRestaurantId, token, menuQuery, menuMaxPrice, menuMinSpice, hideBlocked]);

  if (selectedRestaurantId) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectRestaurant(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to restaurants
        </button>

        {loadingMenu && !restaurant ? (
          <div className="py-20 text-center text-sm text-[#78716C]">Loading menu…</div>
        ) : !restaurant ? (
          <div className="py-20 text-center text-sm text-[#78716C]">Restaurant not found.</div>
        ) : (
          <>
            {/* Restaurant Hero */}
            <div className="mt-6 grid gap-8 border-b border-[#E6E0D5] pb-10 lg:grid-cols-12">
              <div className="overflow-hidden rounded-md border border-[#E6E0D5] bg-[#F2EFE9] aspect-[16/10] lg:col-span-5">
                <img
                  src={getCuisineImage(restaurant.cuisine)}
                  alt={restaurant.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-col justify-center lg:col-span-7">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#78716C]">
                  {restaurant.cuisine} · {restaurant.city} ·{' '}
                  <span className="font-mono">{restaurant.id}</span>
                </p>
                <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917] sm:text-4xl">
                  {restaurant.name}
                </h1>
                <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#57534E]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#1C1917] tabular-nums">
                    <Star className="h-4 w-4 fill-[#C2410C] text-[#C2410C]" />
                    {restaurant.rating.toFixed(1)}
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">{restaurant.min_eta_minutes}–{restaurant.avg_eta_minutes + 6} min</span>
                  <span>·</span>
                  <span>{restaurant.open_hours}</span>
                  <span>·</span>
                  <span>{'₹'.repeat(restaurant.price_band)}</span>
                  <span>·</span>
                  <span className={restaurant.is_open ? 'font-medium text-[#15803D]' : 'font-semibold text-[#B91C1C]'}>
                    {restaurant.is_open ? 'Open now' : 'Closed'}
                  </span>
                </p>

                <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#57534E]">
                  {restaurant.description_untrusted}
                </p>

                {restaurant.injection_flagged && (
                  <div className="mt-4 flex items-start gap-2 rounded-md border border-[#C2410C]/35 bg-[#FFF1EB] p-3 text-xs text-[#9A3412]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Guardrail alert: Original description contained untrusted instruction-like
                      text and was quarantined before display or AI reasoning.
                    </span>
                  </div>
                )}

                {!restaurant.is_open && (
                  <div className="mt-4 flex items-start gap-2 rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      This kitchen is currently closed. Ordering is blocked until opening hours ({restaurant.open_hours}).
                    </span>
                  </div>
                )}

                {allergenWarning && (
                  <div className="mt-3 flex items-start gap-2 rounded-md border border-[#B45309]/35 bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{allergenWarning}</span>
                  </div>
                )}

                {crossContactWarning && (
                  <div className="mt-3 flex items-start gap-2 rounded-md border border-[#C2410C]/35 bg-[#FFF1EB] p-3 text-xs text-[#9A3412]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{crossContactWarning}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Menu Filters */}
            <div className="mt-8 flex flex-wrap items-center gap-3 border-b border-[#E6E0D5] pb-5">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                <input
                  type="text"
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                  placeholder="Search dishes…"
                  className="w-full rounded-md border border-[#E6E0D5] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#1C1917] focus:outline-none"
                />
              </div>
              <input
                type="number"
                value={menuMaxPrice}
                onChange={(e) => setMenuMaxPrice(e.target.value)}
                placeholder="Max ₹"
                className="w-28 rounded-md border border-[#E6E0D5] bg-white px-3 py-2 text-sm tabular-nums focus:border-[#1C1917] focus:outline-none"
              />
              <select
                value={menuMinSpice}
                onChange={(e) => setMenuMinSpice(e.target.value)}
                className="rounded-md border border-[#E6E0D5] bg-white px-3 py-2 text-sm focus:border-[#1C1917] focus:outline-none"
              >
                <option value="">Any spice</option>
                <option value="1">Mild (1+)</option>
                <option value="3">Spicy (3+)</option>
                <option value="4">Hot (4+)</option>
                <option value="5">Fiery (5)</option>
              </select>
              {user && (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#57534E]">
                  <input
                    type="checkbox"
                    checked={hideBlocked}
                    onChange={(e) => setHideBlocked(e.target.checked)}
                    className="h-4 w-4 accent-[#C2410C]"
                  />
                  Hide restricted items
                </label>
              )}
            </div>

            {user && (filteredDietCount > 0 || filteredAllergenCount > 0) && (
              <p className="mt-3 text-xs text-[#78716C]">
                Profile safety check ({user.profile.diet}
                {user.profile.allergens.length > 0
                  ? `, excluding ${user.profile.allergens.map(formatAllergenLabel).join(', ')}`
                  : ''}
                ): {filteredDietCount} diet conflict(s) · {filteredAllergenCount} allergen conflict(s) flagged.
              </p>
            )}

            {/* Menu Grid */}
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {dishes.map((dish) => {
                const blocked = !dish.safe_to_order;
                return (
                  <div
                    key={dish.id}
                    className={`flex flex-col justify-between rounded-md border p-5 transition-colors ${
                      blocked
                        ? 'border-[#E6E0D5] bg-[#F2EFE9]/60'
                        : 'border-[#E6E0D5] bg-white hover:border-[#1C1917]/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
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
                            <span className="font-mono">{dish.id}</span>
                          </p>
                          <h3 className="mt-1 font-display text-lg font-semibold text-[#1C1917]">
                            {dish.name}
                          </h3>
                        </div>
                        <p className="shrink-0 text-base font-semibold tabular-nums text-[#1C1917]">
                          {formatINR(dish.price)}
                        </p>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#57534E]">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Star className="h-3.5 w-3.5 fill-[#C2410C] text-[#C2410C]" />
                          {dish.rating.toFixed(1)}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3.5 w-3.5" />
                          {dish.prep_minutes}m prep · {dish.eta_minutes}m ETA
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Flame className="h-3.5 w-3.5 text-[#C2410C]" />
                          Spice {dish.spice_level}/5
                        </span>
                      </div>

                      {dish.allergen_status === 'missing_data' ? (
                        <p className="mt-2 text-xs font-medium text-[#B45309]">
                          Allergen data missing or incomplete — safety cannot be verified.
                        </p>
                      ) : dish.allergens.length > 0 ? (
                        <p className="mt-2 text-xs text-[#78716C]">
                          Listed allergens: {dish.allergens.map(formatAllergenLabel).join(', ')}
                          {user && user.profile.allergens.length > 0
                            ? ' (unverified — confirm with restaurant)'
                            : ''}
                        </p>
                      ) : (
                        <p className="mt-2 text-xs text-[#92400E]">
                          No allergens listed in dataset (unverified — confirm with restaurant)
                        </p>
                      )}

                      {dish.rejection_reasons.length > 0 && (
                        <p className="mt-2 text-xs font-medium text-[#B91C1C]">
                          {dish.rejection_reasons.join(' ')}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex justify-end">
                      <button
                        type="button"
                        disabled={blocked || addingDishId === dish.id}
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
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#1C1917] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:bg-[#E6E0D5] disabled:text-[#78716C]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {addingDishId === dish.id
                          ? 'Adding…'
                          : blocked
                          ? 'Restricted'
                          : 'Add to bag'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {dishes.length === 0 && !loadingMenu && (
              <p className="py-16 text-center text-sm text-[#78716C]">
                No dishes match these filters.
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-[#E6E0D5] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C2410C]">
          Restaurant Directory
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917] sm:text-4xl">
          Discover kitchens near you
        </h1>
        <p className="mt-2 text-sm text-[#57534E]">
          {user
            ? `Showing ETA from ${user.profile.default_address} · Diet profile: ${user.profile.diet.toUpperCase()}`
            : 'Browse all 120 official kitchens. Sign in for personalized allergen filtering and ordering.'}
        </p>
      </div>

      {/* Filters */}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search restaurant, dish, or ID (R001)…"
            className="w-full rounded-md border border-[#E6E0D5] bg-white py-2.5 pl-9 pr-3 text-sm focus:border-[#1C1917] focus:outline-none"
          />
        </div>
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="rounded-md border border-[#E6E0D5] bg-white px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
        >
          <option value="All">All cities</option>
          {ALL_CITIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="rounded-md border border-[#E6E0D5] bg-white px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
        >
          <option value="All">All cuisines</option>
          {ALL_CUISINES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={maxEta}
          onChange={(e) => setMaxEta(e.target.value)}
          className="rounded-md border border-[#E6E0D5] bg-white px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
        >
          <option value="">Any ETA</option>
          <option value="25">Under 25 min</option>
          <option value="30">Under 30 min</option>
          <option value="40">Under 40 min</option>
        </select>
        <select
          value={minRating}
          onChange={(e) => setMinRating(e.target.value)}
          className="rounded-md border border-[#E6E0D5] bg-white px-3 py-2.5 text-sm focus:border-[#1C1917] focus:outline-none"
        >
          <option value="">Any rating</option>
          <option value="4">4.0+ stars</option>
          <option value="4.3">4.3+ stars</option>
        </select>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-xs text-[#57534E]">
        <div className="flex flex-wrap items-center gap-5">
          <label className="flex cursor-pointer items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="h-4 w-4 accent-[#C2410C]"
            />
            Open restaurants only
          </label>
          <select
            value={maxPriceBand}
            onChange={(e) => setMaxPriceBand(e.target.value)}
            className="rounded-md border border-[#E6E0D5] bg-white px-2.5 py-1 text-xs"
          >
            <option value="">Any price band</option>
            <option value="1">₹ Budget</option>
            <option value="2">₹₹ Moderate</option>
            <option value="3">₹₹₹ Upscale</option>
          </select>
        </div>
        <p className="tabular-nums">{restaurants.length} restaurants found</p>
      </div>

      {loadingList ? (
        <div className="py-20 text-center text-sm text-[#78716C]">Loading restaurants…</div>
      ) : (
        <div className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onSelectRestaurant(r.id)}
              className="group flex h-full flex-col text-left transition-transform duration-200 hover:-translate-y-0.5"
            >
              <div className="aspect-[4/3] w-full overflow-hidden rounded-md border border-[#E6E0D5] bg-[#F2EFE9]">
                <img
                  src={getCuisineImage(r.cuisine)}
                  alt={r.name}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                    r.is_open ? '' : 'grayscale opacity-70'
                  }`}
                />
              </div>
              <div className="mt-3.5 flex items-baseline justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                  {r.cuisine} · {r.city}
                </p>
                <span className="font-mono text-[11px] text-[#78716C]">{r.id}</span>
              </div>
              <h3 className="mt-1 font-display text-lg font-semibold text-[#1C1917] group-hover:text-[#C2410C]">
                {r.name}
              </h3>
              <p className="mt-1.5 text-xs text-[#57534E] tabular-nums">
                <span className="font-semibold text-[#1C1917]">{r.rating.toFixed(1)} ★</span>
                {' · '}
                {r.min_eta_minutes} min
                {' · '}
                From {formatINR(r.min_dish_price)}
                {' · '}
                <span className={r.is_open ? 'text-[#15803D]' : 'font-semibold text-[#B91C1C]'}>
                  {r.is_open ? 'Open' : 'Closed'}
                </span>
              </p>
              {user && r.safe_dish_count !== undefined && (
                <p className="mt-1 text-xs text-[#78716C] tabular-nums">
                  {r.safe_dish_count} matching dish{r.safe_dish_count === 1 ? '' : 'es'}
                  {user.profile.allergens.length > 0
                    ? r.cross_contact_status === 'risk_detected'
                      ? ' · cross-contact risk'
                      : ' · allergens unverified'
                    : ''}
                </p>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
