import { Minus, Plus, ShieldAlert, Trash2, X, AlertTriangle } from 'lucide-react';
import type { CartView } from '../types';
import { formatAllergenLabel, formatINR } from '../lib/api';

interface CartDrawerProps {
  open: boolean;
  cart: CartView | null;
  busy: boolean;
  onClose: () => void;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClearCart: () => void;
  onProceedToPreview: () => void;
  onBrowse: () => void;
}

export function CartDrawer({
  open,
  cart,
  busy,
  onClose,
  onUpdateQty,
  onClearCart,
  onProceedToPreview,
  onBrowse,
}: CartDrawerProps) {
  if (!open) return null;

  const hasItems = Boolean(cart && cart.items.length > 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close shopping bag"
        onClick={onClose}
        className="fixed inset-0 bg-[#1C1917]/35 backdrop-blur-[1px]"
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E6E0D5] bg-[#FAF8F4]">
        <div className="flex items-center justify-between border-b border-[#E6E0D5] px-6 py-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">Your Bag</h2>
            {cart?.restaurant && (
              <p className="mt-0.5 text-xs text-[#57534E]">
                {cart.restaurant.name} · {cart.restaurant.city}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E6E0D5] bg-white text-[#1C1917] hover:border-[#1C1917]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {!hasItems ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="font-display text-lg text-[#1C1917]">Your bag is empty</p>
              <p className="mt-2 max-w-xs text-sm text-[#57534E]">
                Ask Genie for a tailored meal or browse open restaurants across 6 cities.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBrowse();
                }}
                className="mt-5 rounded-md bg-[#1C1917] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#C2410C]"
              >
                Explore Restaurants
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Compliance status */}
              {cart && cart.all_items_safe ? (
                <div className="space-y-2 border-b border-[#E6E0D5] pb-4 text-xs">
                  <div className="flex items-start gap-2.5 text-[#57534E]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                    <span>
                      Diet checked for <strong className="font-semibold uppercase text-[#1C1917]">{cart.diet_checked}</strong>
                      {cart.allergens_checked.length > 0
                        ? ` · excluding ${cart.allergens_checked.map(formatAllergenLabel).join(', ')} (allergen absence is unverified)`
                        : ' · no allergen restrictions'}
                      .
                    </span>
                  </div>
                  {cart.allergen_verification_warning && (
                    <div className="rounded-md border border-[#B45309]/35 bg-[#FFFBEB] p-2.5 text-[#92400E]">
                      {cart.allergen_verification_warning}
                    </div>
                  )}
                  {cart.cross_contact_warning && (
                    <div className="rounded-md border border-[#C2410C]/35 bg-[#FFF1EB] p-2.5 text-[#9A3412]">
                      {cart.cross_contact_warning}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4" />
                    Safety checks require attention
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5">
                    {cart?.validation_issues.map((issue, idx) => (
                      <li key={idx}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Items */}
              <div className="divide-y divide-[#E6E0D5]">
                {cart?.items.map((item) => (
                  <div key={item.dish_id} className="flex items-start justify-between gap-4 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#1C1917]">{item.name}</p>
                      <p className="mt-0.5 text-xs text-[#57534E]">
                        <span className={item.veg_type === 'veg' ? 'text-[#15803D]' : 'text-[#C2410C]'}>
                          {item.veg_type === 'veg'
                            ? item.jain_friendly
                              ? 'Jain Veg'
                              : 'Veg'
                            : item.veg_type === 'egg'
                            ? 'Egg'
                            : 'Non-Veg'}
                        </span>
                        {' · '}
                        <span className="font-mono text-[11px]">{item.dish_id}</span>
                        {' · '}
                        <span className="tabular-nums">{formatINR(item.unit_price)} each</span>
                      </p>
                      {item.allergen_conflicts.length > 0 ? (
                        <p className="mt-1 text-xs font-medium text-[#B91C1C]">
                          Contains {item.allergen_conflicts.map(formatAllergenLabel).join(', ')}
                        </p>
                      ) : item.allergens.length > 0 ? (
                        <p className="mt-1 text-[11px] text-[#78716C]">
                          Listed allergens: {item.allergens.map(formatAllergenLabel).join(', ')}
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] text-[#92400E]">
                          No allergens listed (unverified — confirm with restaurant)
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <p className="text-sm font-semibold tabular-nums text-[#1C1917]">
                        {formatINR(item.line_total)}
                      </p>
                      <div className="flex items-center rounded-md border border-[#E6E0D5] bg-white">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                          className="flex h-7 w-7 items-center justify-center text-[#1C1917] hover:bg-[#F2EFE9] disabled:opacity-40"
                          aria-label={`Decrease ${item.name}`}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-7 text-center text-xs font-medium tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                          className="flex h-7 w-7 items-center justify-center text-[#1C1917] hover:bg-[#F2EFE9] disabled:opacity-40"
                          aria-label={`Increase ${item.name}`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={onClearCart}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#78716C] hover:text-[#B91C1C]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear bag
              </button>
            </div>
          )}
        </div>

        {hasItems && cart && (
          <div className="border-t border-[#E6E0D5] bg-white px-6 py-5">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between text-[#57534E]">
                <dt>Subtotal</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-[#57534E]">
                <dt>Delivery ({cart.pricing.distance_km} km)</dt>
                <dd className="tabular-nums">
                  {cart.pricing.delivery_fee === 0 ? 'Free' : formatINR(cart.pricing.delivery_fee)}
                </dd>
              </div>
              <div className="flex justify-between text-[#57534E]">
                <dt>Packaging fee</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.packaging_fee)}</dd>
              </div>
              <div className="flex justify-between text-[#57534E]">
                <dt>Taxes (GST 5%)</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.taxes)}</dd>
              </div>
              <div className="flex justify-between border-t border-[#E6E0D5] pt-2.5 text-base font-semibold text-[#1C1917]">
                <dt>Final Total</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.total)}</dd>
              </div>
              {typeof cart.user_budget === 'number' && (
                <div
                  className={`flex justify-between text-xs font-medium ${
                    cart.within_budget === false ? 'text-[#B91C1C]' : 'text-[#15803D]'
                  }`}
                >
                  <dt>Budget ({formatINR(cart.user_budget)})</dt>
                  <dd className="tabular-nums">
                    {cart.within_budget === false
                      ? `Over by ${formatINR(Math.abs(cart.budget_delta ?? cart.pricing.total - cart.user_budget))}`
                      : `Within budget`}
                  </dd>
                </div>
              )}
            </dl>

            <p className="mt-2.5 text-xs text-[#78716C]">
              Estimated arrival: <span className="font-medium text-[#1C1917] tabular-nums">{cart.pricing.eta_minutes} min</span>
              {' '}({cart.pricing.prep_minutes} min prep + {cart.pricing.travel_minutes} min travel)
            </p>

            {cart.requires_high_value_confirm && (
              <p className="mt-2 text-xs font-medium text-[#C2410C]">
                Order exceeds ₹2,000 — an extra confirmation step will be required at preview.
              </p>
            )}

            <button
              type="button"
              disabled={busy || !cart.all_items_safe}
              onClick={onProceedToPreview}
              className="mt-4 w-full rounded-md bg-[#C2410C] py-3 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] disabled:cursor-not-allowed disabled:bg-[#E6E0D5] disabled:text-[#78716C]"
            >
              {busy ? 'Validating…' : 'Review Order Preview'}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
