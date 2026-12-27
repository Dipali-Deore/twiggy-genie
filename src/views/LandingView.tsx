import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { SafeFoodImage } from '../components/SafeFoodImage';
import { HERO_IMAGE, apiFetch, formatINR, getCuisineImage } from '../lib/api';
import type { ChatRestaurantCard, DatasetStats, RestaurantSummary, ViewRoute } from '../types';

interface LandingViewProps {
  stats: DatasetStats | null;
  token: string | null;
  onNavigate: (route: ViewRoute) => void;
  onSelectCuisine: (cuisine: string) => void;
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
  onNavigate,
  onSelectCuisine,
  onSelectRestaurant,
  onQuickPrompt,
}: LandingViewProps) {
  const [popularRestaurants, setPopularRestaurants] = useState<RestaurantSummary[]>([]);
  const [featuredDishes, setFeaturedDishes] = useState<ChatRestaurantCard[]>([]);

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
      {/* Section 1: Editorial Split Hero */}
      <section className="tg-container pb-10 pt-5 sm:pb-12 sm:pt-7 lg:pb-10 lg:pt-5 xl:pb-14 xl:pt-8">
        <div className="grid grid-cols-1 items-stretch gap-7 lg:grid-cols-12 lg:gap-9 xl:gap-12 2xl:gap-16">
          <div className="flex min-w-0 flex-col justify-center lg:col-span-6">
            <p className="tg-kicker">
              {stats
                ? `${stats.restaurants} Restaurants · ${stats.dishes.toLocaleString('en-IN')} Dishes · ${stats.cities.length} Cities`
                : 'Six Indian Cities · Checked Menus'}
            </p>
            <h1 className="mt-2 font-display text-[2.2rem] font-semibold leading-[1.06] text-[#1C1917] sm:text-[2.6rem] lg:text-[2.5rem] xl:text-[2.95rem] 2xl:text-[3.2rem]">
              Your cravings, your preferences, your perfect meal — powered by AI.
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#44403C] sm:text-[1.05rem]">
              Tell Twiggy Genie your budget, spice level, delivery window, and dietary
              rules. Every menu item is validated against allergen exclusions, live
              restaurant hours, and explicit order confirmation.
            </p>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="tg-btn-primary min-h-[50px] w-full px-6 py-2.5 sm:w-auto"
              >
                <MessageSquare className="h-[18px] w-[18px]" aria-hidden="true" />
                Order with Genie
              </button>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="tg-btn-secondary min-h-[50px] w-full border-[#1C1917] px-6 py-2.5 sm:w-auto"
              >
                Browse Menus
                <ArrowRight className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-4 border-t border-[#E6E0D5] pt-3.5 sm:gap-6">
              <div className="min-w-0">
                <p className="font-display text-3xl font-semibold tabular-nums text-[#1C1917] sm:text-[1.95rem]">
                  {stats?.restaurants ?? 120}
                </p>
                <p className="mt-0.5 text-[0.9rem] font-medium text-[#57534E]">Verified kitchens</p>
              </div>
              <div className="min-w-0">
                <p className="font-display text-3xl font-semibold tabular-nums text-[#1C1917] sm:text-[1.95rem]">
                  {stats ? stats.dishes.toLocaleString('en-IN') : '3,000+'}
                </p>
                <p className="mt-0.5 text-[0.9rem] font-medium text-[#57534E]">Menu dishes</p>
              </div>
              <div className="min-w-0">
                <p className="font-display text-3xl font-semibold tabular-nums text-[#1C1917] sm:text-[1.95rem]">
                  {stats?.cities.length ?? 6}
                </p>
                <p className="mt-0.5 text-[0.9rem] font-medium text-[#57534E]">Indian cities</p>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-[#E6E0D5] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(28,25,23,0.03)]">
              <p className="text-[0.9rem] font-semibold text-[#57534E]">Try an example request:</p>
              <button
                type="button"
                onClick={() =>
                  onQuickPrompt(
                    'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.'
                  )
                }
                className="mt-0.5 block text-left text-[0.95rem] font-medium leading-snug text-[#1C1917] transition-colors duration-150 hover:text-[#C2410C]"
              >
                “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.”
                <span className="ml-1.5 inline-flex items-center gap-0.5 font-semibold text-[#C2410C]">
                  Ask Genie
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <SafeFoodImage
              src={HERO_IMAGE}
              alt="Editorial Indian dinner table spread with saffron biryani, crispy dosa, paneer tikka, and mint chutney"
              fallbackLabel="Twiggy Genie Indian Kitchen Spread"
              aspectClass="aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[440px] xl:min-h-[480px] 2xl:min-h-[540px]"
              className="rounded-xl border border-[#E6E0D5] shadow-[0_8px_24px_rgba(28,25,23,0.06)]"
              priority
            />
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
          <div className="max-w-2xl">
            <p className="tg-kicker">Safety-First Architecture</p>
            <h2 className="tg-section-title">How Twiggy Genie keeps every order checked</h2>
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
