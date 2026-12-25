import type { Order, OrderDisplayStatus, OrderStatus } from './types.ts';

export const ORDER_LIFECYCLE_STAGES: OrderDisplayStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const ALL_ORDER_DISPLAY_STATUSES: OrderDisplayStatus[] = [
  ...ORDER_LIFECYCLE_STAGES,
  'CANCELLED',
];

export const STAGE_LABELS: Record<OrderDisplayStatus, string> = {
  PLACED: 'Order placed',
  ACCEPTED: 'Order confirmed',
  PREPARING: 'Preparing',
  READY_FOR_PICKUP: 'Ready for pickup',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export const STAGE_NOTES: Record<OrderDisplayStatus, string> = {
  PLACED: 'Order received and saved. Sent to kitchen. (Simulated lifecycle)',
  ACCEPTED: 'Order confirmed by restaurant. (Simulated update)',
  PREPARING: 'Order is being prepared in the kitchen. (Simulated update)',
  READY_FOR_PICKUP:
    'Order is packed and ready for pickup. (Simulated update — no live courier integration)',
  OUT_FOR_DELIVERY:
    'Marked out for delivery. (Simulated update — live GPS tracking is not connected)',
  DELIVERED: 'Marked delivered. (Simulated update)',
  CANCELLED: 'Order cancelled.',
};

// Persisted DB CHECK constraint supports these 6 values on orders.status;
// READY_FOR_PICKUP is persisted safely inside the orders.timeline JSONB column.
export const CANCELLABLE_DISPLAY_STATUSES = new Set<OrderDisplayStatus>([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY_FOR_PICKUP',
]);

export const VALID_TRANSITIONS: Record<OrderDisplayStatus, OrderDisplayStatus[]> = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY_FOR_PICKUP', 'CANCELLED'],
  READY_FOR_PICKUP: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export class OrderTransitionError extends Error {
  public statusCode: number;
  public code: string;

  constructor(message: string, statusCode = 409, code = 'INVALID_TRANSITION') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function isTerminalDisplayStatus(status: OrderDisplayStatus): boolean {
  return status === 'DELIVERED' || status === 'CANCELLED';
}

export function deriveDisplayStatus(order: Pick<Order, 'status' | 'timeline'>): OrderDisplayStatus {
  if (order.status === 'PREPARING' && Array.isArray(order.timeline)) {
    const hasReadyEvent = order.timeline.some((ev) => ev.status === 'READY_FOR_PICKUP');
    if (hasReadyEvent) return 'READY_FOR_PICKUP';
  }
  return order.status;
}

export function toPersistedOrderStatus(displayStatus: OrderDisplayStatus): OrderStatus {
  if (displayStatus === 'READY_FOR_PICKUP') {
    return 'PREPARING';
  }
  return displayStatus;
}

export function isOrderCancellable(order: Pick<Order, 'status' | 'timeline'>): boolean {
  return CANCELLABLE_DISPLAY_STATUSES.has(deriveDisplayStatus(order));
}

export function getNextOrderStage(
  order: Pick<Order, 'status' | 'timeline'>
): OrderDisplayStatus | null {
  const current = deriveDisplayStatus(order);
  const idx = ORDER_LIFECYCLE_STAGES.indexOf(current);
  if (idx === -1 || idx >= ORDER_LIFECYCLE_STAGES.length - 1) return null;
  return ORDER_LIFECYCLE_STAGES[idx + 1];
}

export function canTransitionOrder(
  current: OrderDisplayStatus,
  target: OrderDisplayStatus
): boolean {
  return VALID_TRANSITIONS[current]?.includes(target) ?? false;
}

export function getEstimatedDeliveryInfo(
  order: Pick<Order, 'status' | 'timeline' | 'created_at' | 'eta_minutes'>
): {
  eta_supported: boolean;
  estimated_delivery_at: string | null;
} {
  const display = deriveDisplayStatus(order);
  if (isTerminalDisplayStatus(display)) {
    return { eta_supported: false, estimated_delivery_at: null };
  }
  if (!Number.isFinite(order.eta_minutes) || order.eta_minutes <= 0) {
    return { eta_supported: false, estimated_delivery_at: null };
  }
  const createdMs = new Date(order.created_at).getTime();
  if (!Number.isFinite(createdMs)) {
    return { eta_supported: false, estimated_delivery_at: null };
  }
  return {
    eta_supported: true,
    estimated_delivery_at: new Date(createdMs + Math.round(order.eta_minutes) * 60_000).toISOString(),
  };
}

export function getCancellationPolicyText(order: Pick<Order, 'status' | 'timeline'>): string {
  const display = deriveDisplayStatus(order);
  if (display === 'CANCELLED') {
    return 'This order has already been cancelled.';
  }
  if (display === 'DELIVERED') {
    return 'Delivered orders cannot be cancelled.';
  }
  if (display === 'OUT_FOR_DELIVERY') {
    return 'Cancellation is closed because this order is already out for delivery.';
  }
  return 'Eligible for cancellation before the order goes out for delivery.';
}

export function applyOrderTransition(
  order: Order,
  targetStatus: OrderDisplayStatus,
  options?: { reason?: string; timestamp?: string }
): { changed: true; previous: OrderDisplayStatus; current: OrderDisplayStatus } {
  const current = deriveDisplayStatus(order);

  if (targetStatus === 'CANCELLED') {
    if (current === 'CANCELLED') {
      throw new OrderTransitionError(
        `Order ${order.id} is already cancelled.`,
        409,
        'ALREADY_CANCELLED'
      );
    }
    if (!CANCELLABLE_DISPLAY_STATUSES.has(current)) {
      throw new OrderTransitionError(
        `Order ${order.id} cannot be cancelled because it is already ${STAGE_LABELS[current]} (${current}).`,
        409,
        'CANNOT_CANCEL'
      );
    }
  } else if (isTerminalDisplayStatus(current)) {
    throw new OrderTransitionError(
      `Order ${order.id} is already ${STAGE_LABELS[current]} and cannot transition to ${STAGE_LABELS[targetStatus]}.`,
      409,
      'TERMINAL_STATUS'
    );
  } else if (current === targetStatus) {
    throw new OrderTransitionError(
      `Order ${order.id} is already in status ${STAGE_LABELS[current]}.`,
      409,
      'DUPLICATE_TRANSITION'
    );
  } else if (!canTransitionOrder(current, targetStatus)) {
    throw new OrderTransitionError(
      `Invalid status transition for order ${order.id}: cannot move from ${STAGE_LABELS[current]} (${current}) to ${STAGE_LABELS[targetStatus]} (${targetStatus}).`,
      409,
      'INVALID_TRANSITION'
    );
  }

  const ts = options?.timestamp ?? new Date().toISOString();
  const reason =
    targetStatus === 'CANCELLED'
      ? (options?.reason?.trim() || 'Cancelled by user').slice(0, 200)
      : null;

  order.status = toPersistedOrderStatus(targetStatus);
  order.updated_at = ts;
  if (reason !== null) {
    order.cancelled_reason = reason;
  }

  const lastEvent = order.timeline[order.timeline.length - 1];
  if (!lastEvent || lastEvent.status !== targetStatus) {
    order.timeline.push({
      status: targetStatus,
      timestamp: ts,
      note: targetStatus === 'CANCELLED' ? `Order cancelled: ${reason}` : STAGE_NOTES[targetStatus],
    });
  }

  return { changed: true, previous: current, current: targetStatus };
}
