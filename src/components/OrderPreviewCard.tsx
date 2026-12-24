import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, MapPin, ShieldCheck } from 'lucide-react';
import type { OrderPreviewPayload } from '../types';
import { formatAllergenLabel, formatINR } from '../lib/api';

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
}

export function OrderPreviewCard({
  preview,
  busy = false,
  placedOrderId = null,
  onConfirmPlaceOrder,
  onOpenOrder,
}: OrderPreviewCardProps) {
  const [highValueAck, setHighValueAck] = useState(false);
  const [budgetAck, setBudgetAck] = useState(false);
  const [notes, setNotes] = useState('');

  const expiresDate = new Date(preview.expires_at);
  const msLeft = expiresDate.getTime() - Date.now();
  const isExpired = !Number.isFinite(msLeft) || msLeft <= 0;
  const minutesLeft = isExpired ? 0 : Math.ceil(msLeft / 60000);

  if (placedOrderId) {
    return (
      <div className="rounded-md border border-[#15803D]/30 bg-white p-5">
        <div className="flex items-start justify-between gap-4">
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
      </div>
    );
  }

  return (
    <div className="rounded-md border border-[#E6E0D5] bg-white p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E6E0D5] pb-3.5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#C2410C]">
            Order Preview · Confirmation Required
          </p>
          <h3 className="mt-1 font-display text-xl font-semibold text-[#1C1917]">
            {preview.restaurant.name}
          </h3>
          <p className="mt-0.5 text-xs text-[#57534E]">
            {preview.restaurant.city} · {preview.restaurant.cuisine} ·{' '}
            <span className="font-mono">{preview.restaurant.id}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-xs font-medium text-[#1C1917]">
            {preview.confirmation_id}
          </p>
          <p
            className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${
              isExpired ? 'font-medium text-[#B91C1C]' : 'text-[#78716C]'
            }`}
          >
            <Clock className="h-3 w-3" />
            {isExpired
              ? 'Preview expired — request a new preview'
              : `Single-use · expires in ~${minutesLeft} min`}
          </p>
        </div>
      </div>

      {/* Items */}
      <ul className="divide-y divide-[#E6E0D5] py-2 text-sm">
        {preview.items.map((item) => (
          <li key={item.dish_id} className="flex items-baseline justify-between py-2.5">
            <div>
              <span className="font-medium tabular-nums text-[#1C1917]">
                {item.quantity}×
              </span>{' '}
              <span className="text-[#1C1917]">{item.name}</span>
              <span className="ml-2 font-mono text-[11px] text-[#78716C]">{item.dish_id}</span>
            </div>
            <span className="tabular-nums font-medium text-[#1C1917]">
              {formatINR(item.line_total)}
            </span>
          </li>
        ))}
      </ul>

      {/* Pricing */}
      <dl className="space-y-1.5 border-t border-[#E6E0D5] pt-3 text-xs text-[#57534E]">
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Delivery ({preview.pricing.distance_km} km)</dt>
          <dd className="tabular-nums">
            {preview.pricing.delivery_fee === 0 ? 'Free' : formatINR(preview.pricing.delivery_fee)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>Packaging fee</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.packaging_fee)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Taxes (GST 5%)</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.taxes)}</dd>
        </div>
        <div className="flex justify-between border-t border-[#E6E0D5] pt-2 text-base font-semibold text-[#1C1917]">
          <dt>Final Total</dt>
          <dd className="tabular-nums">{formatINR(preview.pricing.total)}</dd>
        </div>
      </dl>

      {/* Address & Safety summary */}
      <div className="mt-4 space-y-2 border-t border-[#E6E0D5] pt-3 text-xs text-[#57534E]">
        <p className="flex items-start gap-2">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C2410C]" />
          <span>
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
        <p className="flex items-start gap-2 text-[#15803D]">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Verified for <strong className="uppercase">{preview.diet_checked}</strong>
            {preview.allergens_checked.length > 0
              ? ` · free of ${preview.allergens_checked.map(formatAllergenLabel).join(', ')}`
              : ''}
            {preview.prompt_injection_blocked ? ' · untrusted metadata neutralized' : ''}
          </span>
        </p>
      </div>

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
        <label className="block text-xs font-medium text-[#57534E]">
          Kitchen / delivery note (optional)
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Ring bell twice, cutlery optional"
          className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1C1917] focus:border-[#1C1917] focus:outline-none"
        />
      </div>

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
    </div>
  );
}
