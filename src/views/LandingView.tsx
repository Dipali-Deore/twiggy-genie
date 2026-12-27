import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Clock,
  MapPin,
  MessageSquare,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import heroSideLeft from '../assets/images/hero_side_left_ingredients_1798378592196.jpg';
import heroSideRight from '../assets/images/hero_side_right_dishes_1798378592469.jpg';
import { SafeFoodImage } from '../components/SafeFoodImage';
import { SelectMenu } from '../components/SelectMenu';
import { ALL_CITIES, apiFetch, formatINR, getCuisineImage } from '../lib/api';
import type { ChatRestaurantCard, DatasetStats, RestaurantSummary, User, ViewRoute } from '../types';

interface LandingViewProps {
  stats: DatasetStats | null;
  token: string | null;
  user: User | null;
  onNavigate: (route: ViewRoute) => void;
  onSelectCuisine: (cuisine: string) => void;
  onSearch: (city: string, query: string) => void;
  onSelectRestaurant: (id: string) => void;
  onQuickPrompt: (prompt: string) => void;
}

const FEATURED_CUISINES = [
  {
    name: 'Biryani',
    caption: 'Saffron dum pots, paneer and Hyderabadi classics with exact spice ratings.',
  },
  {
    name: 'South Indian',
    caption: 'Crisp masala dosas, sambar, and Jain-friendly tiffins with rapid prep times.',
  },
  {
    name: 'North Indian',
    caption: 'Smoky tikkas, homestyle dals, and tandoor breads filtered for allergens.',
  },
  {
    name: 'Chinese',
    caption: 'Wok-tossed noodles, dim sum, and chilli paneer checked for soy and gluten.',
  },
  {
    name: 'Street Food',
    caption: 'Tangy chaats, pav bhaji, and crispy rolls crafted for quick cravings.',
  },
  {
    name: 'Healthy',
    caption: 'Protein bowls, balanced salads, and lighter everyday lunch plates.',
  },
  {
    name: 'Desserts',
    caption: 'Warm gulab jamun, kulfi, and artisanal sweets with clear dairy labels.',
  },
  {
    name: 'Seafood',
    caption: 'Coastal curries, grilled fillets, and masala prawns marked for shellfish.',
  },
];

function formatPriceRange(
  r: Pick<RestaurantSummary, 'min_dish_price' | 'max_dish_price' | 'price_band'>
): string {
  if (r.min_dish_price > 0 && r.max_dish_price > 0) {
    return `${formatINR(r.min_dish_price)}–${formatINR(r.max_dish_price)}`;
  }
  return '₹'.repeat(Math.max(1, Math.min(4, r.price_band || 1)));
}

export function LandingView({
  stats,
  token,
  user,
  onNavigate,
  onSelectCuisine,
  onSearch,
  onSelectRestaurant,
  onQuickPrompt,
}: LandingViewProps) {
  const [popularRestaurants, setPopularRestaurants] = useState<RestaurantSummary[]>([]);
  const [featuredDishes, setFeaturedDishes] = useState<ChatRestaurantCard[]>([]);
  const [heroCity, setHeroCity] = useState<string>(user?.profile.city ?? 'All');
  const [heroQuery, setHeroQuery] = useState<string>('');

  const handleHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    onSearch(heroCity, heroQuery.trim());
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ restaurants: RestaurantSummary[] }>(
      '/api/restaurants?open_only=true&min_rating=4.3',
      { token }
    )
      .then((res) => {
        if (!cancelled && Array.isArray(res.restaurants)) {
          const sorted = [...res.restaurants].sort((a, b) => b.rating - a.rating);
          setPopularRestaurants(sorted.slice(0, 4));
        }
      })
      .catch(() => {
        if (!cancelled) setPopularRestaurants([]);
      });

    apiFetch<{ recommendations?: ChatRestaurantCard[] }>(
      '/api/recommendations?open_only=true&limit=4',
      { token }
    )
      .then((res) => {
        if (!cancelled && Array.isArray(res.recommendations)) {
          setFeaturedDishes(
            res.recommendations.filter((r) => Boolean(r.top_recommended_dish)).slice(0, 4)
          );
        }
      })
      .catch(() => {
        if (!cancelled) setFeaturedDishes([]);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="w-full min-w-0 bg-[#FAF8F4]">
      {/* Section 1: Full-Bleed Vibrant Orange Hero */}
      <section className="relative w-full overflow-x-clip bg-[#F45B11] pb-12 pt-8 text-white sm:pb-14 sm:pt-12 lg:pb-14 lg:pt-12">
        {/* Seamless framing food imagery (desktop only) */}
        <img
          src={heroSideLeft}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute left-0 top-0 hidden h-full max-h-[540px] w-[260px] select-none object-cover object-left opacity-95 [mask-image:linear-gradient(to_right,black_58%,transparent_100%),linear-gradient(to_bottom,transparent_0%,black_10%,black_80%,transparent_100%)] [mask-composite:intersect] lg:block xl:w-[320px] 2xl:w-[380px]"
        />
        <img
          src={heroSideRight}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute right-0 top-0 hidden h-full max-h-[540px] w-[260px] select-none object-cover object-right opacity-95 [mask-image:linear-gradient(to_left,black_58%,transparent_100%),linear-gradient(to_bottom,transparent_0%,black_10%,black_80%,transparent_100%)] [mask-composite:intersect] lg:block xl:w-[320px] 2xl:w-[380px]"
        />

        <div className="tg-container relative z-10">
          {/* Centered bold headline */}
          <div className="mx-auto max-w-4xl text-center">
            <h1 className="font-sans text-[2.2rem] font-extrabold leading-[1.12] tracking-tight text-white sm:text-[2.85rem] lg:text-[3.1rem] xl:text-[3.35rem]">
              Order food safely. Discover best restaurants. Ask Genie!
            </h1>
            <p className="mx-auto mt-3.5 max-w-3xl text-balance text-base font-medium leading-relaxed text-white/95 sm:text-[1.0625rem]">
              {stats
                ? `${stats.restaurants} verified kitchens · ${stats.dishes.toLocaleString('en-IN')} dishes across ${stats.cities.length} Indian cities`
                : 'Verified kitchens across 6 Indian cities with allergen checks'}
            </p>
          </div>

          {/* Large interactive city dropdown + search bar */}
          <form
            onSubmit={handleHeroSearch}
            className="mx-auto mt-7 flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-stretch sm:gap-4"
          >
            <div className="relative z-30 w-full sm:w-[270px] sm:shrink-0">
              <MapPin
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-[#F45B11]"
              />
              <SelectMenu
                id="hero-city"
                ariaLabel="Choose delivery city"
                value={heroCity}
                onChange={setHeroCity}
                searchable
                searchPlaceholder="Search city…"
                buttonClassName="min-h-[60px] rounded-2xl border-0 bg-white pl-12 pr-4 text-base font-semibold text-[#1C1917] shadow-[0_8px_24px_rgba(28,25,23,0.16)] hover:border-0"
                options={[
                  { value: 'All', label: 'All cities' },
                  ...ALL_CITIES.map((c) => ({ value: c, label: c })),
                ]}
              />
            </div>

            <div className="relative flex min-w-0 flex-1 items-center rounded-2xl bg-white shadow-[0_8px_24px_rgba(28,25,23,0.16)]">
              <label htmlFor="hero-search" className="sr-only">
                Search for restaurant, dish, or cuisine
              </label>
              <input
                id="hero-search"
                type="text"
                value={heroQuery}
                onChange={(e) => setHeroQuery(e.target.value)}
                placeholder="Search restaurant, dish or cuisine"
                className="min-h-[60px] w-full min-w-0 rounded-2xl bg-transparent pl-5 pr-14 text-base font-medium text-[#1C1917] placeholder:text-[#5E5852] focus:outline-none focus:ring-2 focus:ring-[#1C1917]/25"
              />
              <button
                type="submit"
                aria-label="Search restaurants and dishes"
                className="absolute right-2 flex h-11 w-11 items-center justify-center rounded-xl text-[#44403C] transition-colors duration-150 hover:bg-[#FFF1EB] hover:text-[#F45B11]"
              >
                <Search className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </form>

          {/* Three bold white feature cards */}
          <div className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-5 md:grid-cols-3 lg:gap-6">
            <button
              type="button"
              onClick={() => onNavigate('discover')}
              className="group relative flex min-h-[210px] flex-col overflow-hidden rounded-3xl bg-white p-6 text-left shadow-[0_12px_30px_rgba(28,25,23,0.14)] transition-transform duration-150 hover:-translate-y-0.5 sm:min-h-[230px]"
            >
              <div className="relative z-10 max-w-[68%]">
                <h2 className="font-sans text-[1.4rem] font-extrabold leading-tight tracking-tight text-[#1C1917] sm:text-[1.5rem]">
                  Food Delivery
                </h2>
                <p className="mt-1 text-[0.95rem] font-semibold text-[#5E5852]">
                  From {stats?.restaurants ?? 120} kitchens
                </p>
                <p className="mt-3 text-[0.9rem] font-bold text-[#F45B11]">
                  Live ETAs &amp; menus
                </p>
              </div>
              <span
                aria-hidden="true"
                className="relative z-10 mt-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F45B11] text-white transition-transform duration-150 group-hover:translate-x-0.5"
              >
                <ArrowRight className="h-5 w-5" />
              </span>
              <img
                src={getCuisineImage('Biryani')}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 h-32 w-32 rounded-tl-2xl border-l-4 border-t-4 border-white object-cover shadow-md sm:h-36 sm:w-36"
              />
            </button>

            <button
              type="button"
              onClick={() =>
                onQuickPrompt(
                  'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.'
                )
              }
              className="group relative flex min-h-[210px] flex-col overflow-hidden rounded-3xl bg-white p-6 text-left shadow-[0_12px_30px_rgba(28,25,23,0.14)] transition-transform duration-150 hover:-translate-y-0.5 sm:min-h-[230px]"
            >
              <div className="relative z-10 max-w-[68%]">
                <h2 className="font-sans text-[1.4rem] font-extrabold leading-tight tracking-tight text-[#1C1917] sm:text-[1.5rem]">
                  Genie AI Chat
                </h2>
                <p className="mt-1 text-[0.95rem] font-semibold text-[#5E5852]">
                  Order in plain English
                </p>
                <p className="mt-3 text-[0.9rem] font-bold text-[#F45B11]">
                  Budget, spice &amp; time
                </p>
              </div>
              <span
                aria-hidden="true"
                className="relative z-10 mt-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F45B11] text-white transition-transform duration-150 group-hover:translate-x-0.5"
              >
                <ArrowRight className="h-5 w-5" />
              </span>
              <img
                src={getCuisineImage('South Indian')}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 h-32 w-32 rounded-tl-2xl border-l-4 border-t-4 border-white object-cover shadow-md sm:h-36 sm:w-36"
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate(user ? 'profile' : 'auth')}
              className="group relative flex min-h-[210px] flex-col overflow-hidden rounded-3xl bg-white p-6 text-left shadow-[0_12px_30px_rgba(28,25,23,0.14)] transition-transform duration-150 hover:-translate-y-0.5 sm:min-h-[230px]"
            >
              <div className="relative z-10 max-w-[68%]">
                <h2 className="font-sans text-[1.4rem] font-extrabold leading-tight tracking-tight text-[#1C1917] sm:text-[1.5rem]">
                  Safe Dining
                </h2>
                <p className="mt-1 text-[0.95rem] font-semibold text-[#5E5852]">
                  Allergen &amp; diet checks
                </p>
                <p className="mt-3 text-[0.9rem] font-bold text-[#F45B11]">
                  Set your profile rules
                </p>
              </div>
              <span
                aria-hidden="true"
                className="relative z-10 mt-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F45B11] text-white transition-transform duration-150 group-hover:translate-x-0.5"
              >
                <ArrowRight className="h-5 w-5" />
              </span>
              <img
                src={getCuisineImage('Healthy')}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 h-32 w-32 rounded-tl-2xl border-l-4 border-t-4 border-white object-cover shadow-md sm:h-36 sm:w-36"
              />
            </button>
          </div>
        </div>
      </section>

      {/* Section 2: All Eight Cuisines */}
      <section className="border-t border-[#E6E0D5] bg-white py-12 sm:py-16 lg:py-20">
        <div className="tg-container">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="tg-kicker">Explore Kitchens</p>
              <h2 className="tg-section-title">Curated across eight cuisines</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('discover')}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-semibold text-[#C2410C] transition-colors duration-150 hover:text-[#9A3412]"
            >
              View all {stats?.restaurants ?? 120} restaurants
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 xl:gap-6 2xl:gap-7">
            {FEATURED_CUISINES.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => onSelectCuisine(c.name)}
                className="tg-card-interactive group flex h-full flex-col overflow-hidden text-left"
              >
                <SafeFoodImage
                  src={getCuisineImage(c.name)}
                  alt={`${c.name} dishes`}
                  fallbackLabel={c.name}
                  aspectClass="aspect-[16/10]"
                  className="border-b border-[#E6E0D5]"
                  imgClassName="transition-opacity duration-150 group-hover:opacity-95"
                />
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="font-display text-xl font-semibold text-[#1C1917] transition-colors duration-150 group-hover:text-[#C2410C] sm:text-[1.375rem]">
                    {c.name}
                  </h3>
                  <p className="mt-1.5 text-base leading-relaxed text-[#44403C]">{c.caption}</p>
                  <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-[15px] font-semibold text-[#C2410C]">
                    Explore kitchens
                    <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Popular Restaurants (live from public API) */}
      {popularRestaurants.length > 0 && (
        <section className="border-t border-[#E6E0D5] bg-[#FAF8F4] py-12 sm:py-16 lg:py-20">
          <div className="tg-container">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="tg-kicker">Open Now · Top Rated</p>
                <h2 className="tg-section-title">Popular restaurants</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-semibold text-[#C2410C] transition-colors duration-150 hover:text-[#9A3412]"
              >
                Browse full directory
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 xl:gap-6 2xl:gap-7">
              {popularRestaurants.map((r) => (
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
                    imgClassName="transition-opacity duration-150 group-hover:opacity-95"
                  />
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[15px] font-semibold uppercase tracking-wider text-[#57534E]">
                        {r.cuisine} · {r.city}
                      </p>
                      <span className="tg-status-safe">Open</span>
                    </div>
                    <h3 className="mt-2 line-clamp-1 font-display text-xl font-semibold text-[#1C1917] transition-colors duration-150 group-hover:text-[#C2410C] sm:text-[1.375rem]">
                      {r.name}
                    </h3>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] text-[#44403C] tabular-nums">
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-[#1C1917]">
                        <Star className="h-4 w-4 fill-[#C2410C] text-[#C2410C]" aria-hidden="true" />
                        {r.rating.toFixed(1)}
                      </span>
                      <span aria-hidden="true" className="text-[#D6CFC2]">·</span>
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
                        <Clock className="h-4 w-4 text-[#5E5852]" aria-hidden="true" />
                        {r.min_eta_minutes} min
                      </span>
                      <span aria-hidden="true" className="text-[#D6CFC2]">·</span>
                      <span className="whitespace-nowrap">{formatPriceRange(r)}</span>
                    </div>
                    <span className="mt-auto inline-flex items-center gap-1.5 border-t border-[#E6E0D5]/80 pt-3.5 text-[15px] font-semibold text-[#C2410C]">
                      View menu
                      <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Section 4: Featured Dishes (live from public recommendations) */}
      {featuredDishes.length > 0 && (
        <section className="border-t border-[#E6E0D5] bg-white py-12 sm:py-16 lg:py-20">
          <div className="tg-container">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="tg-kicker inline-flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Handpicked Matches
                </p>
                <h2 className="tg-section-title">Featured dishes right now</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-semibold text-[#C2410C] transition-colors duration-150 hover:text-[#9A3412]"
              >
                Ask Genie for yours
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 xl:gap-6 2xl:gap-7">
              {featuredDishes.map((rec) => {
                const dish = rec.top_recommended_dish;
                if (!dish) return null;
                return (
                  <button
                    key={`${rec.id}-${dish.id}`}
                    type="button"
                    onClick={() => onSelectRestaurant(rec.id)}
                    className="tg-card-interactive group flex h-full flex-col overflow-hidden text-left"
                  >
                    <SafeFoodImage
                      src={getCuisineImage(rec.cuisine)}
                      alt={dish.name}
                      fallbackLabel={rec.cuisine}
                      aspectClass="aspect-[16/10]"
                      className="border-b border-[#E6E0D5]"
                      imgClassName="transition-opacity duration-150 group-hover:opacity-95"
                    />
                    <div className="flex flex-1 flex-col p-5">
                      <p className="truncate text-[15px] font-semibold uppercase tracking-wider text-[#57534E]">
                        {rec.name} · {rec.cuisine}
                      </p>
                      <h3 className="mt-1.5 line-clamp-1 font-display text-xl font-semibold text-[#1C1917] transition-colors duration-150 group-hover:text-[#C2410C] sm:text-[1.375rem]">
                        {dish.name}
                      </h3>
                      <div className="mt-2.5 flex items-baseline justify-between gap-2 tabular-nums">
                        <span className="text-xl font-semibold text-[#1C1917]">
                          {formatINR(dish.price)}
                        </span>
                        <span className="text-[15px] text-[#57534E]">
                          Est. total {formatINR(dish.estimated_total)}
                        </span>
                      </div>
                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#E6E0D5]/80 pt-3.5 text-[15px]">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#1C1917] tabular-nums">
                          <Star className="h-4 w-4 fill-[#C2410C] text-[#C2410C]" aria-hidden="true" />
                          {rec.rating.toFixed(1)} · {rec.min_eta_minutes} min
                        </span>
                        <span className="font-semibold text-[#C2410C]">Order</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Section 5: How Guardrails Work */}
      <section className="border-t border-[#E6E0D5] bg-[#FAF8F4] py-12 sm:py-16 lg:py-20">
        <div className="tg-container">
          <div className="max-w-3xl">
            <p className="tg-kicker">Safety-First Architecture</p>
            <h2 className="tg-section-title">How Twiggy Genie keeps every order checked</h2>
            <p className="mt-2.5 text-base leading-relaxed text-[#44403C]">
              Your cravings, your preferences, your perfect meal — powered by AI.
            </p>
          </div>
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3 xl:gap-7">
            <div className="tg-card flex h-full flex-col p-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]">
                <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-[1.375rem] font-semibold text-[#1C1917]">
                Dietary &amp; allergen enforcement
              </h3>
              <p className="mt-2 text-base leading-relaxed text-[#44403C]">
                Jain, vegetarian, eggetarian, and 7 allergen exclusions are checked on the
                server at search, cart addition, preview, and final checkout — never left to
                prompt luck.
              </p>
            </div>
            <div className="tg-card flex h-full flex-col p-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-[1.375rem] font-semibold text-[#1C1917]">
                Single-use order confirmation
              </h3>
              <p className="mt-2 text-base leading-relaxed text-[#44403C]">
                Every order requires a cart-bound confirmation code from preview before
                checkout, with an extra safety confirmation for totals above ₹2,000.
              </p>
            </div>
            <div className="tg-card flex h-full flex-col p-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C]">
                <MessageSquare className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-[1.375rem] font-semibold text-[#1C1917]">
                Remote MCP commerce tools
              </h3>
              <p className="mt-2 text-base leading-relaxed text-[#44403C]">
                The web assistant uses the same authenticated Streamable HTTP{' '}
                <span className="font-mono text-[15px]">/mcp</span> endpoint available to external
                evaluators and MCP inspectors.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
