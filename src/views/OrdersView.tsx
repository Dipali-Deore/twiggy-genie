import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, MapPin, Package, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { OrderPreviewCard } from '../components/OrderPreviewCard';
import { apiFetch, formatAllergenLabel, formatINR, streamSse } from '../lib/api';
import type { OrderDisplayStatus, OrderPreviewPayload, OrderRecord } from '../types';

const TRACKING_STEPS: Array<{ status: OrderDisplayStatus; label: string }> = [
  { status: 'PLACED', label: 'Order placed' },
  { status: 'ACCEPTED', label: 'Order confirmed' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'READY_FOR_PICKUP', label: 'Ready for pickup' },
  { status: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { status: 'DELIVERED', label: 'Delivered' },
];

const STAGE_LABELS: Record<OrderDisplayStatus, string> = {
  PLACED: 'Order placed',
  ACCEPTED: 'Order confirmed',
  PREPARING: 'Preparing',
  READY_FOR_PICKUP: 'Ready for pickup',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

function getOrderDisplayStatus(order: OrderRecord): OrderDisplayStatus {
  if (order.display_status) return order.display_status;
  if (
    order.status === 'PREPARING' &&
    Array.isArray(order.timeline) &&
    order.timeline.some((ev) => ev.status === 'READY_FOR_PICKUP')
  ) {
    return 'READY_FOR_PICKUP';
  }
  return order.status;
}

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
      <div className="tg-page">
        <div className="tg-card mx-auto max-w-2xl px-6 py-16 text-center">
          <h1 className="tg-title mt-0">
            No active order preview
          </h1>
          <p className="mt-2 text-sm text-[#57534E]">
            Add dishes to your bag and click Review Order Preview to generate a single-use
            confirmation code.
          </p>
          <button type="button" onClick={onBack} className="tg-btn-dark mt-6">
            Return to restaurants
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tg-page">
      <button type="button" onClick={onBack} className="tg-btn-ghost px-0">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back
      </button>

      <div className="tg-page-header mt-2">
        <p className="tg-kicker">Checkout Review</p>
        <h1 className="tg-title">Confirm your order</h1>
        <p className="mt-1.5 text-[15px] text-[#57534E]">
          Nothing is charged or sent to the kitchen until you explicitly confirm below.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8 xl:gap-10">
        <div className="min-w-0 lg:col-span-7">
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

        <aside className="tg-card space-y-4 p-5 sm:p-6 lg:sticky lg:top-24 lg:col-span-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">
              Delivery details
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#57534E]">
              Changing the address recalculates distance, delivery fee, and ETA with a fresh
              single-use confirmation code.
            </p>
          </div>
          <div>
            <label
              htmlFor="confirm-delivery-address"
              className="block text-sm font-medium text-[#57534E]"
            >
              Delivery address
            </label>
            <input
              id="confirm-delivery-address"
              type="text"
              value={addressDraft}
              onChange={(e) => setAddressDraft(e.target.value)}
              className="tg-input mt-1.5 bg-[#FAF8F4]"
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
            className="tg-btn-secondary w-full"
          >
            {updatingAddr ? 'Updating…' : 'Update & re-preview'}
          </button>
          <p className="tg-notice-warn">
            Verify all items, final payable total, and allergen notes before placing the order.
          </p>
        </aside>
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

  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshOrder = async (orderId: string) => {
    setRefreshing(true);
    try {
      const latest = await apiFetch<OrderRecord>(`/api/orders/${orderId}`, { token });
      setLiveOrder(latest);
      onOrdersUpdated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to refresh order.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.resolve(onOrdersUpdated());
    } finally {
      setRefreshing(false);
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
    const displayStatus = getOrderDisplayStatus(liveOrder);
    const stepIndex = TRACKING_STEPS.findIndex((s) => s.status === displayStatus);
    const isCancelled = displayStatus === 'CANCELLED';
    const isDelivered = displayStatus === 'DELIVERED';
    const showEta =
      !isCancelled &&
      !isDelivered &&
      liveOrder.eta_supported !== false &&
      Boolean(liveOrder.estimated_delivery_at);

    return (
      <div className="tg-page">
        <button
          type="button"
          onClick={() => onSelectOrder(null)}
          className="tg-btn-ghost px-0"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All orders
        </button>

        <div className="mt-5 flex flex-wrap items-baseline justify-between gap-4 border-b border-[#E6E0D5] pb-5">
          <div className="min-w-0">
            <p className="font-mono text-sm font-medium text-[#C2410C]">{liveOrder.id}</p>
            <h1 className="tg-title mt-1">
              {liveOrder.restaurant_name}
            </h1>
            <p className="mt-1.5 text-[15px] text-[#57534E]">
              Placed {new Date(liveOrder.created_at).toLocaleString()}
              {' · '}
              Updated {new Date(liveOrder.updated_at).toLocaleTimeString()}
              {showEta && liveOrder.estimated_delivery_at && (
                <>
                  {' · '}
                  Est. delivery{' '}
                  <span className="tabular-nums font-medium text-[#1C1917]">
                    {new Date(liveOrder.estimated_delivery_at).toLocaleTimeString()}
                  </span>{' '}
                  <span className="whitespace-nowrap">({liveOrder.eta_minutes} min)</span>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={refreshing || busyAction}
              onClick={() => void handleRefreshOrder(liveOrder.id)}
              className="tg-btn-secondary"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {liveOrder.can_cancel && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleCancel(liveOrder.id)}
                className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-md border border-[#B91C1C]/40 px-5 py-2.5 text-base font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:opacity-40"
              >
                {busyAction ? 'Updating…' : 'Cancel order'}
              </button>
            )}
            {!isDelivered && !isCancelled && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleAdvance(liveOrder.id)}
                className="tg-btn-dark"
              >
                Simulate next step
              </button>
            )}
          </div>
        </div>

        {/* Simulated tracking disclosure */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E6E0D5] bg-[#FAF8F4] px-4 py-3 text-[15px] text-[#57534E]">
          <span>
            <strong className="font-semibold text-[#1C1917]">Simulated status updates:</strong>{' '}
            {liveOrder.tracking_source ??
              'Live delivery-partner GPS tracking is not integrated.'}
          </span>
          <span className="font-mono text-sm uppercase text-[#78716C]">
            Source: {liveOrder.data_source === 'postgres' ? 'PostgreSQL' : liveOrder.data_source === 'json' ? 'Local store' : 'Database'}
          </span>
        </div>

        {/* Status Tracker */}
        <div className="mt-4 rounded-md border border-[#E6E0D5] bg-white p-5 sm:p-6">
          {isCancelled ? (
            <div className="flex items-start gap-3 text-[#B91C1C]">
              <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="text-base font-semibold">Order cancelled</p>
                <p className="mt-0.5 text-[15px] text-[#57534E]">
                  {liveOrder.cancelled_reason ?? 'Cancelled by user.'}
                </p>
              </div>
            </div>
          ) : (
            <ol
              aria-label="Order status progress"
              className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6"
            >
              {TRACKING_STEPS.map((step, i) => {
                const done = i <= stepIndex;
                const isCurrent = i === stepIndex;
                return (
                  <li
                    key={step.status}
                    aria-current={isCurrent ? 'step' : undefined}
                    className="relative"
                  >
                    <div
                      className={`h-2 w-full rounded-full ${
                        done ? 'bg-[#C2410C]' : 'bg-[#E6E0D5]'
                      }`}
                    />
                    <p
                      className={`mt-2 text-sm font-semibold ${
                        done ? 'text-[#1C1917]' : 'text-[#78716C]'
                      }`}
                    >
                      {step.label}
                    </p>
                    {isCurrent && (
                      <p className="mt-0.5 text-sm font-medium text-[#C2410C]">Current</p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {liveOrder.cancellation_policy && (
            <p className="tg-caption mt-4">{liveOrder.cancellation_policy}</p>
          )}

          {/* Timeline */}
          <ul className="mt-4 divide-y divide-[#E6E0D5] border-t border-[#E6E0D5] pt-2 text-sm">
            {[...liveOrder.timeline].reverse().map((ev, i) => (
              <li key={i} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="flex min-w-0 items-start gap-2.5">
                  {ev.status === 'CANCELLED' ? (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                  )}
                  <div className="min-w-0 break-words">
                    <p className="font-semibold text-[#1C1917]">
                      {STAGE_LABELS[ev.status] ?? ev.status.replace(/_/g, ' ')}
                    </p>
                    <p className="text-[#57534E]">{ev.note}</p>
                  </div>
                </div>
                <span className="shrink-0 pl-6 font-mono text-sm text-[#78716C] sm:pl-0">
                  {new Date(ev.timestamp).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Receipt */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 xl:gap-8">
          <div className="tg-card p-5 sm:p-6 lg:col-span-7">
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">Items</h2>
            <ul className="mt-3 divide-y divide-[#E6E0D5] text-[15px]">
              {liveOrder.items.map((item) => (
                <li key={item.id} className="py-3">
                  <div className="flex justify-between gap-3">
                    <span>
                      <strong className="tabular-nums">{item.quantity}×</strong> {item.dish_name}
                    </span>
                    <span className="shrink-0 tabular-nums font-medium">{formatINR(item.line_total)}</span>
                  </div>
                  <p className="tg-caption mt-0.5">
                    {Array.isArray(item.allergens) && item.allergens.length > 0
                      ? `Listed allergens: ${item.allergens.map(formatAllergenLabel).join(', ')} (dataset unverified)`
                      : 'Allergen not listed — status unverified'}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-start gap-2.5 rounded-md border border-[#B45309]/35 bg-[#FFFBEB] p-3.5 text-sm leading-relaxed text-[#92400E]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Allergen labels reflect menu dataset declarations only and are not restaurant-confirmed. Cross-contact risk cannot be ruled out — contact {liveOrder.restaurant_name} directly with allergy questions.
              </span>
            </div>
          </div>
          <div className="tg-card p-5 text-[15px] sm:p-6 lg:col-span-5">
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">Summary</h2>
            <dl className="mt-3 space-y-2 text-[15px] text-[#57534E]">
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
              <div className="flex justify-between border-t border-[#E6E0D5] pt-2.5 text-lg font-semibold text-[#1C1917]">
                <dt>Final Total</dt>
                <dd className="tabular-nums">{formatINR(liveOrder.total)}</dd>
              </div>
            </dl>
            <p className="mt-4 flex items-start gap-2 text-sm text-[#57534E]">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#C2410C]" />
              <span className="min-w-0 break-words">{liveOrder.delivery_address}</span>
            </p>
            <p className="mt-2 break-all font-mono text-sm text-[#78716C]">
              Confirmation ref: {liveOrder.confirmation_id}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="tg-page">
      <div className="tg-page-header flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="tg-kicker">Order History &amp; Tracking</p>
          <h1 className="tg-title">Your orders</h1>
          <p className="mt-1.5 text-[15px] text-[#57534E]">
            Status updates are simulated and persisted in the backend database (no live courier GPS).
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void handleRefreshAll()}
          className="tg-btn-secondary"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh history
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="tg-card mt-6 flex flex-col items-center px-6 py-16 text-center">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FFF1EB] text-[#C2410C]"
          >
            <Package className="h-6 w-6" />
          </span>
          <p className="mt-3.5 font-display text-2xl font-semibold text-[#1C1917]">No orders yet</p>
          <p className="mt-1.5 max-w-md text-[15px] text-[#57534E]">
            Ask Genie or browse restaurants to place your first order.
          </p>
        </div>
      ) : (
        (() => {
          const activeList = orders.filter((o) => {
            const ds = getOrderDisplayStatus(o);
            return ds !== 'DELIVERED' && ds !== 'CANCELLED';
          });
          const previousList = orders.filter((o) => {
            const ds = getOrderDisplayStatus(o);
            return ds === 'DELIVERED' || ds === 'CANCELLED';
          });

          const renderOrderGroup = (title: string, items: OrderRecord[]) => (
            <section className="mt-6">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <h2 className="font-display text-2xl font-semibold text-[#1C1917]">{title}</h2>
                <span className="text-sm font-medium text-[#78716C] tabular-nums">
                  {items.length} order{items.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="tg-card divide-y divide-[#E6E0D5] overflow-hidden">
                {items.map((order) => {
                  const ds = getOrderDisplayStatus(order);
                  const statusClass =
                    ds === 'CANCELLED'
                      ? 'tg-status-danger'
                      : ds === 'DELIVERED'
                        ? 'tg-status-safe'
                        : 'tg-status-accent';
                  return (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => onSelectOrder(order.id)}
                      className="flex w-full min-w-0 flex-col gap-3 px-4 py-4 text-left transition-colors duration-150 hover:bg-[#FAF8F4] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-5"
                    >
                      <div className="min-w-0 flex-1 break-words">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <p className="font-mono text-sm text-[#78716C]">{order.id}</p>
                          <span className={statusClass}>
                            {order.display_status_label ?? STAGE_LABELS[ds] ?? ds.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="mt-1 font-display text-xl font-semibold text-[#1C1917]">
                          {order.restaurant_name}
                        </p>
                        <p className="mt-1 text-sm text-[#57534E]">
                          {order.items.map((i) => `${i.quantity}× ${i.dish_name}`).join(', ')}
                        </p>
                      </div>
                      <div className="shrink-0 sm:text-right">
                        <p className="text-lg font-semibold tabular-nums text-[#1C1917]">
                          {formatINR(order.total)}
                        </p>
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-[#78716C] sm:justify-end">
                          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {new Date(order.created_at).toLocaleString()}
                        </p>
                        <p className="mt-1 text-sm font-semibold text-[#C2410C]">
                          {ds === 'DELIVERED' || ds === 'CANCELLED' ? 'View receipt' : 'Track order'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );

          return (
            <>
              {activeList.length > 0 && renderOrderGroup('Active orders', activeList)}
              {previousList.length > 0 && renderOrderGroup('Previous orders', previousList)}
            </>
          );
        })()
      )}
    </div>
  );
}
