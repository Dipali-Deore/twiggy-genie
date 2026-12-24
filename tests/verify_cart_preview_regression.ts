import assert from 'node:assert/strict';
import crypto from 'crypto';
import { db } from '../server/db.ts';
import { hashPassword } from '../server/auth.ts';
import { getCityDefaults } from '../server/guardrails.ts';
import {
  ToolError,
  toolAddToCart,
  toolGetMenu,
  toolPlaceOrder,
  toolPreviewOrder,
  toolSearchRestaurants,
  toolViewCart,
} from '../server/mcp-tools.ts';
import {
  checkToolCallSafetyGuard,
  classifyUserTurnIntent,
  resolveShortAffirmativeAction,
  runGenieAgent,
  withTimeout,
} from '../server/agent.ts';
import type { ChatMessage, OrderPreviewPayload, User, UserProfile } from '../server/types.ts';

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
  const id = `REGR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const coords = getCityDefaults('Bengaluru');
  const user: User = {
    id,
    email: `${id.toLowerCase()}@test.local`,
    name: 'Regression Test User',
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

function snapshotCartRows(userId: string) {
  const cart = db.state.carts.find((c) => c.user_id === userId);
  if (!cart) return { cart: null, items: [] as Array<Record<string, unknown>> };
  const items = db.state.cart_items
    .filter((ci) => ci.cart_id === cart.id)
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((ci) => ({ ...ci }));
  return { cart: { ...cart }, items };
}

async function main() {
  await db.init();
  console.log(`\nTwiggy Genie — Cart, Preview, Idempotency & Ambiguity Regression Tests (store: ${db.mode})\n`);

  const initialUsers = db.state.users.length;
  const initialProfiles = db.state.user_profiles.length;
  const initialCarts = db.state.carts.length;
  const initialCartItems = db.state.cart_items.length;
  const initialOrders = db.state.orders.length;
  const initialOrderItems = db.state.order_items.length;
  const initialConfs = db.state.order_confirmations.length;
  const initialChats = db.state.chat_sessions.length;

  try {
    const safeDishes = db.state.dishes.filter((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return (
        r?.is_open &&
        r.city === 'Bengaluru' &&
        d.veg_type === 'veg' &&
        !d.allergens.includes('peanut') &&
        d.price >= 120 &&
        d.price <= 350
      );
    });
    const dishA = safeDishes[0];
    const dishB = safeDishes.find((d) => d.restaurant_id === dishA.restaurant_id && d.id !== dishA.id)!;
    assert.ok(dishA && dishB, 'Expected two safe dishes at same open Bengaluru restaurant');

    const { user, profile } = await createIsolatedUser();

    // Seed pre-existing cart (simulating prior session with multiple items)
    await toolAddToCart(user.id, { dish_id: dishA.id, quantity: 4 });
    await toolAddToCart(user.id, { dish_id: dishB.id, quantity: 2 });

    // 1. Search does not modify cart
    await test('Search (search_restaurants & get_menu) does not modify existing cart', async () => {
      const before = snapshotCartRows(user.id);
      assert.equal(before.items.reduce((s, i) => s + Number(i.quantity), 0), 6);

      await toolSearchRestaurants(user.id, { city: 'Bengaluru', query: 'paneer' });
      await toolGetMenu(user.id, { restaurant_id: dishA.restaurant_id });

      const after = snapshotCartRows(user.id);
      assert.deepEqual(after, before);
    });

    // 2. Recommendations do not modify cart (intent classification + tool guard)
    await test('Recommendations and read-only queries block add_to_cart and place_order', () => {
      const readOnlyPrompts = [
        'Recommend some spicy vegetarian dishes under ₹300',
        'Show safe dishes from Dosa Palace (R001)',
        'What is in my cart?',
        'Find biryani restaurants near me',
      ];
      for (const prompt of readOnlyPrompts) {
        const intent = classifyUserTurnIntent(prompt);
        assert.equal(intent, 'read_only', `Expected read_only for: ${prompt}`);

        const addGuard = checkToolCallSafetyGuard({
          toolName: 'add_to_cart',
          toolArgs: { dish_id: dishA.id, quantity: 1 },
          turnIntent: intent,
          authorizedConfirmationId: null,
          addedDishIdsThisTurn: new Set(),
          placedOrderThisTurn: false,
        });
        assert.equal(addGuard.allowed, false);
        assert.equal(addGuard.code, 'READ_ONLY_TURN_GUARD');

        const orderGuard = checkToolCallSafetyGuard({
          toolName: 'place_order',
          toolArgs: { confirmation_id: 'CNF-TEST' },
          turnIntent: intent,
          authorizedConfirmationId: null,
          addedDishIdsThisTurn: new Set(),
          placedOrderThisTurn: false,
        });
        assert.equal(orderGuard.allowed, false);
        assert.equal(orderGuard.code, 'EXPLICIT_CONFIRMATION_REQUIRED');
      }
    });

    // 3. Preview does not modify cart rows (including quantity and persisted unit_price)
    await test('Preview does not mutate cart_items quantities or unit_price', async () => {
      // Simulate a legacy stale unit_price on a persisted cart row
      const cart = db.state.carts.find((c) => c.user_id === user.id)!;
      const targetRow = db.state.cart_items.find((ci) => ci.cart_id === cart.id && ci.dish_id === dishA.id)!;
      const originalDishPrice = dishA.price;
      targetRow.unit_price = originalDishPrice - 15;

      const before = snapshotCartRows(user.id);
      const preview = await toolPreviewOrder(user.id, {});
      const after = snapshotCartRows(user.id);

      assert.deepEqual(after, before, 'preview_order must not mutate cart or cart_items rows');
      const previewLine = preview.items.find((i) => i.dish_id === dishA.id)!;
      assert.equal(previewLine.quantity, 4);
      assert.equal(previewLine.unit_price, originalDishPrice);

      // Restore row unit_price back to dish price cleanly for remaining checks
      targetRow.unit_price = originalDishPrice;
    });

    // 4. Repeated previews do not change quantities and return identical snapshot/total
    let firstPreview: OrderPreviewPayload;
    await test('Repeated previews return the same confirmation, quantities, subtotal, and total', async () => {
      // Test #3 already created an active preview for `user`, so confirm reuse on `user` first
      const reusedUserPreview = await toolPreviewOrder(user.id, {});
      assert.equal(reusedUserPreview.idempotent_reuse, true);

      // Now verify fresh creation (false) -> repeated reuse (true) on an isolated cart
      const { user: freshUser } = await createIsolatedUser();
      await toolAddToCart(freshUser.id, { dish_id: dishA.id, quantity: 4 });
      await toolAddToCart(freshUser.id, { dish_id: dishB.id, quantity: 2 });

      const before = snapshotCartRows(freshUser.id);
      const p1 = await toolPreviewOrder(freshUser.id, {});
      const p2 = await toolPreviewOrder(freshUser.id, {});
      const p3 = await toolPreviewOrder(freshUser.id, {});
      const after = snapshotCartRows(freshUser.id);

      assert.deepEqual(after, before);
      assert.equal(p1.idempotent_reuse, false);
      assert.equal(p2.idempotent_reuse, true);
      assert.equal(p3.idempotent_reuse, true);
      assert.equal(p2.confirmation_id, p1.confirmation_id);
      assert.equal(p3.confirmation_id, p1.confirmation_id);
      assert.equal(p2.pricing.subtotal, p1.pricing.subtotal);
      assert.equal(p2.pricing.total, p1.pricing.total);
      assert.deepEqual(p2.items, p1.items);

      firstPreview = reusedUserPreview;
    });

    // 4b. New preview with different address must not silently replace active preview
    await test('New preview with different address refuses to silently replace active preview', async () => {
      await assert.rejects(
        () =>
          toolPreviewOrder(user.id, {
            delivery_address: '99 MG Road, Indiranagar, Bengaluru 560038',
          }),
        (err: unknown) => err instanceof ToolError && err.code === 'ACTIVE_PREVIEW_EXISTS'
      );

      // Original active confirmation remains valid and un-invalidated
      const conf = db.state.order_confirmations.find((c) => c.id === firstPreview.confirmation_id)!;
      assert.equal(conf.invalidated_at, null);
    });

    // 5. Ambiguous "yes" does not place an order or modify cart
    await test('Ambiguous "yes" short-circuits without placing an order or modifying cart', async () => {
      const beforeCart = snapshotCartRows(user.id);
      const beforeOrders = db.state.orders.length;

      // Case A: no prior assistant message at all
      const resNoHistory = await runGenieAgent({
        userId: user.id,
        profile,
        userMessage: 'yes',
      });
      assert.equal(resNoHistory.tool_trace.length, 0);
      assert.equal(resNoHistory.usage.model, 'guard');
      assert.equal(db.state.orders.length, beforeOrders);
      assert.deepEqual(snapshotCartRows(user.id), beforeCart);

      // Case B: prior assistant message asked an ambiguous multi-option question even with a preview card attached
      const ambiguousAssistantMsg: ChatMessage = {
        id: 'MSG-AMBIG',
        role: 'assistant',
        text: 'Would you like me to check the menu or add Kadai Paneer?',
        preview_card: firstPreview,
        created_at: new Date().toISOString(),
      };
      const ambiguousResolution = resolveShortAffirmativeAction({
        lastAssistantMsg: ambiguousAssistantMsg,
        confirmations: db.state.order_confirmations.filter((c) => c.user_id === user.id),
      });
      assert.equal(ambiguousResolution.action, 'ambiguous');

      // Guard blocks both add_to_cart and place_order on ambiguous_short_reply
      const addGuard = checkToolCallSafetyGuard({
        toolName: 'add_to_cart',
        toolArgs: { dish_id: dishA.id, quantity: 1 },
        turnIntent: 'ambiguous_short_reply',
        authorizedConfirmationId: null,
        addedDishIdsThisTurn: new Set(),
        placedOrderThisTurn: false,
      });
      assert.equal(addGuard.allowed, false);
      assert.equal(addGuard.code, 'AMBIGUOUS_INTENT_GUARD');

      const orderGuard = checkToolCallSafetyGuard({
        toolName: 'place_order',
        toolArgs: { confirmation_id: firstPreview.confirmation_id },
        turnIntent: 'ambiguous_short_reply',
        authorizedConfirmationId: null,
        addedDishIdsThisTurn: new Set(),
        placedOrderThisTurn: false,
      });
      assert.equal(orderGuard.allowed, false);
      assert.equal(orderGuard.code, 'EXPLICIT_CONFIRMATION_REQUIRED');
    });

    // 6. Expired preview is rejected in both resolveShortAffirmativeAction, agent, and toolPlaceOrder
    await test('Expired preview is rejected and cannot be confirmed with "yes" or direct call', async () => {
      const conf = db.state.order_confirmations.find((c) => c.id === firstPreview.confirmation_id)!;
      const savedExpiry = conf.expires_at;
      conf.expires_at = new Date(Date.now() - 60_000).toISOString();

      try {
        const expiredMsg: ChatMessage = {
          id: 'MSG-EXP',
          role: 'assistant',
          text: `Review preview ${firstPreview.confirmation_id} and confirm to place your order.`,
          preview_card: { ...firstPreview, expires_at: conf.expires_at },
          created_at: new Date().toISOString(),
        };
        const res = resolveShortAffirmativeAction({
          lastAssistantMsg: expiredMsg,
          confirmations: db.state.order_confirmations.filter((c) => c.user_id === user.id),
        });
        assert.equal(res.action, 'expired');

        // Explicit message citing expired CNF ID short-circuits without Gemini/MCP
        const agentRes = await runGenieAgent({
          userId: user.id,
          profile,
          userMessage: `Confirm order ${firstPreview.confirmation_id}`,
        });
        assert.equal(agentRes.tool_trace.length, 0);
        assert.ok(agentRes.reply.toLowerCase().includes('expired'));

        // Direct MCP tool rejects expired confirmation ID
        await assert.rejects(
          () => toolPlaceOrder(user.id, { confirmation_id: firstPreview.confirmation_id }),
          (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_EXPIRED'
        );
      } finally {
        conf.expires_at = savedExpiry;
      }
    });

    // 7. Repeated add_to_cart with same idempotency_key does not increment quantity twice
    await test('Idempotency key prevents duplicate add_to_cart mutations and rejects conflicting args', async () => {
      const { user: idemUser } = await createIsolatedUser();
      const idemKey = `ADD-KEY-${crypto.randomUUID()}`;

      const r1 = (await toolAddToCart(idemUser.id, {
        dish_id: dishA.id,
        quantity: 2,
        idempotency_key: idemKey,
      })) as { cart: { item_count: number }; idempotent_replay?: boolean };
      const r2 = (await toolAddToCart(idemUser.id, {
        dish_id: dishA.id,
        quantity: 2,
        idempotency_key: idemKey,
      })) as { cart: { item_count: number }; idempotent_replay?: boolean };

      assert.equal(r1.cart.item_count, 2);
      assert.equal(r2.cart.item_count, 2);
      assert.equal(r2.idempotent_replay, true);

      const cartView = await toolViewCart(idemUser.id);
      assert.equal(cartView.item_count, 2);

      // Same idempotency_key with different quantity must throw IDEMPOTENCY_CONFLICT
      await assert.rejects(
        () =>
          toolAddToCart(idemUser.id, {
            dish_id: dishA.id,
            quantity: 3,
            idempotency_key: idemKey,
          }),
        (err: unknown) => err instanceof ToolError && err.code === 'IDEMPOTENCY_CONFLICT'
      );

      // Concurrent duplicate calls in the same tick must only apply once
      const raceKey = `ADD-RACE-${crypto.randomUUID()}`;
      await Promise.all([
        toolAddToCart(idemUser.id, { dish_id: dishA.id, quantity: 1, idempotency_key: raceKey }),
        toolAddToCart(idemUser.id, { dish_id: dishA.id, quantity: 1, idempotency_key: raceKey }),
      ]);
      const afterRace = await toolViewCart(idemUser.id);
      assert.equal(afterRace.item_count, 3);
    });

    // 8. Explicit confirmation works only for a valid preview, idempotent place_order prevents duplicates, and final total matches validated cart
    await test('Explicit confirmation, idempotent place_order, and final order total match validated cart', async () => {
      const { user: orderUser } = await createIsolatedUser();
      await toolAddToCart(orderUser.id, { dish_id: dishA.id, quantity: 2 });
      const cart = await toolViewCart(orderUser.id);
      const preview = await toolPreviewOrder(orderUser.id, {});

      assert.equal(preview.pricing.subtotal, cart.pricing.subtotal);
      assert.equal(preview.pricing.total, cart.pricing.total);

      // Unambiguous confirmation check succeeds only for matching preview confirmation_id
      const guardMismatch = checkToolCallSafetyGuard({
        toolName: 'place_order',
        toolArgs: { confirmation_id: 'CNF-WRONGID000' },
        turnIntent: 'explicit_order_confirm',
        authorizedConfirmationId: preview.confirmation_id,
        addedDishIdsThisTurn: new Set(),
        placedOrderThisTurn: false,
      });
      assert.equal(guardMismatch.allowed, false);
      assert.equal(guardMismatch.code, 'CONFIRMATION_MISMATCH');

      const guardValid = checkToolCallSafetyGuard({
        toolName: 'place_order',
        toolArgs: { confirmation_id: preview.confirmation_id },
        turnIntent: 'explicit_order_confirm',
        authorizedConfirmationId: preview.confirmation_id,
        addedDishIdsThisTurn: new Set(),
        placedOrderThisTurn: false,
      });
      assert.equal(guardValid.allowed, true);

      const orderKey = `ORD-KEY-${crypto.randomUUID()}`;
      const order1 = (await toolPlaceOrder(orderUser.id, {
        confirmation_id: preview.confirmation_id,
        confirm_high_value: preview.requires_high_value_confirm,
        confirm_over_budget: preview.requires_budget_confirm,
        idempotency_key: orderKey,
      })) as { id: string; subtotal: number; total: number; idempotent_replay?: boolean };

      const order2 = (await toolPlaceOrder(orderUser.id, {
        confirmation_id: preview.confirmation_id,
        confirm_high_value: preview.requires_high_value_confirm,
        confirm_over_budget: preview.requires_budget_confirm,
        idempotency_key: orderKey,
      })) as { id: string; subtotal: number; total: number; idempotent_replay?: boolean };

      assert.equal(order1.id, order2.id);
      assert.equal(order2.idempotent_replay, true);
      assert.equal(order1.subtotal, preview.pricing.subtotal);
      assert.equal(order1.total, preview.pricing.total);
      assert.equal(order1.total, cart.pricing.total);

      // Without idempotency_key, replaying a used confirmation ID is still blocked
      await assert.rejects(
        () =>
          toolPlaceOrder(orderUser.id, {
            confirmation_id: preview.confirmation_id,
            confirm_high_value: preview.requires_high_value_confirm,
            confirm_over_budget: preview.requires_budget_confirm,
          }),
        (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_REUSED'
      );
    });

    // 9. Bounded timeout helper rejects stalled promises and respects AbortSignal
    await test('Bounded timeout helper prevents indefinitely stuck operations', async () => {
      const neverResolves = new Promise<string>(() => {});
      await assert.rejects(
        () => withTimeout(neverResolves, 120, 'Timed out', 'TOOL_TIMEOUT'),
        (err: unknown) => err instanceof ToolError && err.code === 'TOOL_TIMEOUT'
      );

      const ac = new AbortController();
      setTimeout(() => ac.abort(), 30);
      await assert.rejects(
        () => withTimeout(neverResolves, 5000, 'Timed out', 'TOOL_TIMEOUT', ac.signal),
        (err: unknown) => err instanceof ToolError && err.code === 'REQUEST_ABORTED'
      );
    });

    // 10. Price drift invalidates place_order without mutating cart_items
    await test('Dish price drift is caught by CART_CHANGED without preview mutating cart_items', async () => {
      const { user: driftUser } = await createIsolatedUser();
      const origPrice = dishA.price;
      await toolAddToCart(driftUser.id, { dish_id: dishA.id, quantity: 1 });
      const preview = await toolPreviewOrder(driftUser.id, {});

      try {
        dishA.price = origPrice + 25;
        await assert.rejects(
          () => toolPlaceOrder(driftUser.id, { confirmation_id: preview.confirmation_id }),
          (err: unknown) => err instanceof ToolError && err.code === 'CART_CHANGED'
        );
      } finally {
        dishA.price = origPrice;
      }
    });
  } finally {
    // Restore clean DB state (never touch pre-existing users/carts)
    await db.transaction(() => {
      db.state.users = db.state.users.slice(0, initialUsers);
      db.state.user_profiles = db.state.user_profiles.slice(0, initialProfiles);
      db.state.carts = db.state.carts.slice(0, initialCarts);
      db.state.cart_items = db.state.cart_items.slice(0, initialCartItems);
      db.state.orders = db.state.orders.slice(0, initialOrders);
      db.state.order_items = db.state.order_items.slice(0, initialOrderItems);
      db.state.order_confirmations = db.state.order_confirmations.slice(0, initialConfs);
      db.state.chat_sessions = db.state.chat_sessions.slice(0, initialChats);
    });
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

void main();
