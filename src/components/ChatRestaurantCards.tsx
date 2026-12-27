import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  ShieldAlert,
  Sparkles,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { SafeFoodImage } from './SafeFoodImage';
import { formatINR, getCuisineImage } from '../lib/api';
import type { ChatRestaurantCard } from '../types';

interface ChatRestaurantCardsProps {
  restaurants: ChatRestaurantCard[];
  totalMatches?: number;
  excludedAllergens?: string[];
  disabled?: boolean;
  onSelectRestaurant?: (restaurant: ChatRestaurantCard) => void;
}

const INITIAL_VISIBLE = 3;

export function ChatRestaurantCards({
  restaurants,
  totalMatches,
  excludedAllergens = [],
  disabled = false,
  onSelectRestaurant,
}: ChatRestaurantCardsProps) {
  const [expanded, setExpanded] = useState(false);
  const excludesEgg = excludedAllergens.some((a) => a.trim().toLowerCase() === 'egg');

  if (!restaurants || restaurants.length === 0) return null;

  const visible = expanded ? restaurants : restaurants.slice(0, INITIAL_VISIBLE);
  const hiddenCount = Math.max(0, restaurants.length - INITIAL_VISIBLE);
  const totalCount =
    typeof totalMatches === 'number' && totalMatches > restaurants.length
      ? totalMatches
      : restaurants.length;

  return (
    <div className="w-full min-w-0 space-y-3">
      <div className="flex items-center justify-between text-[15px] font-medium text-[#57534E]">
        <span>
          {expanded && !(typeof totalMatches === 'number' && totalMatches > restaurants.length)
            ? `Showing all ${restaurants.length} matching restaurant${restaurants.length === 1 ? '' : 's'}`
            : `Showing ${visible.length} of ${totalCount} matching restaurant${totalCount === 1 ? '' : 's'}`}
        </span>
      </div>

      <div
        className={`grid w-full min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:gap-5 ${
          visible.length > 3 ? '2xl:grid-cols-4' : ''
        }`}
      >
        {visible.map((r) => {
          const bandLabel = '₹'.repeat(Math.max(1, Math.min(4, r.price_band || 1)));
          const priceRange =
            r.min_dish_price > 0 && r.max_dish_price > 0
              ? `${formatINR(r.min_dish_price)}–${formatINR(r.max_dish_price)}`
              : bandLabel;
          const topDish = r.top_recommended_dish ?? null;
          const hasAllergenWarning =
            r.allergen_status === 'cross_contact_risk' ||
            r.cross_contact_status === 'risk_detected' ||
            r.allergen_status === 'missing_ingredient_data' ||
            (excludesEgg &&
              ((r.unverified_dish_count ?? 0) > 0 || r.cross_contact_status === 'unverified')) ||
            (!excludesEgg && r.cross_contact_status === 'unverified');

          return (
            <div
              key={r.id}
              className="tg-card-interactive group flex h-full min-w-0 flex-col overflow-hidden"
            >
              <SafeFoodImage
                src={getCuisineImage(r.cuisine)}
                alt={`${r.name} — ${r.cuisine}`}
                fallbackLabel={r.cuisine}
                aspectClass="aspect-[16/9]"
                className="border-b border-[#E6E0D5]"
                imgClassName={`transition-opacity duration-150 ${
                  r.is_open ? 'group-hover:opacity-95' : 'grayscale opacity-70'
                }`}
              />

              <div className="flex flex-1 flex-col p-4 sm:p-5">
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold uppercase tracking-wider text-[#57534E]">
                        {r.cuisine}
                      </p>
                      <h3 className="mt-0.5 line-clamp-2 font-display text-xl font-semibold leading-snug text-[#1C1917]">
                        {r.name}
                      </h3>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                      <span
                        className="inline-flex items-center gap-1 whitespace-nowrap text-[15px] font-semibold text-[#1C1917] tabular-nums"
                        aria-label={`Rated ${r.rating.toFixed(1)} out of 5`}
                      >
                        <Star
                          className="h-3.5 w-3.5 fill-[#C2410C] text-[#C2410C]"
                          aria-hidden="true"
                        />
                        {r.rating.toFixed(1)}/5
                      </span>
                      {typeof r.recommendation_score === 'number' && r.recommendation_score > 0 && (
                        <span
                          className="tg-status-accent tabular-nums"
                          title="Personalized match score (hard constraints applied first)"
                        >
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          Match {Math.round(r.recommendation_score)}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-[#44403C] tabular-nums">
                    <span className={r.is_open ? 'tg-status-safe' : 'tg-status-danger'}>
                      {r.is_open ? 'Open' : 'Closed'}
                    </span>
                    <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1">
                      <Clock className="h-4 w-4 text-[#5E5852]" aria-hidden="true" />
                      {r.min_eta_minutes} min
                    </span>
                    <span
                      className="whitespace-nowrap font-medium text-[#1C1917]"
                      title={`Price band ${bandLabel}`}
                    >
                      {priceRange}
                    </span>
                  </div>

                  {topDish && (
                    <div className="mt-3 rounded-md border border-[#E6E0D5]/90 bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 font-semibold text-[#1C1917]">
                          {topDish.name}{' '}
                          {topDish.id && (
                            <span className="font-mono text-sm font-normal text-[#78716C]">
                              #{topDish.id}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-semibold text-[#1C1917] tabular-nums">
                          {formatINR(topDish.price)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm text-[#78716C] tabular-nums">
                        <span className="whitespace-nowrap">
                          Est. total {formatINR(topDish.estimated_total)}
                        </span>
                        <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-0.5">
                          <Flame className="h-3 w-3 text-[#C2410C]" aria-hidden="true" />
                          Spice {topDish.spice_level}/5
                        </span>
                        {Array.isArray(topDish.allergens) && topDish.allergens.length > 0 && (
                          <span className="text-[#92400E]">
                            Listed: {topDish.allergens.map((a) => a.replace('_', ' ')).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {r.recommendation_reason && (
                    <p className="mt-2.5 line-clamp-3 text-[15px] leading-relaxed text-[#44403C]">
                      {r.recommendation_reason}
                    </p>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    {typeof r.safe_dish_count === 'number' && (
                      <span className="text-[#78716C]">
                        {r.safe_dish_count} match{r.safe_dish_count === 1 ? '' : 'es'}
                      </span>
                    )}
                    {(r.allergen_status === 'cross_contact_risk' ||
                      r.cross_contact_status === 'risk_detected') && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[#9A3412]"
                        title={r.cross_contact_warning ?? 'Kitchen cross-contact risk'}
                      >
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        Kitchen cross-contact risk
                      </span>
                    )}
                    {r.allergen_status === 'missing_ingredient_data' && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[#B45309]"
                        title={r.unverified_disclaimer ?? 'Missing ingredient metadata'}
                      >
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        Missing ingredient info
                      </span>
                    )}
                    {excludesEgg &&
                      r.allergen_status !== 'missing_ingredient_data' &&
                      ((r.unverified_dish_count ?? 0) > 0 ||
                        r.cross_contact_status === 'unverified') && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[#92400E]"
                          title="No egg listed, but unverified — confirm directly with the restaurant"
                        >
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          Egg status unverified
                        </span>
                      )}
                    {!excludesEgg && !hasAllergenWarning && r.unverified_disclaimer && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[#92400E]"
                        title={r.unverified_disclaimer}
                      >
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        No listed allergen, unverified
                      </span>
                    )}
                    {!excludesEgg &&
                      r.allergen_status !== 'cross_contact_risk' &&
                      r.cross_contact_status === 'unverified' && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[#92400E]"
                          title={r.cross_contact_warning ?? 'Cross-contact risk unverified'}
                        >
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          No listed allergen, unverified
                        </span>
                      )}
                    {r.injection_flagged && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[#B45309]"
                        title="Untrusted description sanitized"
                      >
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        Sanitized
                      </span>
                    )}
                  </div>
                </div>

                {onSelectRestaurant && r.is_open && (
                  <div className="mt-auto pt-3.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onSelectRestaurant(r)}
                      className="tg-btn-secondary w-full border-[#D6CFC2] bg-[#FAF8F4] px-4 py-2.5 text-base font-semibold hover:border-[#C2410C] hover:bg-[#FFF1EB] hover:text-[#9A3412]"
                    >
                      <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                      View menu
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-base font-semibold text-[#C2410C] hover:text-[#9A3412]"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
              Show fewer (top {INITIAL_VISIBLE})
            </>
          ) : (
            <>
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
              Show {hiddenCount} more restaurant{hiddenCount === 1 ? '' : 's'}
            </>
          )}
        </button>
      )}
    </div>
  );
}
