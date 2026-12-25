import { ArrowRight, MessageSquare, ShieldCheck, UtensilsCrossed } from 'lucide-react';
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
      <section className="mx-auto w-full max-w-7xl px-4 pb-14 pt-10 sm:px-6 sm:pb-16 sm:pt-12 lg:px-8 lg:pb-24 lg:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="min-w-0 lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#C2410C]">
              {stats
                ? `${stats.restaurants} Restaurants · ${stats.dishes.toLocaleString('en-IN')} Dishes · ${stats.cities.length} Cities`
                : 'Six Indian Cities · Checked Menus'}
            </p>
            <h1 className="mt-4 font-display text-[clamp(2rem,4.2vw,3.75rem)] font-semibold leading-[1.08] text-[#1C1917]">
              Your cravings, your preferences, your perfect meal — powered by AI.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-[#57534E]">
              Tell Twiggy Genie your budget, spice level, delivery window, and dietary
              rules. Every menu item is validated against allergen exclusions, live
              restaurant hours, and explicit order confirmation.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="inline-flex items-center gap-2 rounded-md bg-[#C2410C] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412]"
              >
                <MessageSquare className="h-4 w-4" />
                Order with Genie
              </button>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="inline-flex items-center gap-2 rounded-md border border-[#1C1917] bg-transparent px-5 py-3 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#1C1917] hover:text-white"
              >
                Browse Menus
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-8 border-t border-[#E6E0D5] pt-5">
              <p className="text-xs font-medium text-[#78716C]">Try an example request:</p>
              <button
                type="button"
                onClick={() =>
                  onQuickPrompt(
                    'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.'
                  )
                }
                className="mt-2 block text-left text-sm text-[#1C1917] underline decoration-[#E6E0D5] underline-offset-4 transition-colors hover:text-[#C2410C] hover:decoration-[#C2410C]"
              >
                “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.”
              </button>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <div className="aspect-[16/10] w-full overflow-hidden rounded-md border border-[#E6E0D5] bg-[#F2EFE9]">
              <img
                src={HERO_IMAGE}
                alt="Editorial Indian dinner table spread with saffron biryani, crispy dosa, paneer tikka, and mint chutney"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Featured Cuisines Grid */}
      <section className="border-t border-[#E6E0D5] bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#78716C]">
                Explore Kitchens
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold text-[#1C1917]">
                Curated across eight cuisines
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('discover')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#C2410C] hover:text-[#9A3412]"
            >
              View all {stats?.restaurants ?? 120} restaurants
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-10 grid gap-8 md:grid-cols-3">
            {FEATURED_CUISINES.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => onSelectCuisine(c.name)}
                className="group flex min-w-0 flex-col rounded-md text-left"
              >
                <div className="aspect-[4/3] w-full overflow-hidden rounded-md border border-[#E6E0D5] bg-[#F2EFE9]">
                  <img
                    src={getCuisineImage(c.name)}
                    alt={`${c.name} dishes`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-opacity duration-200 group-hover:opacity-95"
                  />
                </div>
                <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                  Cuisine
                </p>
                <h3 className="mt-1 font-display text-xl font-semibold text-[#1C1917] group-hover:text-[#C2410C]">
                  {c.name}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">{c.caption}</p>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: How Guardrails Work */}
      <section className="border-t border-[#E6E0D5] bg-[#FAF8F4] py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-10 md:grid-cols-3">
            <div className="min-w-0 border-t border-[#1C1917] pt-5">
              <UtensilsCrossed className="h-5 w-5 text-[#C2410C]" />
              <h3 className="mt-4 font-display text-xl font-semibold text-[#1C1917]">
                Dietary & allergen enforcement
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                Jain, vegetarian, eggetarian, and 7 allergen exclusions are checked on the
                server at search, cart addition, preview, and final checkout—never left to
                prompt luck.
              </p>
            </div>
            <div className="min-w-0 border-t border-[#1C1917] pt-5">
              <ShieldCheck className="h-5 w-5 text-[#C2410C]" />
              <h3 className="mt-4 font-display text-xl font-semibold text-[#1C1917]">
                Single-use order confirmation
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                Every order requires a cart-bound confirmation code from preview before
                checkout, with an extra safety confirmation for totals above ₹2,000.
              </p>
            </div>
            <div className="min-w-0 border-t border-[#1C1917] pt-5">
              <MessageSquare className="h-5 w-5 text-[#C2410C]" />
              <h3 className="mt-4 font-display text-xl font-semibold text-[#1C1917]">
                Remote MCP commerce tools
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                The web assistant uses the same authenticated Streamable HTTP{' '}
                <span className="font-mono text-xs">/mcp</span> endpoint available to external
                evaluators and MCP inspectors.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#E6E0D5] bg-white py-10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#78716C] sm:px-6 lg:px-8">
          <p className="font-display text-sm font-semibold text-[#1C1917]">Twiggy Genie</p>
          <p>
            Bengaluru · Mumbai · Delhi · Hyderabad · Pune · Chennai
          </p>
          <p className="font-mono">MCP Endpoint: /mcp</p>
        </div>
      </footer>
    </div>
  );
}
