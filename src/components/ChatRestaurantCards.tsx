import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock, ShieldAlert, Star, UtensilsCrossed } from 'lucide-react';
import type { ChatRestaurantCard } from '../types';

interface ChatRestaurantCardsProps {
  restaurants: ChatRestaurantCard[];
  totalMatches?: number;
  disabled?: boolean;
  onSelectRestaurant?: (restaurant: ChatRestaurantCard) => void;
}

const INITIAL_VISIBLE = 3;

export function ChatRestaurantCards({
  restaurants,
  totalMatches,
  disabled = false,
  onSelectRestaurant,
}: ChatRestaurantCardsProps) {
  const [expanded, setExpanded] = useState(false);

  if (!restaurants || restaurants.length === 0) return null;

  const visible = expanded ? restaurants : restaurants.slice(0, INITIAL_VISIBLE);
  const hiddenCount = Math.max(0, restaurants.length - INITIAL_VISIBLE);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-[#78716C]">
        <span>
          Top matches
          {typeof totalMatches === 'number' && totalMatches > restaurants.length
            ? ` · showing ${visible.length} of ${totalMatches}`
            : ` · ${visible.length} of ${restaurants.length}`}
        </span>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        {visible.map((r) => {
          const bandLabel = '₹'.repeat(Math.max(1, Math.min(4, r.price_band || 1)));
          const priceRange =
            r.min_dish_price > 0 && r.max_dish_price > 0
              ? `₹${Math.round(r.min_dish_price)}–₹${Math.round(r.max_dish_price)}`
              : bandLabel;

          return (
            <div
              key={r.id}
              className="flex flex-col justify-between rounded-md border border-[#E6E0D5] bg-white p-3.5 transition-colors hover:border-[#C2410C]/60"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-[15px] font-semibold leading-snug text-[#1C1917]">
                      {r.name}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-[#57534E]">{r.cuisine}</p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#FAF8F4] px-1.5 py-0.5 text-xs font-semibold text-[#1C1917] tabular-nums">
                    <Star className="h-3 w-3 fill-[#C2410C] text-[#C2410C]" />
                    {r.rating.toFixed(1)}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#57534E] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3 text-[#78716C]" />
                    {r.min_eta_minutes} min
                  </span>
                  <span className="font-medium text-[#1C1917]" title={`Price band ${bandLabel}`}>
                    {priceRange}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                  <span
                    className={`font-medium ${r.is_open ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}
                  >
                    {r.is_open ? 'Open' : 'Closed'}
                  </span>
                  {typeof r.safe_dish_count === 'number' && (
                    <span className="text-[#78716C]">
                      · {r.safe_dish_count} match{r.safe_dish_count === 1 ? '' : 'es'}
                    </span>
                  )}
                  {r.cross_contact_status === 'risk_detected' && (
                    <span
                      className="inline-flex items-center gap-0.5 text-[#9A3412]"
                      title={r.cross_contact_warning ?? 'Possible kitchen cross-contact'}
                    >
                      <ShieldAlert className="h-3 w-3" />
                      Cross-contact risk
                    </span>
                  )}
                  {r.cross_contact_status === 'unverified' && (
                    <span
                      className="inline-flex items-center gap-0.5 text-[#92400E]"
                      title={r.cross_contact_warning ?? 'Cross-contact risk unverified'}
                    >
                      <ShieldAlert className="h-3 w-3" />
                      Allergens unverified
                    </span>
                  )}
                  {r.injection_flagged && (
                    <span
                      className="inline-flex items-center gap-0.5 text-[#B45309]"
                      title="Untrusted description sanitized"
                    >
                      <ShieldAlert className="h-3 w-3" />
                      Sanitized
                    </span>
                  )}
                </div>
              </div>

              {onSelectRestaurant && r.is_open && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectRestaurant(r)}
                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded border border-[#E6E0D5] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-medium text-[#1C1917] transition-colors hover:border-[#C2410C] hover:text-[#C2410C] disabled:opacity-50"
                >
                  <UtensilsCrossed className="h-3 w-3" />
                  View menu
                </button>
              )}
            </div>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#C2410C] hover:text-[#9A3412]"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              Show top {INITIAL_VISIBLE}
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              Show {hiddenCount} more restaurant{hiddenCount === 1 ? '' : 's'}
            </>
          )}
        </button>
      )}
    </div>
  );
}
