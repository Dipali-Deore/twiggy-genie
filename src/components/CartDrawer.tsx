import { useEffect } from 'react';
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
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
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const hasItems = Boolean(cart && cart.items.length > 0);
  const totalQty = cart ? cart.items.reduce((sum, i) => sum + i.quantity, 0) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-5 lg:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      <button
        type="button"
        aria-label="Close shopping bag"
        onClick={onClose}
        className="fixed inset-0 bg-[#1C1917]/50 backdrop-blur-[2px]"
      />
      <aside
        className={`relative z-10 flex max-h-[92vh] w-full min-w-0 max-w-full flex-col overflow-hidden rounded-t-3xl border border-[#E6E0D5] bg-[#FAF8F4] shadow-[0_24px_70px_rgba(28,25,23,0.34)] sm:max-h-[90vh] sm:max-w-lg sm:rounded-3xl md:max-w-2xl ${
          hasItems ? 'lg:max-w-[1040px]' : 'lg:max-w-[560px]'
        }`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#E6E0D5] bg-white px-5 py-4 sm:px-7">
          <div className="flex min-w-0 items-center gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF1EB] text-[#F45B11]"
            >
              <ShoppingBag className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2
                  id="cart-drawer-title"
                  className="font-sans text-[1.4rem] font-extrabold leading-tight tracking-tight text-[#1C1917] sm:text-[1.6rem]"
                >
                  Your Bag
                </h2>
                {hasItems && (
                  <span className="inline-flex items-center rounded-full bg-[#FFF1EB] px-2.5 py-0.5 text-[0.875rem] font-bold text-[#C2410C] tabular-nums">
                    {totalQty} {totalQty === 1 ? 'item' : 'items'}
                  </span>
                )}
              </div>
              {cart?.restaurant && (
                <p className="mt-0.5 truncate text-[0.95rem] font-medium text-[#44403C]">
                  {cart.restaurant.name} · {cart.restaurant.city}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#D6CFC2] bg-white text-[#1C1917] transition-colors hover:border-[#1C1917] hover:bg-[#FAF8F4]"
            aria-label="Close bag"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-5 sm:px-7 sm:py-6">
          {!hasItems ? (
            <div className="flex flex-col items-center justify-center px-4 py-10 text-center sm:py-14">
              <span
                aria-hidden="true"
                className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FFF1EB] text-[#F45B11]"
              >
                <ShoppingBag className="h-8 w-8" />
              </span>
              <p className="mt-5 font-sans text-2xl font-extrabold text-[#1C1917]">
                Your bag is empty
              </p>
              <p className="mt-2 max-w-md text-base leading-relaxed text-[#44403C]">
                Ask Genie for a tailored meal or browse open restaurants across 6 Indian cities.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBrowse();
                }}
                className="mt-7 inline-flex min-h-[54px] items-center justify-center rounded-2xl bg-[#F45B11] px-8 py-3 text-base font-bold text-white shadow-[0_6px_18px_rgba(244,91,17,0.28)] transition-colors hover:bg-[#D94A08]"
              >
                Explore Restaurants
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)] lg:items-start lg:gap-6">
              {/* Left Column: Items, controls, safety & allergen checks */}
              <div className="min-w-0 space-y-4">
                {/* Items card */}
                <div className="overflow-hidden rounded-2xl border border-[#E6E0D5] bg-white shadow-[0_1px_3px_rgba(28,25,23,0.04)]">
                  <div className="divide-y divide-[#E6E0D5]">
                    {cart?.items.map((item) => {
                      const isVeg = item.veg_type === 'veg';
                      const isEgg = item.veg_type === 'egg';
                      return (
                        <div
                          key={item.dish_id}
                          className="flex flex-col gap-3.5 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:p-5"
                        >
                          <div className="min-w-0 flex-1 break-words">
                            <div className="flex items-start gap-2.5">
                              <span
                                aria-hidden="true"
                                className={`mt-1.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border-2 ${
                                  isVeg
                                    ? 'border-[#15803D]'
                                    : isEgg
                                    ? 'border-[#B45309]'
                                    : 'border-[#B91C1C]'
                                }`}
                              >
                                <span
                                  className={`h-2 w-2 rounded-full ${
                                    isVeg
                                      ? 'bg-[#15803D]'
                                      : isEgg
                                      ? 'bg-[#B45309]'
                                      : 'bg-[#B91C1C]'
                                  }`}
                                />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-[1.1rem] font-bold leading-snug text-[#1C1917]">
                                  {item.name}
                                </p>
                                <p className="mt-0.5 text-[0.9rem] text-[#44403C]">
                                  <span
                                    className={`font-semibold ${
                                      isVeg
                                        ? 'text-[#15803D]'
                                        : isEgg
                                        ? 'text-[#B45309]'
                                        : 'text-[#B91C1C]'
                                    }`}
                                  >
                                    {isVeg
                                      ? item.jain_friendly
                                        ? 'Jain Veg'
                                        : 'Veg'
                                      : isEgg
                                      ? 'Egg'
                                      : 'Non-Veg'}
                                  </span>
                                  {' · '}
                                  <span className="font-mono text-[0.85rem] text-[#5E5852]">
                                    {item.dish_id}
                                  </span>
                                  {' · '}
                                  <span className="font-medium tabular-nums">
                                    {formatINR(item.unit_price)} each
                                  </span>
                                </p>
                              </div>
                            </div>

                            <div className="pl-6.5">
                              {(() => {
                                const excludesEgg = cart.allergens_checked.some(
                                  (a) => a.trim().toLowerCase() === 'egg'
                                );
                                if (item.allergen_conflicts.includes('egg')) {
                                  return (
                                    <p className="mt-1.5 text-[0.875rem] font-semibold text-[#B91C1C]">
                                      Explicit egg conflict (
                                      {item.allergen_conflicts.map(formatAllergenLabel).join(', ')})
                                    </p>
                                  );
                                }
                                if (item.allergen_conflicts.length > 0) {
                                  return (
                                    <p className="mt-1.5 text-[0.875rem] font-semibold text-[#B91C1C]">
                                      Explicit allergen conflict:{' '}
                                      {item.allergen_conflicts.map(formatAllergenLabel).join(', ')}
                                    </p>
                                  );
                                }
                                if (item.allergen_status === 'missing_data') {
                                  return (
                                    <p className="mt-1.5 text-[0.875rem] font-medium text-[#92400E]">
                                      {excludesEgg
                                        ? 'Egg status unverified — metadata missing or incomplete'
                                        : 'Allergen metadata missing or incomplete (unverified)'}
                                    </p>
                                  );
                                }
                                if (item.allergens.length > 0) {
                                  return (
                                    <p className="mt-1.5 text-[0.875rem] text-[#44403C]">
                                      Listed allergens:{' '}
                                      {item.allergens.map(formatAllergenLabel).join(', ')}
                                      {excludesEgg
                                        ? ' · No egg listed, but unverified — Egg status unverified'
                                        : ''}
                                    </p>
                                  );
                                }
                                return (
                                  <p className="mt-1.5 text-[0.875rem] font-medium text-[#92400E]">
                                    {excludesEgg
                                      ? 'Egg status unverified — no egg listed, confirm with restaurant'
                                      : 'No allergens listed (unverified — confirm with restaurant)'}
                                  </p>
                                );
                              })()}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center justify-between gap-4 pl-6.5 sm:flex-col sm:items-end sm:gap-2 sm:pl-0">
                            <p className="text-[1.125rem] font-extrabold tabular-nums text-[#1C1917]">
                              {formatINR(item.line_total)}
                            </p>
                            <div className="flex items-center overflow-hidden rounded-xl border border-[#F45B11]/40 bg-[#FFF8F5]">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                                className="flex h-10 w-10 items-center justify-center text-[#C2410C] transition-colors hover:bg-[#FFF1EB] disabled:opacity-40"
                                aria-label={`Decrease ${item.name}`}
                              >
                                <Minus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                              </button>
                              <span className="w-9 text-center text-base font-extrabold tabular-nums text-[#1C1917]">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                                className="flex h-10 w-10 items-center justify-center text-[#C2410C] transition-colors hover:bg-[#FFF1EB] disabled:opacity-40"
                                aria-label={`Increase ${item.name}`}
                              >
                                <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Free delivery hint & Clear bag */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {cart &&
                  typeof cart.pricing.free_delivery_threshold === 'number' &&
                  cart.pricing.subtotal > 0 &&
                  cart.pricing.subtotal < cart.pricing.free_delivery_threshold ? (
                    <p className="rounded-xl border border-[#F45B11]/25 bg-[#FFF1EB] px-3.5 py-2 text-[0.9rem] font-semibold text-[#9A3412] tabular-nums">
                      Add {formatINR(cart.pricing.free_delivery_threshold - cart.pricing.subtotal)}{' '}
                      more for free delivery.
                    </p>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onClearCart}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-[0.92rem] font-semibold text-[#57534E] transition-colors hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Clear bag
                  </button>
                </div>

                {/* Compliance & allergen status */}
                {cart && cart.all_items_safe ? (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-2.5 rounded-xl border border-[#E6E0D5] bg-white px-4 py-3 text-[0.9rem] leading-snug text-[#44403C]">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
                      <span>
                        Diet checked for{' '}
                        <strong className="font-bold uppercase text-[#1C1917]">
                          {cart.diet_checked}
                        </strong>
                        {cart.allergens_checked.length > 0
                          ? ` · excluding ${cart.allergens_checked.map(formatAllergenLabel).join(', ')} (dataset declarations unverified)`
                          : ' · no allergen exclusions selected'}
                        .
                      </span>
                    </div>
                    {cart.allergen_verification_warning && (
                      <div className="rounded-xl border border-[#B45309]/35 bg-[#FFFBEB] px-4 py-3 text-[0.875rem] leading-relaxed text-[#78350F]">
                        {cart.allergen_verification_warning}
                      </div>
                    )}
                    {cart.cross_contact_warning && (
                      <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-4 py-3 text-[0.875rem] leading-relaxed text-[#7C2D12]">
                        {cart.cross_contact_warning}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div
                      role="alert"
                      className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] p-3.5 text-[0.9rem] leading-relaxed text-[#991B1B]"
                    >
                      <div className="flex items-center gap-2 font-bold">
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Order blocked — profile or allergen conflict
                      </div>
                      <ul className="mt-1.5 list-disc space-y-1 pl-5">
                        {cart?.validation_issues.map((issue, idx) => (
                          <li key={idx}>{issue}</li>
                        ))}
                      </ul>
                    </div>
                    {cart?.allergen_verification_warning && (
                      <div className="rounded-xl border border-[#B45309]/35 bg-[#FFFBEB] px-4 py-3 text-[0.875rem] leading-relaxed text-[#78350F]">
                        {cart.allergen_verification_warning}
                      </div>
                    )}
                    {cart?.cross_contact_warning && (
                      <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-4 py-3 text-[0.875rem] leading-relaxed text-[#7C2D12]">
                        {cart.cross_contact_warning}
                      </div>
                    )}
                  </div>
                )}

                {/* Lower-cost suggestions when over budget */}
                {cart &&
                  cart.within_budget === false &&
                  Array.isArray(cart.cheaper_alternatives) &&
                  cart.cheaper_alternatives.length > 0 && (
                    <div className="rounded-2xl border border-[#E6E0D5] bg-white p-4">
                      <p className="text-[0.9rem] font-bold text-[#1C1917]">
                        Lower-cost options (est. final total incl. fees &amp; GST)
                      </p>
                      <ul className="mt-2 space-y-1.5 text-[0.875rem] text-[#44403C]">
                        {cart.cheaper_alternatives.slice(0, 3).map((alt) => (
                          <li
                            key={`${alt.restaurant_id}-${alt.dish_id}`}
                            className="flex items-baseline justify-between gap-3"
                          >
                            <span className="truncate">
                              <strong className="font-semibold text-[#1C1917]">
                                {alt.dish_name}
                              </strong>
                              {' · '}
                              {alt.same_restaurant ? 'Same kitchen' : alt.restaurant_name}
                            </span>
                            <span
                              className={`shrink-0 font-bold tabular-nums ${
                                alt.within_budget ? 'text-[#15803D]' : 'text-[#44403C]'
                              }`}
                            >
                              {formatINR(alt.estimated_final_total)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>

              {/* Right Column: Bill Details + Desktop CTA */}
              {cart && (
                <div className="min-w-0 space-y-4 lg:sticky lg:top-0">
                  <div className="rounded-2xl border border-[#E6E0D5] bg-white p-5 shadow-[0_1px_3px_rgba(28,25,23,0.04)]">
                    <h3 className="font-sans text-[0.875rem] font-bold uppercase tracking-wider text-[#5E5852]">
                      Bill Details
                    </h3>
                    <dl className="mt-3.5 space-y-2.5 text-[0.95rem]">
                      <div className="flex justify-between gap-3 text-[#44403C]">
                        <dt>Items subtotal</dt>
                        <dd className="font-semibold tabular-nums text-[#1C1917]">
                          {formatINR(cart.pricing.subtotal)}
                        </dd>
                      </div>
                      {typeof cart.pricing.discount_amount === 'number' &&
                        cart.pricing.discount_amount > 0 && (
                          <div className="flex justify-between gap-3 font-medium text-[#15803D]">
                            <dt>{cart.pricing.discount_label || 'Discount'}</dt>
                            <dd className="tabular-nums">
                              −{formatINR(cart.pricing.discount_amount)}
                            </dd>
                          </div>
                        )}
                      <div className="flex justify-between gap-3 text-[#44403C]">
                        <dt>Delivery fee ({cart.pricing.distance_km} km)</dt>
                        <dd className="font-semibold tabular-nums text-[#1C1917]">
                          {cart.pricing.delivery_fee === 0
                            ? 'Free'
                            : formatINR(cart.pricing.delivery_fee)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3 text-[#44403C]">
                        <dt>Packaging fee</dt>
                        <dd className="font-semibold tabular-nums text-[#1C1917]">
                          {formatINR(cart.pricing.packaging_fee)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3 text-[#44403C]">
                        <dt>GST ({Math.round((cart.pricing.gst_rate ?? 0.05) * 100)}%)</dt>
                        <dd className="font-semibold tabular-nums text-[#1C1917]">
                          {formatINR(cart.pricing.taxes)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 border-t border-[#E6E0D5] pt-3.5">
                        <dt className="text-[1.05rem] font-extrabold text-[#1C1917]">
                          Final payable total
                        </dt>
                        <dd className="text-[1.35rem] font-extrabold tabular-nums text-[#1C1917]">
                          {formatINR(cart.pricing.total)}
                        </dd>
                      </div>
                      {typeof cart.user_budget === 'number' && (
                        <div
                          className={`flex items-baseline justify-between gap-2 rounded-xl px-3.5 py-2.5 text-[0.875rem] font-semibold ${
                            cart.within_budget === false
                              ? 'bg-[#FEF2F2] text-[#B91C1C]'
                              : 'bg-[#F0FDF4] text-[#15803D]'
                          }`}
                        >
                          <dt className="shrink-0">Budget ({formatINR(cart.user_budget)})</dt>
                          <dd className="text-right tabular-nums">
                            {cart.budget_label ??
                              (cart.within_budget === false
                                ? `Exceeds by ${formatINR(
                                    Math.abs(
                                      cart.budget_delta ?? cart.pricing.total - cart.user_budget
                                    )
                                  )}`
                                : `Within budget (${formatINR(
                                    Math.max(0, cart.user_budget - cart.pricing.total)
                                  )} left)`)}
                          </dd>
                        </div>
                      )}
                    </dl>

                    <p className="mt-4 flex items-start gap-2 text-[0.9rem] leading-snug text-[#44403C]">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#F45B11]" aria-hidden="true" />
                      <span>
                        Estimated arrival:{' '}
                        <strong className="font-bold text-[#1C1917] tabular-nums">
                          {cart.pricing.eta_minutes} min
                        </strong>{' '}
                        ({cart.pricing.prep_minutes}m prep + {cart.pricing.travel_minutes}m travel)
                      </span>
                    </p>

                    {cart.requires_high_value_confirm && (
                      <p className="mt-3 rounded-xl bg-[#FFF1EB] px-3.5 py-2 text-[0.875rem] font-semibold text-[#C2410C]">
                        Order exceeds ₹2,000 — an extra confirmation step will be required at
                        preview.
                      </p>
                    )}

                    {/* Primary action directly inside right column on desktop */}
                    <button
                      type="button"
                      disabled={busy || !cart.all_items_safe}
                      onClick={onProceedToPreview}
                      className="mt-5 hidden min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl bg-[#F45B11] px-5 py-3 text-base font-bold text-white shadow-[0_6px_20px_rgba(244,91,17,0.3)] transition-colors duration-150 hover:bg-[#D94A08] disabled:cursor-not-allowed disabled:bg-[#E6E0D5] disabled:text-[#5E5852] disabled:shadow-none lg:flex"
                    >
                      <span>{busy ? 'Validating…' : 'Review Order Preview'}</span>
                      <span className="font-extrabold tabular-nums">
                        {formatINR(cart.pricing.total)}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Primary Footer Action (mobile/tablet only) */}
        {hasItems && cart && (
          <div className="shrink-0 border-t border-[#E6E0D5] bg-white px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
            <button
              type="button"
              disabled={busy || !cart.all_items_safe}
              onClick={onProceedToPreview}
              className="flex min-h-[54px] w-full items-center justify-between gap-4 rounded-2xl bg-[#F45B11] px-6 py-3 text-base font-bold text-white shadow-[0_6px_20px_rgba(244,91,17,0.3)] transition-colors duration-150 hover:bg-[#D94A08] disabled:cursor-not-allowed disabled:bg-[#E6E0D5] disabled:text-[#5E5852] disabled:shadow-none"
            >
              <span>{busy ? 'Validating…' : 'Review Order Preview'}</span>
              <span className="font-extrabold tabular-nums">
                {formatINR(cart.pricing.total)}
              </span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
