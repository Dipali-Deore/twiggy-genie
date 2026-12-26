import { ArrowRight, MessageSquare, ShieldCheck, UtensilsCrossed } from 'lucide-react';
import { SafeFoodImage } from '../components/SafeFoodImage';
import { HERO_IMAGE, getCuisineImage } from '../lib/api';
import type { DatasetStats, ViewRoute } from '../types';

interface LandingViewProps {
  stats: DatasetStats | null;
  onNavigate: (route: ViewRoute) => void;
  onSelectCuisine: (cuisine: string) => void;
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
];

export function LandingView({
  stats,
  onNavigate,
  onSelectCuisine,
  onQuickPrompt,
}: LandingViewProps) {
  return (
    <div className="w-full min-w-0 bg-[#FAF8F4]">
      {/* Section 1: Editorial Split Hero */}
      <section className="tg-container pb-10 pt-6 sm:pb-14 sm:pt-10 lg:pb-16 lg:pt-10 xl:pb-20 xl:pt-12">
        <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-10 xl:gap-14 2xl:gap-16">
          <div className="flex min-w-0 flex-col justify-center lg:col-span-6">
            <p className="tg-kicker">
              {stats
                ? `${stats.restaurants} Restaurants · ${stats.dishes.toLocaleString('en-IN')} Dishes · ${stats.cities.length} Cities`
                : 'Six Indian Cities · Checked Menus'}
            </p>
            <h1 className="mt-3 font-display text-[2.25rem] font-semibold leading-[1.08] text-[#1C1917] sm:text-[2.75rem] lg:text-[3rem] xl:text-[3.25rem] 2xl:text-[3.5rem]">
              Your cravings, your preferences, your perfect meal — powered by AI.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#57534E] sm:text-[17px] xl:text-lg">
              Tell Twiggy Genie your budget, spice level, delivery window, and dietary
              rules. Every menu item is validated against allergen exclusions, live
              restaurant hours, and explicit order confirmation.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="tg-btn-primary w-full min-h-[48px] px-6 py-3 sm:w-auto"
              >
                <MessageSquare className="h-[18px] w-[18px]" aria-hidden="true" />
                Order with Genie
              </button>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="tg-btn-secondary w-full min-h-[48px] border-[#1C1917] px-6 py-3 sm:w-auto"
              >
                Browse Menus
                <ArrowRight className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-8 border-t border-[#E6E0D5] pt-5">
              <p className="text-sm font-medium text-[#78716C]">Try an example request:</p>
              <button
                type="button"
                onClick={() =>
                  onQuickPrompt(
                    'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.'
                  )
                }
                className="mt-1.5 block text-left text-base leading-relaxed text-[#1C1917] underline decoration-[#E6E0D5] underline-offset-4 transition-colors duration-150 hover:text-[#C2410C] hover:decoration-[#C2410C]"
              >
                “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.”
              </button>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <SafeFoodImage
              src={HERO_IMAGE}
              alt="Editorial Indian dinner table spread with saffron biryani, crispy dosa, paneer tikka, and mint chutney"
              fallbackLabel="Twiggy Genie Indian Kitchen Spread"
              aspectClass="aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[480px] xl:min-h-[540px] 2xl:min-h-[600px]"
              className="rounded-lg border border-[#E6E0D5]"
              priority
            />
          </div>
        </div>
      </section>

      {/* Section 2: Featured Cuisines Grid */}
      <section className="border-t border-[#E6E0D5] bg-white py-12 sm:py-16 lg:py-20">
        <div className="tg-container">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold uppercase tracking-[0.1em] text-[#78716C]">
                Explore Kitchens
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-semibold text-[#1C1917] sm:text-3xl">
                Curated across eight cuisines
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('discover')}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-medium text-[#C2410C] transition-colors duration-150 hover:text-[#9A3412]"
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
                  aspectClass="aspect-[4/3]"
                  className="border-b border-[#E6E0D5]"
                  imgClassName="transition-opacity duration-150 group-hover:opacity-95"
                />
                <div className="flex flex-1 flex-col p-5 sm:p-6">
                  <p className="text-sm font-semibold uppercase tracking-wider text-[#78716C]">
                    Cuisine
                  </p>
                  <h3 className="mt-1 font-display text-xl font-semibold text-[#1C1917] transition-colors duration-150 group-hover:text-[#C2410C] sm:text-[1.375rem]">
                    {c.name}
                  </h3>
                  <p className="mt-2 text-base leading-relaxed text-[#57534E]">{c.caption}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: How Guardrails Work */}
      <section className="border-t border-[#E6E0D5] bg-[#FAF8F4] py-12 sm:py-16 lg:py-20">
        <div className="tg-container">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3 xl:gap-7">
            <div className="tg-card flex h-full flex-col p-6">
              <UtensilsCrossed className="h-6 w-6 shrink-0 text-[#C2410C]" aria-hidden="true" />
              <h3 className="mt-4 font-display text-xl font-semibold text-[#1C1917]">
                Dietary &amp; allergen enforcement
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[#57534E]">
                Jain, vegetarian, eggetarian, and 7 allergen exclusions are checked on the
                server at search, cart addition, preview, and final checkout — never left to
                prompt luck.
              </p>
            </div>
            <div className="tg-card flex h-full flex-col p-6">
              <ShieldCheck className="h-6 w-6 shrink-0 text-[#C2410C]" aria-hidden="true" />
              <h3 className="mt-4 font-display text-xl font-semibold text-[#1C1917]">
                Single-use order confirmation
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[#57534E]">
                Every order requires a cart-bound confirmation code from preview before
                checkout, with an extra safety confirmation for totals above ₹2,000.
              </p>
            </div>
            <div className="tg-card flex h-full flex-col p-6">
              <MessageSquare className="h-6 w-6 shrink-0 text-[#C2410C]" aria-hidden="true" />
              <h3 className="mt-4 font-display text-xl font-semibold text-[#1C1917]">
                Remote MCP commerce tools
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[#57534E]">
                The web assistant uses the same authenticated Streamable HTTP{' '}
                <span className="font-mono text-[13px]">/mcp</span> endpoint available to external
                evaluators and MCP inspectors.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
