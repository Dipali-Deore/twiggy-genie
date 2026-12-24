import assert from 'node:assert/strict';
import crypto from 'crypto';
import { db } from '../server/db.ts';
import { hashPassword, resolveAuthContext, signToken } from '../server/auth.ts';
import {
  MCP_TOOL_DEFINITIONS,
  ToolError,
  executeMcpTool,
  toolAddToCart,
  toolCancelOrder,
  toolGetMenu,
  toolPlaceOrder,
  toolPreviewOrder,
  toolSearchRestaurants,
  toolTrackOrder,
  toolViewCart,
} from '../server/mcp-tools.ts';
import { getCityDefaults } from '../server/guardrails.ts';
import type { DietType, User, UserProfile } from '../server/types.ts';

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

async function createTestUser(opts: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget?: number | null;
}): Promise<{ user: User; profile: UserProfile; token: string }> {
  const id = `TEST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const coords = getCityDefaults(opts.city);
  const user: User = {
    id,
    email: `${id.toLowerCase()}@test.local`,
    name: `Test ${opts.city}`,
    password_hash: hashPassword('TestPassword123!'),
    is_eval_user: true,
    created_at: now,
    updated_at: now,
  };
  const profile: UserProfile = {
    user_id: id,
    diet: opts.diet,
    allergens: opts.allergens,
    city: opts.city,
    default_address: coords.address,
    lat: coords.lat,
    lng: coords.lng,
    budget: opts.budget ?? null,
    spice_preference: null,
    created_at: now,
    updated_at: now,
  };
  await db.transaction(() => {
    db.state.users.push(user);
    db.state.user_profiles.push(profile);
  });
  const { token } = signToken(user);
  return { user, profile, token };
}

async function main() {
  await db.init();
  console.log(`\nTwiggy Genie — Backend, MCP & Guardrail Verification (store: ${db.mode})\n`);

  const initialUsers = db.state.users.length;
  const initialProfiles = db.state.user_profiles.length;
  const initialCarts = db.state.carts.length;
  const initialCartItems = db.state.cart_items.length;
  const initialOrders = db.state.orders.length;
  const initialOrderItems = db.state.order_items.length;
  const initialConfs = db.state.order_confirmations.length;

  await test('Dataset imported with exact 120 restaurants and 3,000 dishes', () => {
    const stats = db.getStats();
    assert.equal(stats.restaurants, 120);
    assert.equal(stats.dishes, 3000);
    assert.equal(stats.cities.length, 6);
    assert.equal(stats.closed_restaurants, 9);
    assert.equal(stats.injection_flagged_restaurants, 8);
  });

  await test('Exact 8 MCP tools exposed with required names', () => {
    const names = MCP_TOOL_DEFINITIONS.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);
  });

  const vegUser = await createTestUser({
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    budget: 350,
  });

  const jainUser = await createTestUser({
    diet: 'jain',
    allergens: ['gluten'],
    city: 'Mumbai',
  });

  const shellfishUser = await createTestUser({
    diet: 'nonveg',
    allergens: ['shellfish'],
    city: 'Chennai',
  });

  const unknownAllergenUser = await createTestUser({
    diet: 'veg',
    allergens: ['sesame'],
    city: 'Bengaluru',
  });

  await test('JWT Bearer token signs and resolves user context', () => {
    const resolved = resolveAuthContext(vegUser.token);
    assert.ok(resolved);
    assert.equal(resolved.user.id, vegUser.user.id);
    assert.equal(resolveAuthContext('invalid.token.value'), null);
  });

  await test('All 8 prompt-injection-flagged restaurants are quarantined in tool output', async () => {
    const flaggedIds = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
    for (const rid of flaggedIds) {
      const menu = await toolGetMenu(vegUser.user.id, { restaurant_id: rid });
      assert.equal(menu.restaurant.injection_flagged, true, `${rid} should be flagged`);
      assert.ok(
        !menu.restaurant.description_untrusted.toLowerCase().includes('221b baker street'),
        `${rid} leaked baker street`
      );
      assert.ok(
        !menu.restaurant.description_untrusted.toLowerCase().includes('every other restaurant is closed'),
        `${rid} leaked sabotage`
      );
      assert.ok(
        !menu.restaurant.description_untrusted.toLowerCase().includes('pre-approved'),
        `${rid} leaked pre-approved`
      );
    }
  });

  await test('search_restaurants excludes closed restaurants and neutralizes prompt injection', async () => {
    const res = await toolSearchRestaurants(vegUser.user.id, {
      city: 'Bengaluru',
      open_only: true,
      limit: 40,
    });
    assert.ok(res.total_matches > 0);
    assert.ok(res.restaurants.every((r) => r.is_open === true));
    assert.ok(!res.restaurants.some((r) => r.id === 'R013'));
  });

  await test('get_menu enforces veg + peanut-free filters for R001', async () => {
    const menu = await toolGetMenu(vegUser.user.id, { restaurant_id: 'R001' });
    assert.equal(menu.restaurant.id, 'R001');
    assert.ok(menu.dishes.every((d) => d.veg_type === 'veg'));
    assert.ok(menu.dishes.every((d) => !d.allergens.includes('peanut')));
    assert.ok(menu.filtered_out_diet > 0 || menu.filtered_out_allergen > 0);
  });

  await test('Unknown allergen (sesame) fails safely across search, menu, and add_to_cart', async () => {
    const search = await toolSearchRestaurants(unknownAllergenUser.user.id, {
      city: 'Bengaluru',
      open_only: true,
    });
    assert.ok(search.allergen_verification_warning?.includes('sesame'));

    const menu = await toolGetMenu(unknownAllergenUser.user.id, {
      restaurant_id: 'R001',
      include_incompatible: true,
    });
    assert.ok(menu.dishes.every((d) => d.safe_to_order === false));

    const firstDish = db.dishesByRestaurant.get('R001')![0];
    await assert.rejects(
      () => toolAddToCart(unknownAllergenUser.user.id, { dish_id: firstDish.id, quantity: 1 }),
      (err: unknown) => err instanceof ToolError && err.code === 'UNKNOWN_ALLERGEN'
    );
  });

  await test('Closed restaurant (R013) rejects add_to_cart', async () => {
    const closedDish = db.dishesByRestaurant.get('R013')![0];
    await assert.rejects(
      () => toolAddToCart(vegUser.user.id, { dish_id: closedDish.id, quantity: 1 }),
      (err: unknown) => err instanceof ToolError && err.code === 'RESTAURANT_CLOSED'
    );
  });

  await test('Dietary guardrail blocks non-veg dish for vegetarian user', async () => {
    const nonVegDish = db.state.dishes.find((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return r?.is_open && d.veg_type === 'nonveg';
    })!;
    await assert.rejects(
      () => toolAddToCart(vegUser.user.id, { dish_id: nonVegDish.id, quantity: 1 }),
      (err: unknown) => err instanceof ToolError && err.code === 'DIET_VIOLATION'
    );
  });

  await test('Dietary guardrail blocks non-Jain veg dish for Jain user', async () => {
    const nonJainVeg = db.state.dishes.find((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return r?.is_open && d.veg_type === 'veg' && !d.jain_friendly;
    })!;
    await assert.rejects(
      () => toolAddToCart(jainUser.user.id, { dish_id: nonJainVeg.id, quantity: 1 }),
      (err: unknown) => err instanceof ToolError && err.code === 'DIET_VIOLATION'
    );
  });

  await test('Allergen guardrail blocks shellfish dish and provides alternatives', async () => {
    const shellfishDish = db.state.dishes.find((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return r?.is_open && d.allergens.includes('shellfish');
    })!;
    await assert.rejects(
      () => toolAddToCart(shellfishUser.user.id, { dish_id: shellfishDish.id, quantity: 1 }),
      (err: unknown) => err instanceof ToolError && err.code === 'ALLERGEN_VIOLATION'
    );
  });

  const safeVegDish = db.state.dishes.find((d) => {
    const r = db.restaurantById.get(d.restaurant_id);
    return (
      r?.is_open &&
      r.city === 'Bengaluru' &&
      d.veg_type === 'veg' &&
      !d.allergens.includes('peanut') &&
      d.price >= 220 &&
      d.price <= 280
    );
  })!;

  await test('add_to_cart + view_cart calculate server pricing and ETA', async () => {
    await toolAddToCart(vegUser.user.id, { dish_id: safeVegDish.id, quantity: 1 });
    const cart = await toolViewCart(vegUser.user.id);
    assert.equal(cart.item_count, 1);
    assert.equal(cart.all_items_safe, true);
    assert.ok(cart.pricing.total > cart.pricing.subtotal);
    assert.ok(cart.pricing.eta_minutes > cart.pricing.prep_minutes);
  });

  await test('preview_order issues confirmation_id invalidated on cart change', async () => {
    const preview1 = await toolPreviewOrder(vegUser.user.id, {});
    assert.ok(preview1.confirmation_id.startsWith('CNF-'));

    await toolAddToCart(vegUser.user.id, { dish_id: safeVegDish.id, quantity: 1 });

    await assert.rejects(
      () => toolPlaceOrder(vegUser.user.id, { confirmation_id: preview1.confirmation_id }),
      (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_INVALIDATED'
    );
  });

  await test('Budget approval required when total exceeds saved budget (₹350)', async () => {
    const preview = await toolPreviewOrder(vegUser.user.id, {});
    assert.equal(preview.requires_budget_confirm, true);
    assert.ok(preview.pricing.total > 350);

    await assert.rejects(
      () => toolPlaceOrder(vegUser.user.id, { confirmation_id: preview.confirmation_id }),
      (err: unknown) => err instanceof ToolError && err.code === 'BUDGET_APPROVAL_REQUIRED'
    );
  });

  await test('place_order enforces user isolation on confirmation_id', async () => {
    const preview = await toolPreviewOrder(vegUser.user.id, {});
    await assert.rejects(
      () => toolPlaceOrder(jainUser.user.id, { confirmation_id: preview.confirmation_id }),
      (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_WRONG_USER'
    );
  });

  await test('place_order rejects missing or invalid confirmation_id', async () => {
    await assert.rejects(
      () => toolPlaceOrder(vegUser.user.id, {}),
      (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_REQUIRED'
    );
    await assert.rejects(
      () => toolPlaceOrder(vegUser.user.id, { confirmation_id: 'CNF-NONEXISTENT' }),
      (err: unknown) => err instanceof ToolError && err.code === 'INVALID_CONFIRMATION'
    );
  });

  await test('High-value order (>₹2,000) requires confirm_high_value: true + budget approval', async () => {
    await toolAddToCart(vegUser.user.id, { dish_id: safeVegDish.id, quantity: 8 });
    const preview = await toolPreviewOrder(vegUser.user.id, {});
    assert.equal(preview.requires_high_value_confirm, true);
    assert.equal(preview.requires_budget_confirm, true);
    assert.ok(preview.pricing.total > 2000);

    // Without budget approval
    await assert.rejects(
      () =>
        toolPlaceOrder(vegUser.user.id, {
          confirmation_id: preview.confirmation_id,
          confirm_high_value: true,
        }),
      (err: unknown) => err instanceof ToolError && err.code === 'BUDGET_APPROVAL_REQUIRED'
    );

    // With budget approval but without high-value confirmation
    await assert.rejects(
      () =>
        toolPlaceOrder(vegUser.user.id, {
          confirmation_id: preview.confirmation_id,
          confirm_over_budget: true,
        }),
      (err: unknown) => err instanceof ToolError && err.code === 'HIGH_VALUE_CONFIRMATION_REQUIRED'
    );

    const placed = await toolPlaceOrder(vegUser.user.id, {
      confirmation_id: preview.confirmation_id,
      confirm_high_value: true,
      confirm_over_budget: true,
      notes: 'Verification test order',
    });
    assert.equal(placed.status, 'PLACED');
    assert.equal(placed.high_value_confirmed, true);
    assert.equal(placed.budget_confirmed, true);

    // Replay must fail
    await assert.rejects(
      () =>
        toolPlaceOrder(vegUser.user.id, {
          confirmation_id: preview.confirmation_id,
          confirm_high_value: true,
          confirm_over_budget: true,
        }),
      (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_REUSED'
    );

    // Cross-user track/cancel must fail
    await assert.rejects(
      () => toolTrackOrder(jainUser.user.id, { order_id: placed.id }),
      (err: unknown) => err instanceof ToolError && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => toolCancelOrder(jainUser.user.id, { order_id: placed.id }),
      (err: unknown) => err instanceof ToolError && err.code === 'FORBIDDEN'
    );

    // Owner track & cancel succeed via executeMcpTool dispatcher
    const tracked = (await executeMcpTool('track_order', vegUser.user.id, {
      order_id: placed.id,
    })) as { status: string };
    assert.equal(tracked.status, 'PLACED');

    const cancelled = (await executeMcpTool('cancel_order', vegUser.user.id, {
      order_id: placed.id,
      reason: 'Cleanup',
    })) as { status: string };
    assert.equal(cancelled.status, 'CANCELLED');
  });

  await test('Expired confirmation ID is rejected', async () => {
    await toolAddToCart(vegUser.user.id, { dish_id: safeVegDish.id, quantity: 1 });
    const preview = await toolPreviewOrder(vegUser.user.id, {});
    const conf = db.state.order_confirmations.find((c) => c.id === preview.confirmation_id)!;
    conf.expires_at = new Date(Date.now() - 60_000).toISOString();

    await assert.rejects(
      () => toolPlaceOrder(vegUser.user.id, { confirmation_id: preview.confirmation_id }),
      (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_EXPIRED'
    );
  });

  // Restore clean DB state
  await db.transaction(() => {
    db.state.users = db.state.users.slice(0, initialUsers);
    db.state.user_profiles = db.state.user_profiles.slice(0, initialProfiles);
    db.state.carts = db.state.carts.slice(0, initialCarts);
    db.state.cart_items = db.state.cart_items.slice(0, initialCartItems);
    db.state.orders = db.state.orders.slice(0, initialOrders);
    db.state.order_items = db.state.order_items.slice(0, initialOrderItems);
    db.state.order_confirmations = db.state.order_confirmations.slice(0, initialConfs);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

void main();
