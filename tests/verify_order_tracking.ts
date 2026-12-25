import assert from 'node:assert/strict';
import crypto from 'crypto';
import { db } from '../server/db.ts';
import { hashPassword } from '../server/auth.ts';
import { getCityDefaults } from '../server/guardrails.ts';
import {
  ALL_ORDER_DISPLAY_STATUSES,
  ORDER_LIFECYCLE_STAGES,
  OrderTransitionError,
  STAGE_LABELS,
  applyOrderTransition,
  deriveDisplayStatus,
  getEstimatedDeliveryInfo,
  isOrderCancellable,
  toPersistedOrderStatus,
} from '../server/order-lifecycle.ts';
import {
  ToolError,
  formatOrderWithItems,
  toolAddToCart,
  toolCancelOrder,
  toolPlaceOrder,
  toolPreviewOrder,
  toolTrackOrder,
} from '../server/mcp-tools.ts';
import type { Order, User, UserProfile } from '../server/types.ts';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function createIsolatedUser(): Promise<{ user: User; profile: UserProfile }> {
  const id = `TRK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const coords = getCityDefaults('Bengaluru');
  const user: User = {
    id,
    email: `${id.toLowerCase()}@test.local`,
    name: 'Order Tracking Test User',
    password_hash: hashPassword('TestPassword123!'),
    is_eval_user: true,
    created_at: now,
    updated_at: now,
  };
  const profile: UserProfile = {
    user_id: id,
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    default_address: coords.address,
    lat: coords.lat,
    lng: coords.lng,
    budget: null,
    spice_preference: null,
    created_at: now,
    updated_at: now,
  };
  await db.transaction(() => {
    db.state.users.push(user);
    db.state.user_profiles.push(profile);
  });
  return { user, profile };
}

async function placeFreshOrder(userId: string, dishId: string): Promise<string> {
  await toolAddToCart(userId, { dish_id: dishId, quantity: 1 });
  const preview = await toolPreviewOrder(userId, {});
  const order = (await toolPlaceOrder(userId, {
    confirmation_id: preview.confirmation_id,
    confirm_high_value: preview.requires_high_value_confirm,
    confirm_over_budget: preview.requires_budget_confirm,
  })) as { id: string };
  return order.id;
}

async function main() {
  await db.init();
  console.log(`\nTwiggy Genie — Order Tracking & Lifecycle State Machine Tests (store: ${db.mode})\n`);

  const initialUsers = db.state.users.length;
  const initialProfiles = db.state.user_profiles.length;
  const initialCarts = db.state.carts.length;
  const initialCartItems = db.state.cart_items.length;
  const initialConfs = db.state.order_confirmations.length;
  const initialOrders = db.state.orders.length;
  const initialOrderItems = db.state.order_items.length;

  try {
    const safeDish = db.state.dishes.find((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return (
        r?.is_open &&
        r.city === 'Bengaluru' &&
        d.veg_type === 'veg' &&
        !d.allergens.includes('peanut')
      );
    });
    assert.ok(safeDish, 'Expected an open Bengaluru veg dish without peanut listed');

    const { user: userA } = await createIsolatedUser();
    const { user: userB } = await createIsolatedUser();

    // 1. All 7 requested display stages exist & READY_FOR_PICKUP maps safely for PostgreSQL CHECK
    await test('1. All 7 order stages defined and READY_FOR_PICKUP stays PostgreSQL CHECK-compatible', () => {
      assert.deepEqual(ALL_ORDER_DISPLAY_STATUSES, [
        'PLACED',
        'ACCEPTED',
        'PREPARING',
        'READY_FOR_PICKUP',
        'OUT_FOR_DELIVERY',
        'DELIVERED',
        'CANCELLED',
      ]);
      assert.equal(STAGE_LABELS.PLACED, 'Order placed');
      assert.equal(STAGE_LABELS.ACCEPTED, 'Order confirmed');
      assert.equal(STAGE_LABELS.PREPARING, 'Preparing');
      assert.equal(STAGE_LABELS.READY_FOR_PICKUP, 'Ready for pickup');
      assert.equal(STAGE_LABELS.OUT_FOR_DELIVERY, 'Out for delivery');
      assert.equal(STAGE_LABELS.DELIVERED, 'Delivered');
      assert.equal(STAGE_LABELS.CANCELLED, 'Cancelled');
      assert.equal(toPersistedOrderStatus('READY_FOR_PICKUP'), 'PREPARING');
      assert.equal(toPersistedOrderStatus('OUT_FOR_DELIVERY'), 'OUT_FOR_DELIVERY');
    });

    // 2. Sequential transitions through all 6 active stages + invalid transitions rejected
    await test('2. Valid transitions advance through all 6 active stages and reject skips/duplicates/terminal mutations', async () => {
      const orderId = await placeFreshOrder(userA.id, safeDish.id);
      const order = db.state.orders.find((o) => o.id === orderId)!;

      // Skip from PLACED -> DELIVERED must fail
      assert.throws(
        () => applyOrderTransition(order, 'DELIVERED'),
        (err: unknown) => err instanceof OrderTransitionError && err.code === 'INVALID_TRANSITION'
      );

      for (let i = 1; i < ORDER_LIFECYCLE_STAGES.length; i++) {
        const nextStage = ORDER_LIFECYCLE_STAGES[i];
        applyOrderTransition(order, nextStage);
        assert.equal(deriveDisplayStatus(order), nextStage);
        if (nextStage === 'READY_FOR_PICKUP') {
          assert.equal(order.status, 'PREPARING', 'Persisted status stays PREPARING for PG CHECK');
          assert.equal(isOrderCancellable(order), true);
        }
        if (nextStage === 'OUT_FOR_DELIVERY') {
          assert.equal(isOrderCancellable(order), false);
          assert.throws(
            () => applyOrderTransition(order, 'CANCELLED'),
            (err: unknown) => err instanceof OrderTransitionError && err.code === 'CANNOT_CANCEL'
          );
        }
      }

      // Duplicate/terminal mutations on DELIVERED must fail
      assert.equal(deriveDisplayStatus(order), 'DELIVERED');
      assert.equal(order.timeline.length, 6);
      assert.throws(
        () => applyOrderTransition(order, 'DELIVERED'),
        (err: unknown) => err instanceof OrderTransitionError && err.code === 'TERMINAL_STATUS'
      );
      assert.throws(
        () => applyOrderTransition(order, 'CANCELLED'),
        (err: unknown) => err instanceof OrderTransitionError && err.code === 'CANNOT_CANCEL'
      );

      // ETA must not be shown for delivered orders
      const formatted = formatOrderWithItems(order);
      assert.equal(formatted.eta_supported, false);
      assert.equal(formatted.estimated_delivery_at, null);
      assert.equal(formatted.gps_tracking_available, false);
      assert.equal(formatted.tracking_mode, 'simulated');
    });

    // 3. track_order returns exact order metadata, simulated label, and ETA only when supported
    await test('3. track_order returns order details, honest simulated tracking metadata, and valid ETA', async () => {
      const orderId = await placeFreshOrder(userA.id, safeDish.id);
      const tracked = await toolTrackOrder(userA.id, { order_id: orderId });
      assert.equal(tracked.id, orderId);
      assert.equal(tracked.display_status, 'PLACED');
      assert.equal(tracked.display_status_label, 'Order placed');
      assert.equal(tracked.tracking_mode, 'simulated');
      assert.equal(tracked.gps_tracking_available, false);
      assert.equal(tracked.eta_supported, true);
      assert.ok(tracked.estimated_delivery_at);
      assert.ok(tracked.items.length === 1);
      assert.ok(tracked.total > 0);
      assert.ok(tracked.timeline.length === 1);

      // Missing ETA data must NOT fabricate an estimated delivery timestamp
      const mockNoEta: Pick<Order, 'status' | 'timeline' | 'created_at' | 'eta_minutes'> = {
        status: 'PLACED',
        timeline: [],
        created_at: new Date().toISOString(),
        eta_minutes: 0,
      };
      const noEtaInfo = getEstimatedDeliveryInfo(mockNoEta);
      assert.equal(noEtaInfo.eta_supported, false);
      assert.equal(noEtaInfo.estimated_delivery_at, null);
    });

    // 4. Missing order and cross-user isolation
    await test('4. Missing order returns 404 ORDER_NOT_FOUND and cross-user access returns 403 FORBIDDEN', async () => {
      const orderId = await placeFreshOrder(userA.id, safeDish.id);

      await assert.rejects(
        () => toolTrackOrder(userA.id, { order_id: 'ORD-DOESNOTEXIST' }),
        (err: unknown) => err instanceof ToolError && err.code === 'ORDER_NOT_FOUND'
      );
      await assert.rejects(
        () => toolCancelOrder(userA.id, { order_id: 'ORD-DOESNOTEXIST' }),
        (err: unknown) => err instanceof ToolError && err.code === 'ORDER_NOT_FOUND'
      );
      await assert.rejects(
        () => toolTrackOrder(userB.id, { order_id: orderId }),
        (err: unknown) => err instanceof ToolError && err.code === 'FORBIDDEN'
      );
      await assert.rejects(
        () => toolCancelOrder(userB.id, { order_id: orderId }),
        (err: unknown) => err instanceof ToolError && err.code === 'FORBIDDEN'
      );
    });

    // 5. Cancellation eligibility + duplicate cancellation prevention
    await test('5. cancel_order succeeds once before Out for delivery and rejects duplicate or late cancellations', async () => {
      const orderId = await placeFreshOrder(userA.id, safeDish.id);
      const cancelled = await toolCancelOrder(userA.id, {
        order_id: orderId,
        reason: 'Ordered by mistake',
      });
      assert.equal(cancelled.status, 'CANCELLED');
      assert.equal(cancelled.display_status, 'CANCELLED');
      assert.equal(cancelled.can_cancel, false);
      assert.equal(cancelled.eta_supported, false);
      assert.equal(cancelled.estimated_delivery_at, null);
      const timelineLen = cancelled.timeline.length;

      // Duplicate cancellation must fail with 409 ALREADY_CANCELLED without adding timeline entries
      await assert.rejects(
        () => toolCancelOrder(userA.id, { order_id: orderId }),
        (err: unknown) => err instanceof ToolError && err.code === 'ALREADY_CANCELLED'
      );
      const reTracked = await toolTrackOrder(userA.id, { order_id: orderId });
      assert.equal(reTracked.timeline.length, timelineLen);
    });

    // 6. Live HTTP end-to-end order lifecycle & PostgreSQL persistence verification
    await test('6. Live HTTP /api/orders supports 7-stage progression, rejects invalid jumps, and persists in backend DB', async () => {
      const baseUrl = 'http://localhost:3000';
      const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Order Track HTTP User',
          city: 'Bengaluru',
          diet: 'veg',
          allergens: ['peanut'],
        }),
      });
      assert.ok(tokenRes.status === 200 || tokenRes.status === 201);
      const { token } = (await tokenRes.json()) as { token: string };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const addRes = await fetch(`${baseUrl}/api/cart/items`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ dish_id: safeDish.id, quantity: 1 }),
      });
      assert.equal(addRes.status, 201);

      const previewRes = await fetch(`${baseUrl}/api/orders/preview`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      assert.ok(previewRes.status === 200 || previewRes.status === 201);
      const preview = (await previewRes.json()) as {
        confirmation_id: string;
        requires_high_value_confirm: boolean;
        requires_budget_confirm: boolean;
      };

      const createRes = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          confirm_high_value: preview.requires_high_value_confirm,
          confirm_over_budget: preview.requires_budget_confirm,
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        id: string;
        display_status: string;
        data_source: string;
        tracking_mode: string;
        gps_tracking_available: boolean;
      };
      assert.equal(created.display_status, 'PLACED');
      assert.equal(created.tracking_mode, 'simulated');
      assert.equal(created.gps_tracking_available, false);

      // Invalid jump PLACED -> DELIVERED returns 409
      const badJump = await fetch(`${baseUrl}/api/orders/${created.id}/advance`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ target_status: 'DELIVERED' }),
      });
      assert.equal(badJump.status, 409);

      // Advance step by step: ACCEPTED -> PREPARING -> READY_FOR_PICKUP
      for (const expected of ['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP']) {
        const advRes = await fetch(`${baseUrl}/api/orders/${created.id}/advance`, {
          method: 'POST',
          headers,
        });
        assert.equal(advRes.status, 200);
        const advData = (await advRes.json()) as { display_status: string; status: string };
        assert.equal(advData.display_status, expected);
        if (expected === 'READY_FOR_PICKUP') {
          assert.equal(advData.status, 'PREPARING');
        }
      }

      // GET /api/orders returns reliable refreshed list with honest tracking metadata
      const listRes = await fetch(`${baseUrl}/api/orders`, { headers });
      assert.equal(listRes.status, 200);
      const listData = (await listRes.json()) as {
        orders: Array<{ id: string; display_status: string }>;
        tracking_mode: string;
        gps_tracking_available: boolean;
        data_source: string;
      };
      assert.equal(listData.tracking_mode, 'simulated');
      assert.equal(listData.gps_tracking_available, false);
      const found = listData.orders.find((o) => o.id === created.id);
      assert.ok(found);
      assert.equal(found.display_status, 'READY_FOR_PICKUP');

      // Cancel at READY_FOR_PICKUP succeeds; second cancel fails with 409
      const cancel1 = await fetch(`${baseUrl}/api/orders/${created.id}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: 'Testing cancellation from ready state' }),
      });
      assert.equal(cancel1.status, 200);
      const cancel2 = await fetch(`${baseUrl}/api/orders/${created.id}/cancel`, {
        method: 'POST',
        headers,
      });
      assert.equal(cancel2.status, 409);

      // Advancing a cancelled order fails with 409
      const advAfterCancel = await fetch(`${baseUrl}/api/orders/${created.id}/advance`, {
        method: 'POST',
        headers,
      });
      assert.equal(advAfterCancel.status, 409);
    });
  } finally {
    await db.transaction(() => {
      db.state.users = db.state.users.slice(0, initialUsers);
      db.state.user_profiles = db.state.user_profiles.slice(0, initialProfiles);
      db.state.carts = db.state.carts.slice(0, initialCarts);
      db.state.cart_items = db.state.cart_items.slice(0, initialCartItems);
      db.state.order_confirmations = db.state.order_confirmations.slice(0, initialConfs);
      db.state.orders = db.state.orders.slice(0, initialOrders);
      db.state.order_items = db.state.order_items.slice(0, initialOrderItems);
    });
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

void main();
