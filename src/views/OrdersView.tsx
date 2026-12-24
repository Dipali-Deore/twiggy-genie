import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, MapPin, RefreshCw, XCircle } from 'lucide-react';
import { OrderPreviewCard } from '../components/OrderPreviewCard';
import { apiFetch, formatINR, streamSse } from '../lib/api';
import type { OrderPreviewPayload, OrderRecord, OrderStatus } from '../types';

const TRACKING_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'PLACED', label: 'Placed' },
  { status: 'ACCEPTED', label: 'Accepted' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { status: 'DELIVERED', label: 'Delivered' },
];

interface ConfirmViewProps {
  preview: OrderPreviewPayload | null;
  busy: boolean;
  onConfirmPlaceOrder: (
    confirmationId: string,
    confirmHighValue: boolean,
    notes: string,
    confirmOverBudget: boolean
  ) => Promise<string | null>;
  onRefreshPreview: (address?: string) => Promise<void>;
  onBack: () => void;
  onOpenOrder: (orderId: string) => void;
}

export function ConfirmOrderView({
  preview,
  busy,
  onConfirmPlaceOrder,
  onRefreshPreview,
  onBack,
  onOpenOrder,
}: ConfirmViewProps) {
  const [addressDraft, setAddressDraft] = useState(preview?.delivery_address ?? '');
  const [updatingAddr, setUpdatingAddr] = useState(false);

  useEffect(() => {
    if (preview) setAddressDraft(preview.delivery_address);
  }, [preview?.confirmation_id]);

  if (!preview) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-semibold text-[#1C1917]">No active order preview</h1>
        <p className="mt-2 text-sm text-[#57534E]">
          Add dishes to your bag and click Review Order Preview to generate a single-use confirmation code.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-6 rounded-md bg-[#1C1917] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#C2410C]"
        >
          Return to restaurants
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>

      <h1 className="mt-4 font-display text-3xl font-semibold text-[#1C1917]">
        Confirm your order
      </h1>
      <p className="mt-1 text-sm text-[#57534E]">
        Nothing is charged or sent to the kitchen until you explicitly confirm below.
      </p>

      {/* Optional delivery address update */}
      <div className="mt-6 flex flex-wrap items-end gap-2 rounded-md border border-[#E6E0D5] bg-white p-4">
        <div className="min-w-[220px] flex-1">
          <label className="block text-xs font-medium text-[#57534E]">Delivery address</label>
          <input
            type="text"
            value={addressDraft}
            onChange={(e) => setAddressDraft(e.target.value)}
            className="mt-1 w-full rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2 text-sm focus:border-[#1C1917] focus:outline-none"
          />
        </div>
        <button
          type="button"
          disabled={updatingAddr || !addressDraft.trim()}
          onClick={async () => {
            setUpdatingAddr(true);
            try {
              await onRefreshPreview(addressDraft.trim());
            } finally {
              setUpdatingAddr(false);
            }
          }}
          className="rounded-md border border-[#1C1917] px-4 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#1C1917] hover:text-white disabled:opacity-50"
        >
          {updatingAddr ? 'Updating…' : 'Update & re-preview'}
        </button>
      </div>

      <div className="mt-6">
        <OrderPreviewCard
          preview={preview}
          busy={busy}
          onConfirmPlaceOrder={async (id, highVal, notes, overBudget) => {
            const orderId = await onConfirmPlaceOrder(id, highVal, notes, overBudget);
            if (orderId) onOpenOrder(orderId);
          }}
          onRequestNewPreview={() => void onRefreshPreview(addressDraft.trim() || undefined)}
          onOpenOrder={onOpenOrder}
        />
      </div>
    </div>
  );
}

interface OrdersViewProps {
  token: string;
  orders: OrderRecord[];
  selectedOrderId: string | null;
  onSelectOrder: (id: string | null) => void;
  onOrdersUpdated: () => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function OrdersView({
  token,
  orders,
  selectedOrderId,
  onSelectOrder,
  onOrdersUpdated,
  onNotify,
}: OrdersViewProps) {
  const [liveOrder, setLiveOrder] = useState<OrderRecord | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Sync live SSE stream for selected order
  useEffect(() => {
    if (!selectedOrderId) {
      setLiveOrder(null);
      return;
    }
    const existing = orders.find((o) => o.id === selectedOrderId) ?? null;
    setLiveOrder(existing);

    const controller = new AbortController();
    void streamSse(`/api/orders/${selectedOrderId}/stream`, {
      token,
      signal: controller.signal,
      onEvent: (event, data) => {
        if (event === 'status') {
          setLiveOrder(data as OrderRecord);
          onOrdersUpdated();
        }
      },
    }).catch(() => {});

    return () => {
      controller.abort();
    };
  }, [selectedOrderId, token]);

  const handleCancel = async (orderId: string) => {
    setBusyAction(true);
    try {
      const updated = await apiFetch<OrderRecord>(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        token,
        body: JSON.stringify({ reason: 'Cancelled by user from order tracker' }),
      });
      setLiveOrder(updated);
      onOrdersUpdated();
      onNotify(`Order ${orderId} cancelled.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to cancel order.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAdvance = async (orderId: string) => {
    setBusyAction(true);
    try {
      const updated = await apiFetch<OrderRecord>(`/api/orders/${orderId}/advance`, {
        method: 'POST',
        token,
      });
      setLiveOrder(updated);
      onOrdersUpdated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to advance order status.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  if (selectedOrderId && liveOrder) {
    const stepIndex = TRACKING_STEPS.findIndex((s) => s.status === liveOrder.status);
    const isCancelled = liveOrder.status === 'CANCELLED';

    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <button
          type="button"
          onClick={() => onSelectOrder(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917]"
        >
          <ArrowLeft className="h-4 w-4" />
          All orders
        </button>

        <div className="mt-5 flex flex-wrap items-baseline justify-between gap-4 border-b border-[#E6E0D5] pb-5">
          <div>
            <p className="font-mono text-xs font-medium text-[#C2410C]">{liveOrder.id}</p>
            <h1 className="mt-1 font-display text-3xl font-semibold text-[#1C1917]">
              {liveOrder.restaurant_name}
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Placed {new Date(liveOrder.created_at).toLocaleString()} · ETA{' '}
              <span className="tabular-nums font-medium text-[#1C1917]">{liveOrder.eta_minutes} min</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {liveOrder.can_cancel && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleCancel(liveOrder.id)}
                className="rounded-md border border-[#B91C1C]/40 px-3.5 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-40"
              >
                Cancel order
              </button>
            )}
            {liveOrder.status !== 'DELIVERED' && liveOrder.status !== 'CANCELLED' && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleAdvance(liveOrder.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-white px-3.5 py-2 text-xs font-medium text-[#1C1917] hover:border-[#1C1917] disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Advance status
              </button>
            )}
          </div>
        </div>

        {/* Status Tracker */}
        <div className="mt-6 rounded-md border border-[#E6E0D5] bg-white p-6">
          {isCancelled ? (
            <div className="flex items-start gap-3 text-[#B91C1C]">
              <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">Order cancelled</p>
                <p className="mt-0.5 text-sm text-[#57534E]">
                  {liveOrder.cancelled_reason ?? 'Cancelled by user.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-5">
              {TRACKING_STEPS.map((step, i) => {
                const done = i <= stepIndex;
                return (
                  <div key={step.status} className="relative">
                    <div
                      className={`h-1.5 w-full rounded-full ${
                        done ? 'bg-[#C2410C]' : 'bg-[#E6E0D5]'
                      }`}
                    />
                    <p
                      className={`mt-2.5 text-xs font-semibold ${
                        done ? 'text-[#1C1917]' : 'text-[#78716C]'
                      }`}
                    >
                      {step.label}
                    </p>
                    {i === stepIndex && (
                      <p className="mt-0.5 text-[11px] text-[#C2410C]">Current</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Timeline */}
          <ul className="mt-6 divide-y divide-[#E6E0D5] border-t border-[#E6E0D5] pt-2 text-xs">
            {[...liveOrder.timeline].reverse().map((ev, i) => (
              <li key={i} className="flex items-start justify-between gap-4 py-2.5">
                <div className="flex items-start gap-2">
                  {ev.status === 'CANCELLED' ? (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 text-[#B91C1C]" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-[#15803D]" />
                  )}
                  <div>
                    <p className="font-semibold text-[#1C1917]">{ev.status.replace(/_/g, ' ')}</p>
                    <p className="text-[#57534E]">{ev.note}</p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-[#78716C]">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Receipt */}
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-md border border-[#E6E0D5] bg-white p-5">
            <h2 className="font-display text-lg font-semibold text-[#1C1917]">Items</h2>
            <ul className="mt-3 divide-y divide-[#E6E0D5] text-sm">
              {liveOrder.items.map((item) => (
                <li key={item.id} className="flex justify-between py-2.5">
                  <span>
                    <strong className="tabular-nums">{item.quantity}×</strong> {item.dish_name}
                  </span>
                  <span className="tabular-nums font-medium">{formatINR(item.line_total)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-md border border-[#E6E0D5] bg-white p-5 text-sm">
            <h2 className="font-display text-lg font-semibold text-[#1C1917]">Summary</h2>
            <dl className="mt-3 space-y-1.5 text-xs text-[#57534E]">
              <div className="flex justify-between">
                <dt>Subtotal</dt>
                <dd className="tabular-nums">{formatINR(liveOrder.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Delivery ({liveOrder.distance_km} km)</dt>
                <dd className="tabular-nums">{formatINR(liveOrder.delivery_fee)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Packaging fee</dt>
                <dd className="tabular-nums">{formatINR(liveOrder.packaging_fee)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Taxes (GST 5%)</dt>
                <dd className="tabular-nums">{formatINR(liveOrder.taxes)}</dd>
              </div>
              <div className="flex justify-between border-t border-[#E6E0D5] pt-2 text-base font-semibold text-[#1C1917]">
                <dt>Final Total</dt>
                <dd className="tabular-nums">{formatINR(liveOrder.total)}</dd>
              </div>
            </dl>
            <p className="mt-4 flex items-start gap-2 text-xs text-[#57534E]">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C2410C]" />
              {liveOrder.delivery_address}
            </p>
            <p className="mt-2 font-mono text-[11px] text-[#78716C]">
              Confirmation ref: {liveOrder.confirmation_id}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="border-b border-[#E6E0D5] pb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C2410C]">
          Order History & Tracking
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-[#1C1917]">Your orders</h1>
      </div>

      {orders.length === 0 ? (
        <div className="py-20 text-center text-sm text-[#78716C]">
          No orders yet. Ask Genie or browse restaurants to place your first order.
        </div>
      ) : (
        <div className="mt-6 divide-y divide-[#E6E0D5] rounded-md border border-[#E6E0D5] bg-white">
          {orders.map((order) => (
            <button
              key={order.id}
              type="button"
              onClick={() => onSelectOrder(order.id)}
              className="flex w-full flex-wrap items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#FAF8F4]"
            >
              <div>
                <p className="font-mono text-xs text-[#78716C]">{order.id}</p>
                <p className="mt-0.5 font-display text-lg font-semibold text-[#1C1917]">
                  {order.restaurant_name}
                </p>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  {order.items.map((i) => `${i.quantity}× ${i.dish_name}`).join(', ')}
                </p>
              </div>
              <div className="text-right">
                <p className="text-base font-semibold tabular-nums text-[#1C1917]">
                  {formatINR(order.total)}
                </p>
                <p
                  className={`mt-0.5 text-xs font-semibold ${
                    order.status === 'CANCELLED'
                      ? 'text-[#B91C1C]'
                      : order.status === 'DELIVERED'
                      ? 'text-[#15803D]'
                      : 'text-[#C2410C]'
                  }`}
                >
                  {order.status.replace(/_/g, ' ')}
                </p>
                <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-[#78716C]">
                  <Clock className="h-3 w-3" />
                  {new Date(order.created_at).toLocaleDateString()}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
