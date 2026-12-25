import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { OrderPreviewPayload } from '../types';
import { formatAllergenDisclaimer, formatAllergenLabel, formatINR } from '../lib/api';

interface OrderPreviewCardProps {
  preview: OrderPreviewPayload;
  busy?: boolean;
  placedOrderId?: string | null;
  onConfirmPlaceOrder: (
    confirmationId: string,
    confirmHighValue: boolean,
    notes: string,
    confirmOverBudget: boolean
  ) => void;
  onOpenOrder?: (orderId: string) => void;
  onRequestNewPreview?: () => void;
}

function formatRemaining(msLeft: number): string {
  const totalSec = Math.max(0, Math.floor(msLeft / 1000));
  if (totalSec <= 60) {
    return `${totalSec}s`;
  }
  const mins = Math.ceil(totalSec / 60);
  return `~${mins} min`;
}

export function OrderPreviewCard({
  preview,
  busy = false,
  placedOrderId = null,
  onConfirmPlaceOrder,
  onOpenOrder,
  onRequestNewPreview,
}: OrderPreviewCardProps) {
  const [highValueAck, setHighValueAck] = useState(false);
  const [budgetAck, setBudgetAck] = useState(false);
  const [notes, setNotes] = useState('');
  const [nowClientMs, setNowClientMs] = useState(() => Date.now());

  // Compute clock offset between server_now and client clock at preview render time
  // so device clock skew cannot falsely expire a freshly issued preview.
  const serverOffsetMs = useMemo(() => {
    if (!preview.server_now) return 0;
    const serverMs = new Date(preview.server_now).getTime();
    if (!Number.isFinite(serverMs)) return 0;
    return serverMs - Date.now();
  }, [preview.confirmation_id, preview.server_now]);

  useEffect(() => {
    setHighValueAck(false);
    setBudgetAck(false);
    setNowClientMs(Date.now());
  }, [preview.confirmation_id]);

  const expiresMs = new Date(preview.expires_at).getTime();
  const effectiveNowMs = nowClientMs + serverOffsetMs;
  const msLeft = Number.isFinite(expiresMs) ? expiresMs - effectiveNowMs : 0;
  const isExpired = !Number.isFinite(msLeft) || msLeft <= 0;

  useEffect(() => {
    if (isExpired || placedOrderId) return;
    const intervalMs = msLeft <= 65_000 ? 1000 : 15_000;
    const timer = window.setInterval(() => {
      setNowClientMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isExpired, msLeft, placedOrderId]);

  const hasAllergenExclusions = preview.allergens_checked.length > 0;
  const hasUnverifiedItems = preview.items.some(
    (item) =>
      item.allergen_status === 'unverified_none_listed' ||
      item.allergen_status === 'missing_data' ||
      item.allergen_status === 'unknown_untracked' ||
      item.allergens.length === 0
  );

  if (placedOrderId) {
    return (
      <div className="rounded-md border border-[#15803D]/30 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
            <div>
              <p className="text-sm font-semibold text-[#1C1917]">
                Order confirmed · <span className="font-mono">{placedOrderId}</span>
              </p>
              <p className="mt-1 text-xs text-[#57534E]">
                {preview.restaurant.name} · Total {formatINR(preview.pricing.total)} · ETA{' '}
                {preview.pricing.eta_minutes} min
              </p>
            </div>
          </div>
          {onOpenOrder && (
            <button
              type="button"
              onClick={() => onOpenOrder(placedOrderId)}
              className="shrink-0 rounded-md bg-[#1C1917] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#C2410C]"
            >
              Track order
            </button>
          )}
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-md border border-[#B45309]/35 bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#92400E]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{formatAllergenDisclaimer(preview.allergens_checked)}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 max-w-full rounded-md border border-[#E6E0D5] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E6E0D5] pb-3.5">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-[#C2410C]">
            Order Preview · Explicit Confirmation Required
          </p>
          <h3 className="mt-1 break-words font-display text-xl font-semibold text-[#1C1917]">
            {preview.restaurant.name}
          </h3>
          <p className="mt-0.5 text-xs text-[#57534E]">
            {preview.restaurant.city} · {preview.restaurant.cuisine} ·{' '}
            <span className="font-mono">{preview.restaurant.id}</span>
          </p>
        </div>
        <div className="min-w-0 sm:text-right">
          <p className="break-all font-mono text-xs font-medium text-[#1C1917]">
            {preview.confirmation_id}
          </p>
          <p
            className={`mt-0.5 flex items-center gap-1 text-[11px] tabular-nums sm:justify-end ${
              isExpired ? 'font-medium text-[#B91C1C]' : 'text-[#78716C]'
            }`}
          >
            <Clock className="h-3 w-3 shrink-0" />
            {isExpired
              ? 'Preview expired — generate a new preview'
              : `Single-use · expires in ${formatRemaining(msLeft)}`}
          </p>
        </div>
      </div>

      {/* Items */}
      <ul className="divide-y divide-[#E6E0D5] py-2 text-sm">
        {preview.items.map((item) => {
          const itemUnverified =
            item.allergen_status === 'unverified_none_listed' ||
            item.allergen_status === 'missing_data' ||
            item.allergen_status === 'unknown_untracked' ||
            item.allergens.length === 0;
          return (
            <li key={item.dish_id} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0 flex-1 break-words">
                  <span className="font-medium tabular-nums text-[#1C1917]">
                    {item.quantity}×
                  </span>{' '}
                  <span className="text-[#1C1917]">{item.name}</span>
                  <span className="ml-2 font-mono text-[11px] text-[#78716C]">{item.dish_id}</span>
                </div>
                <span className="shrink-0 tabular-nums font-medium text-[#1C1917]">
                  {formatINR(item.line_total)}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#78716C]">
                {formatINR(item.unit_price)} each
                {(() => {
                  const excludesEgg = preview.allergens_checked.some(
                    (a) => a.trim().toLowerCase() === 'egg'
                  );
                  if (item.allergen_status === 'missing_data') {
                    return excludesEgg
                      ? ' · Egg status unverified — metadata missing or incomplete'
                      : ' · Allergen metadata missing (unverified)';
                  }
                  if (item.allergens.length > 0) {
                    return ` · Listed allergens: ${item.allergens.map(formatAllergenLabel).join(', ')}${
                      excludesEgg
                        ? ' · No egg listed, but unverified — Egg status unverified'
                        : itemUnverified && hasAllergenExclusions
                          ? ' · confirm with restaurant'
                          : ''
                    }`;
                  }
                  return excludesEgg
                    ? ' · Egg status unverified — no egg listed, confirm with restaurant'
                    : ` · No allergens listed (unverified)${hasAllergenExclusions ? ' · confirm with restaurant' : ''}`;
                })()}
              </p>
            </li>
          );
        })}
      </ul>

      {/* Pricing */}
      <dl className="space-y-1.5 border-t border-[#E6E0D5] pt-3 text-xs text-[#57534E]">
        <div className="flex justify-between">
          <dt>Items subtotal</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.subtotal)}</dd>
        </div>
        {typeof preview.pricing.discount_amount === 'number' && preview.pricing.discount_amount > 0 && (
          <div className="flex justify-between text-[#15803D]">
            <dt>{preview.pricing.discount_label || 'Discount'}</dt>
            <dd className="tabular-nums">−{formatINR(preview.pricing.discount_amount)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt>Delivery fee ({preview.pricing.distance_km} km)</dt>
          <dd className="tabular-nums">
            {preview.pricing.delivery_fee === 0 ? 'Free' : formatINR(preview.pricing.delivery_fee)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>Packaging fee</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.packaging_fee)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>GST ({Math.round((preview.pricing.gst_rate ?? 0.05) * 100)}%)</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.taxes)}</dd>
        </div>
        <div className="flex justify-between border-t border-[#E6E0D5] pt-2 text-base font-semibold text-[#1C1917]">
          <dt>Final payable total</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.total)}</dd>
        </div>
        {typeof preview.user_budget === 'number' && (
          <div
            className={`flex items-baseline justify-between gap-2 pt-1 text-[11px] font-medium ${
              preview.within_budget === false ? 'text-[#B91C1C]' : 'text-[#15803D]'
            }`}
          >
            <dt>Saved budget ({formatINR(preview.user_budget)})</dt>
            <dd className="text-right tabular-nums">
              {preview.budget_label ??
                (preview.within_budget === false
                  ? `Exceeds budget by ${formatINR(Math.abs(preview.budget_delta ?? preview.pricing.total - preview.user_budget))}`
                  : `Within budget (${formatINR(Math.max(0, preview.user_budget - preview.pricing.total))} remaining)`)}
            </dd>
          </div>
        )}
      </dl>

      {preview.within_budget === false &&
        Array.isArray(preview.cheaper_alternatives) &&
        preview.cheaper_alternatives.length > 0 && (
          <div className="mt-3 rounded-md border border-[#E6E0D5] bg-[#FAF8F4] p-3 text-xs">
            <p className="font-semibold text-[#1C1917]">
              Cheaper options (est. final total incl. fees &amp; GST)
            </p>
            <ul className="mt-1.5 space-y-1 text-[11px] text-[#57534E]">
              {preview.cheaper_alternatives.slice(0, 3).map((alt) => (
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

      {/* Address & Allergen status */}
      <div className="mt-4 space-y-2 border-t border-[#E6E0D5] pt-3 text-xs text-[#57534E]">
        <p className="flex items-start gap-2">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C2410C]" />
          <span className="min-w-0 break-words">
            Delivering to <span className="font-medium text-[#1C1917]">{preview.delivery_address}</span>
          </span>
        </p>
        <p className="flex items-start gap-2">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#57534E]" />
          <span>
            Estimated delivery in <strong className="text-[#1C1917] tabular-nums">{preview.pricing.eta_minutes} min</strong>
            {' '}({preview.pricing.prep_minutes} min prep + {preview.pricing.travel_minutes} min travel)
          </span>
        </p>
        <p className="flex items-start gap-2 text-[#57534E]">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" />
          <span>
            Diet check: <strong className="uppercase text-[#1C1917]">{preview.diet_checked}</strong>
            {hasAllergenExclusions
              ? ` · Excluding ${preview.allergens_checked.map(formatAllergenLabel).join(', ')} (menu declarations unverified)`
              : hasUnverifiedItems
                ? ' · Allergen metadata is unverified'
                : ''}
            {preview.prompt_injection_blocked ? ' · untrusted metadata neutralized' : ''}
          </span>
        </p>
      </div>

      {preview.allergen_verification_warning && (
        <div className="mt-3 flex items-start gap-2 rounded-md border border-[#B45309]/35 bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{preview.allergen_verification_warning}</span>
        </div>
      )}

      {preview.cross_contact_warning && (
        <div className="mt-2.5 flex items-start gap-2 rounded-md border border-[#C2410C]/35 bg-[#FFF1EB] p-3 text-xs text-[#9A3412]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{preview.cross_contact_warning}</span>
        </div>
      )}

      {preview.requires_budget_confirm && preview.budget_warning && (
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-md border border-[#C2410C]/40 bg-[#FFF1EB] p-3 text-xs text-[#9A3412]">
          <input
            type="checkbox"
            checked={budgetAck}
            onChange={(e) => setBudgetAck(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#C2410C]"
          />
          <span>
            <span className="font-semibold block">Budget approval required</span>
            <span className="mt-0.5 block">{preview.budget_warning}</span>
          </span>
        </label>
      )}

      {!preview.requires_budget_confirm && preview.budget_warning && (
        <div className="mt-3 rounded-md border border-[#C2410C]/30 bg-[#FFF1EB] p-3 text-xs text-[#9A3412]">
          {preview.budget_warning}
        </div>
      )}

      {preview.requires_high_value_confirm && (
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-md border border-[#C2410C] bg-[#FFF1EB] p-3 text-xs text-[#9A3412]">
          <input
            type="checkbox"
            checked={highValueAck}
            onChange={(e) => setHighValueAck(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#C2410C]"
          />
          <span>
            <span className="flex items-center gap-1 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5" />
              Extra confirmation required (&gt; ₹2,000)
            </span>
            <span className="mt-0.5 block">
              I explicitly confirm placing this high-value order for{' '}
              <strong className="tabular-nums">{formatINR(preview.pricing.total)}</strong>.
            </span>
          </span>
        </label>
      )}

      <div className="mt-4">
        <label
          htmlFor={`order-notes-${preview.confirmation_id}`}
          className="block text-xs font-medium text-[#57534E]"
        >
          Kitchen / delivery note (optional)
        </label>
        <input
          id={`order-notes-${preview.confirmation_id}`}
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Ring bell twice, cutlery optional"
          className="tg-input mt-1 bg-[#FAF8F4]"
        />
      </div>

      {isExpired && onRequestNewPreview ? (
        <button
          type="button"
          disabled={busy}
          onClick={onRequestNewPreview}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#1C1917] bg-white py-3 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#1C1917] hover:text-white disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" />
          Generate new preview
        </button>
      ) : (
        <button
          type="button"
          disabled={
            busy ||
            isExpired ||
            (Boolean(preview.requires_high_value_confirm) && !highValueAck) ||
            (Boolean(preview.requires_budget_confirm) && !budgetAck)
          }
          onClick={() =>
            onConfirmPlaceOrder(preview.confirmation_id, highValueAck, notes, budgetAck)
          }
          className="mt-4 w-full rounded-md bg-[#C2410C] py-3 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] disabled:cursor-not-allowed disabled:bg-[#E6E0D5] disabled:text-[#78716C]"
        >
          {busy
            ? 'Placing order…'
            : isExpired
              ? 'Preview expired — request a new preview'
              : `Confirm & Place Order · ${formatINR(preview.pricing.total)}`}
        </button>
      )}
    </div>
  );
}
