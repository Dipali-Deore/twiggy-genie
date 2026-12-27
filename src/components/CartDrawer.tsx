import { useEffect } from 'react';
import { Minus, Plus, ShieldAlert, ShoppingBag, Trash2, X, AlertTriangle } from 'lucide-react';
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
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasItems = Boolean(cart && cart.items.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      <button
        type="button"
        aria-label="Close shopping bag"
        onClick={onClose}
        className="fixed inset-0 bg-[#1C1917]/35 backdrop-blur-[1px]"
      />
      <aside className="relative z-10 flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden border-l border-[#E6E0D5] bg-[#FAF8F4] shadow-xl sm:max-w-lg lg:max-w-[480px]">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E6E0D5] bg-white px-5 py-4 sm:px-6 sm:py-5">
          <div className="min-w-0">
            <h2 id="cart-drawer-title" className="font-display text-2xl font-semibold text-[#1C1917]">
              Your Bag
            </h2>
            {cart?.restaurant && (
              <p className="mt-0.5 truncate text-[15px] text-[#57534E]">
                {cart.restaurant.name} · {cart.restaurant.city}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-[#E6E0D5] bg-white text-[#1C1917] transition-colors hover:border-[#1C1917]"
            aria-label="Close bag"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          {!hasItems ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-center">
              <span
                aria-hidden="true"
                className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FFF1EB] text-[#C2410C]"
              >
                <ShoppingBag className="h-7 w-7" />
              </span>
              <p className="mt-4 font-display text-2xl font-semibold text-[#1C1917]">
                Your bag is empty
              </p>
              <p className="mt-2 max-w-xs text-base leading-relaxed text-[#44403C]">
                Ask Genie for a tailored meal or browse open restaurants across 6 cities.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBrowse();
                }}
                className="tg-btn-primary mt-6"
              >
                Explore Restaurants
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Compliance & allergen status */}
              {cart && cart.all_items_safe ? (
                <div className="space-y-2.5 border-b border-[#E6E0D5] pb-4 text-sm leading-relaxed sm:text-[15px]">
                  <div className="flex items-start gap-2.5 text-[#57534E]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                    <span>
                      Diet checked for <strong className="font-semibold uppercase text-[#1C1917]">{cart.diet_checked}</strong>
                      {cart.allergens_checked.length > 0
                        ? ` · excluding ${cart.allergens_checked.map(formatAllergenLabel).join(', ')} (dataset declarations unverified)`
                        : ' · no allergen exclusions selected'}
                      .
                    </span>
                  </div>
                  {cart.allergen_verification_warning && (
                    <div className="rounded-md border border-[#B45309]/35 bg-[#FFFBEB] p-3 text-[#92400E]">
                      {cart.allergen_verification_warning}
                    </div>
                  )}
                  {cart.cross_contact_warning && (
                    <div className="rounded-md border border-[#C2410C]/35 bg-[#FFF1EB] p-3 text-[#9A3412]">
                      {cart.cross_contact_warning}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div
                    role="alert"
                    className="rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] p-3.5 text-sm leading-relaxed text-[#991B1B]"
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Order blocked — profile or allergen conflict
                    </div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">
                      {cart?.validation_issues.map((issue, idx) => (
                        <li key={idx}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                  {cart?.allergen_verification_warning && (
                    <div className="rounded-md border border-[#B45309]/35 bg-[#FFFBEB] p-3.5 text-sm leading-relaxed text-[#92400E]">
                      {cart.allergen_verification_warning}
                    </div>
                  )}
                  {cart?.cross_contact_warning && (
                    <div className="rounded-md border border-[#C2410C]/35 bg-[#FFF1EB] p-3.5 text-sm leading-relaxed text-[#9A3412]">
                      {cart.cross_contact_warning}
                    </div>
                  )}
                </div>
              )}

              {/* Items */}
              <div className="divide-y divide-[#E6E0D5]">
                {cart?.items.map((item) => (
                  <div key={item.dish_id} className="flex items-start justify-between gap-3 py-4 sm:gap-4">
                    <div className="min-w-0 flex-1 break-words">
                      <p className="text-[17px] font-semibold text-[#1C1917]">{item.name}</p>
                      <p className="mt-0.5 text-[15px] text-[#44403C]">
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
                        <span className="font-mono text-sm">{item.dish_id}</span>
                        {' · '}
                        <span className="tabular-nums">{formatINR(item.unit_price)} each</span>
                      </p>
                      {(() => {
                        const excludesEgg = cart.allergens_checked.some(
                          (a) => a.trim().toLowerCase() === 'egg'
                        );
                        if (item.allergen_conflicts.includes('egg')) {
                          return (
                            <p className="mt-1 text-sm font-semibold text-[#B91C1C]">
                              Explicit egg conflict ({item.allergen_conflicts.map(formatAllergenLabel).join(', ')})
                            </p>
                          );
                        }
                        if (item.allergen_conflicts.length > 0) {
                          return (
                            <p className="mt-1 text-sm font-medium text-[#B91C1C]">
                              Explicit allergen conflict: {item.allergen_conflicts.map(formatAllergenLabel).join(', ')}
                            </p>
                          );
                        }
                        if (item.allergen_status === 'missing_data') {
                          return (
                            <p className="mt-1 text-sm font-medium text-[#92400E]">
                              {excludesEgg
                                ? 'Egg status unverified — metadata missing or incomplete'
                                : 'Allergen metadata missing or incomplete (unverified)'}
                            </p>
                          );
                        }
                        if (item.allergens.length > 0) {
                          return (
                            <p className="mt-1 text-sm text-[#78716C]">
                              Listed allergens: {item.allergens.map(formatAllergenLabel).join(', ')}
                              {excludesEgg ? ' · No egg listed, but unverified — Egg status unverified' : ''}
                            </p>
                          );
                        }
                        return (
                          <p className="mt-1 text-sm text-[#92400E]">
                            {excludesEgg
                              ? 'Egg status unverified — no egg listed, confirm with restaurant'
                              : 'No allergens listed (unverified — confirm with restaurant)'}
                          </p>
                        );
                      })()}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <p className="text-base font-semibold tabular-nums text-[#1C1917]">
                        {formatINR(item.line_total)}
                      </p>
                      <div className="flex items-center rounded-md border border-[#E6E0D5] bg-white">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                          className="flex h-10 w-10 items-center justify-center text-[#1C1917] hover:bg-[#F2EFE9] disabled:opacity-40"
                          aria-label={`Decrease ${item.name}`}
                        >
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="w-8 text-center text-[15px] font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                          className="flex h-10 w-10 items-center justify-center text-[#1C1917] hover:bg-[#F2EFE9] disabled:opacity-40"
                          aria-label={`Increase ${item.name}`}
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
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
                className="inline-flex min-h-[44px] items-center gap-1.5 text-base font-semibold text-[#57534E] hover:text-[#B91C1C]"
              >
                <Trash2 className="h-4 w-4" />
                Clear bag
              </button>

              {cart &&
                typeof cart.pricing.free_delivery_threshold === 'number' &&
                cart.pricing.subtotal > 0 &&
                cart.pricing.subtotal < cart.pricing.free_delivery_threshold && (
                  <p className="rounded-md border border-[#E6E0D5] bg-white px-3.5 py-2.5 text-sm text-[#57534E] tabular-nums">
                    Add {formatINR(cart.pricing.free_delivery_threshold - cart.pricing.subtotal)} more in items for free delivery.
                  </p>
                )}

              {cart &&
                cart.within_budget === false &&
                Array.isArray(cart.cheaper_alternatives) &&
                cart.cheaper_alternatives.length > 0 && (
                  <div className="rounded-md border border-[#E6E0D5] bg-white p-3.5">
                    <p className="text-sm font-semibold text-[#1C1917]">
                      Lower-cost options (est. final total incl. fees &amp; GST)
                    </p>
                    <ul className="mt-2 space-y-1.5 text-sm text-[#57534E]">
                      {cart.cheaper_alternatives.slice(0, 3).map((alt) => (
                        <li key={`${alt.restaurant_id}-${alt.dish_id}`} className="flex items-baseline justify-between gap-2">
                          <span className="truncate">
                            <strong className="font-medium text-[#1C1917]">{alt.dish_name}</strong>
                            {' · '}
                            {alt.same_restaurant ? 'Same kitchen' : alt.restaurant_name}
                          </span>
                          <span className={`shrink-0 tabular-nums font-medium ${alt.within_budget ? 'text-[#15803D]' : 'text-[#57534E]'}`}>
                            {formatINR(alt.estimated_final_total)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}
        </div>

        {hasItems && cart && (
          <div className="shrink-0 border-t border-[#E6E0D5] bg-white px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-5">
            <dl className="space-y-2 text-base">
              <div className="flex justify-between text-[#57534E]">
                <dt>Items subtotal</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.subtotal)}</dd>
              </div>
              {typeof cart.pricing.discount_amount === 'number' && cart.pricing.discount_amount > 0 && (
                <div className="flex justify-between text-[#15803D]">
                  <dt>{cart.pricing.discount_label || 'Discount'}</dt>
                  <dd className="tabular-nums">−{formatINR(cart.pricing.discount_amount)}</dd>
                </div>
              )}
              <div className="flex justify-between text-[#57534E]">
                <dt>Delivery fee ({cart.pricing.distance_km} km)</dt>
                <dd className="tabular-nums">
                  {cart.pricing.delivery_fee === 0 ? 'Free' : formatINR(cart.pricing.delivery_fee)}
                </dd>
              </div>
              <div className="flex justify-between text-[#57534E]">
                <dt>Packaging fee</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.packaging_fee)}</dd>
              </div>
              <div className="flex justify-between text-[#57534E]">
                <dt>GST ({Math.round((cart.pricing.gst_rate ?? 0.05) * 100)}%)</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.taxes)}</dd>
              </div>
              <div className="flex justify-between border-t border-[#E6E0D5] pt-3 text-xl font-semibold text-[#1C1917]">
                <dt>Final payable total</dt>
                <dd className="tabular-nums">{formatINR(cart.pricing.total)}</dd>
              </div>
              {typeof cart.user_budget === 'number' && (
                <div
                  className={`flex items-baseline justify-between gap-2 text-sm font-medium ${
                    cart.within_budget === false ? 'text-[#B91C1C]' : 'text-[#15803D]'
                  }`}
                >
                  <dt>Budget ({formatINR(cart.user_budget)})</dt>
                  <dd className="text-right tabular-nums">
                    {cart.budget_label ??
                      (cart.within_budget === false
                        ? `Exceeds budget by ${formatINR(Math.abs(cart.budget_delta ?? cart.pricing.total - cart.user_budget))}`
                        : `Within budget (${formatINR(Math.max(0, cart.user_budget - cart.pricing.total))} remaining)`)}
                  </dd>
                </div>
              )}
            </dl>

            <p className="mt-3 text-[15px] text-[#57534E]">
              Estimated arrival: <span className="font-medium text-[#1C1917] tabular-nums">{cart.pricing.eta_minutes} min</span>
              {' '}({cart.pricing.prep_minutes} min prep + {cart.pricing.travel_minutes} min travel)
            </p>

            {cart.requires_high_value_confirm && (
              <p className="mt-2 text-sm font-medium text-[#C2410C]">
                Order exceeds ₹2,000 — an extra confirmation step will be required at preview.
              </p>
            )}

            <button
              type="button"
              disabled={busy || !cart.all_items_safe}
              onClick={onProceedToPreview}
              className="tg-btn-primary mt-4 w-full py-3"
            >
              {busy ? 'Validating…' : 'Review Order Preview'}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
