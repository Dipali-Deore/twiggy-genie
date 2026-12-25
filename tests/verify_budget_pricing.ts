import assert from 'node:assert/strict';
import crypto from 'crypto';
import { db } from '../server/db.ts';
import { hashPassword } from '../server/auth.ts';
import {
  FREE_DELIVERY_THRESHOLD,
  GST_RATE,
  MAX_DELIVERY_FEE_INR,
  MIN_DELIVERY_FEE_INR,
  PACKAGING_FEE_INR,
  computeOrderPricing,
  evaluateBudgetStatus,
  evaluateDishAllergenSafety,
  formatINR,
  getCityDefaults,
  isDishCompatibleWithDiet,
  roundINR,
} from '../server/guardrails.ts';
import {
  ToolError,
  buildCartView,
  clearUserCart,
  toolAddToCart,
  toolPlaceOrder,
  toolPreviewOrder,
  updateCartItemQuantity,
} from '../server/mcp-tools.ts';
import type { User, UserProfile } from '../server/types.ts';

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

async function createIsolatedUser(budget: number | null): Promise<{ user: User; profile: UserProfile }> {
  const id = `BGT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const coords = getCityDefaults('Bengaluru');
  const user: User = {
    id,
    email: `${id.toLowerCase()}@test.local`,
    name: 'Budget Pricing Test User',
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
    budget,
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

async function main() {
  await db.init();
  console.log(`\nTwiggy Genie — Smart Budget & Authoritative Pricing Tests (store: ${db.mode})\n`);

  const initialUsers = db.state.users.length;
  const initialProfiles = db.state.user_profiles.length;
  const initialCarts = db.state.carts.length;
  const initialCartItems = db.state.cart_items.length;
  const initialConfs = db.state.order_confirmations.length;
  const initialOrders = db.state.orders.length;
  const initialOrderItems = db.state.order_items.length;

  try {
    // 1. Empty cart & free-delivery threshold boundaries
    await test('1. Empty cart and ₹598 / ₹599 free-delivery boundary values', () => {
      const empty = computeOrderPricing([], 5);
      assert.equal(empty.subtotal, 0);
      assert.equal(empty.discount_amount, 0);
      assert.equal(empty.discount_label, null);
      assert.equal(empty.delivery_fee, 0);
      assert.equal(empty.packaging_fee, 0);
      assert.equal(empty.taxes, 0);
      assert.equal(empty.total, 0);

      const justBelow = computeOrderPricing([{ quantity: 1, unit_price: 598, prep_minutes: 15 }], 4);
      assert.equal(justBelow.delivery_fee, 25); // round(15 + 4*2.5) = 25
      assert.equal(justBelow.packaging_fee, PACKAGING_FEE_INR);
      assert.equal(justBelow.taxes, Math.round(598 * GST_RATE)); // 30
      assert.equal(justBelow.total, 598 + 25 + 10 + 30);

      const atThreshold = computeOrderPricing(
        [{ quantity: 1, unit_price: FREE_DELIVERY_THRESHOLD, prep_minutes: 15 }],
        4
      );
      assert.equal(atThreshold.delivery_fee, 0);
      assert.equal(atThreshold.packaging_fee, PACKAGING_FEE_INR);
      assert.equal(atThreshold.taxes, Math.round(FREE_DELIVERY_THRESHOLD * GST_RATE));
      assert.equal(atThreshold.total, FREE_DELIVERY_THRESHOLD + 0 + PACKAGING_FEE_INR + atThreshold.taxes);
    });

    // 2. Delivery fee floor (₹19) and cap (₹45), packaging fee, and GST
    await test('2. Delivery fee clamps cleanly between ₹19 and ₹45 across distances', () => {
      const near = computeOrderPricing([{ quantity: 1, unit_price: 200, prep_minutes: 10 }], 0.2);
      assert.equal(near.delivery_fee, MIN_DELIVERY_FEE_INR);

      const far = computeOrderPricing([{ quantity: 1, unit_price: 200, prep_minutes: 10 }], 25);
      assert.equal(far.delivery_fee, MAX_DELIVERY_FEE_INR);

      const mid = computeOrderPricing([{ quantity: 1, unit_price: 200, prep_minutes: 10 }], 6);
      assert.equal(mid.delivery_fee, 30); // 15 + 6*2.5
      assert.equal(mid.taxes, 10); // 5% of 200
      assert.equal(mid.packaging_fee, 10);
      assert.equal(mid.total, 250);
    });

    // 3. Verified-only discounts & no invented savings
    await test('3. Never invents discounts; applies only verified positive discounts capped at subtotal', () => {
      const base = computeOrderPricing([{ quantity: 2, unit_price: 150, prep_minutes: 12 }], 4);
      assert.equal(base.discount_amount, 0);
      assert.equal(base.discount_label, null);

      const unverified = computeOrderPricing([{ quantity: 2, unit_price: 150, prep_minutes: 12 }], 4, {
        discount: { amount: 100, label: 'FAKEPROMO', verified: false },
      });
      assert.equal(unverified.discount_amount, 0);
      assert.equal(unverified.discount_label, null);
      assert.equal(unverified.total, base.total);

      const negative = computeOrderPricing([{ quantity: 2, unit_price: 150, prep_minutes: 12 }], 4, {
        discount: { amount: -50, label: 'INVALID', verified: true },
      });
      assert.equal(negative.discount_amount, 0);

      const verified = computeOrderPricing([{ quantity: 2, unit_price: 150, prep_minutes: 12 }], 4, {
        discount: { amount: 50, label: 'Partner ₹50 Off', verified: true },
      });
      assert.equal(verified.subtotal, 300);
      assert.equal(verified.discount_amount, 50);
      assert.equal(verified.discount_label, 'Partner ₹50 Off');
      assert.equal(verified.taxable_amount, 250);
      assert.equal(verified.taxes, Math.round(250 * 0.05)); // 13
      assert.equal(verified.total, 250 + verified.delivery_fee + 10 + 13);

      const overCap = computeOrderPricing([{ quantity: 1, unit_price: 120, prep_minutes: 12 }], 4, {
        discount: { amount: 500, label: 'Full Voucher', verified: true },
      });
      assert.equal(overCap.discount_amount, 120);
      assert.equal(overCap.taxable_amount, 0);
      assert.equal(overCap.taxes, 0);
      assert.equal(overCap.total, overCap.delivery_fee + 10);
    });

    // 4. Multiple dishes & multiple quantities with rounding consistency
    await test('4. Multiple dishes and quantities aggregate subtotal, max prep, GST, and total consistently', () => {
      const p = computeOrderPricing(
        [
          { quantity: 3, unit_price: 119.4, prep_minutes: 14 }, // rounded unit 119 * 3 = 357
          { quantity: 2, unit_price: 85.6, prep_minutes: 22 }, // rounded unit 86 * 2 = 172
        ],
        3.2
      );
      assert.equal(p.subtotal, 357 + 172); // 529
      assert.equal(p.prep_minutes, 22);
      assert.equal(p.delivery_fee, Math.min(45, Math.max(19, Math.round(15 + 3.2 * 2.5)))); // 23
      assert.equal(p.packaging_fee, 10);
      assert.equal(p.taxes, Math.round(529 * 0.05)); // 26
      assert.equal(p.total, 529 + 23 + 10 + 26); // 588
      assert.equal(roundINR(-0), 0);
      assert.equal(roundINR(Number.NaN), 0);
      assert.equal(formatINR(1250.4), '₹1,250');
    });

    // 5. Budget boundary status labels
    await test('5. evaluateBudgetStatus handles exact match, ₹1 over, remaining amount, and no budget', () => {
      const noBudget = evaluateBudgetStatus(400, null);
      assert.equal(noBudget.budget_status, 'no_budget_set');
      assert.equal(noBudget.within_budget, null);

      const exact = evaluateBudgetStatus(400, 400);
      assert.equal(exact.within_budget, true);
      assert.equal(exact.budget_delta, 0);
      assert.equal(exact.budget_label, 'Within budget (exact match)');

      const under = evaluateBudgetStatus(355, 400);
      assert.equal(under.within_budget, true);
      assert.equal(under.budget_delta, -45);
      assert.equal(under.budget_label, 'Within budget (₹45 remaining)');

      const overOne = evaluateBudgetStatus(401, 400);
      assert.equal(overOne.within_budget, false);
      assert.equal(overOne.budget_delta, 1);
      assert.equal(overOne.budget_label, 'Exceeds budget by ₹1');
    });

    // 6. Real cart lifecycle recalculates immediately + recommends safe cheaper alternatives
    const candidateDishes = db.state.dishes.filter((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return (
        r?.is_open &&
        r.city === 'Bengaluru' &&
        d.veg_type === 'veg' &&
        !d.allergens.includes('peanut') &&
        d.price >= 240
      );
    });
    const priceyDish = candidateDishes[0];
    assert.ok(priceyDish, 'Expected a veg Bengaluru dish >= ₹240');

    const { user, profile } = await createIsolatedUser(280);

    await test('6. Cart recalculates immediately on add/update/remove/clear and suggests safe cheaper alternatives when over budget', async () => {
      await toolAddToCart(user.id, { dish_id: priceyDish.id, quantity: 2 });
      const cart1 = buildCartView(user.id);
      assert.equal(cart1.pricing.subtotal, priceyDish.price * 2);
      assert.equal(cart1.within_budget, false);
      assert.ok(cart1.budget_label.startsWith('Exceeds budget by ₹'));
      assert.ok(Array.isArray(cart1.cheaper_alternatives) && cart1.cheaper_alternatives.length > 0);

      // Every suggested alternative must be strictly cheaper and obey diet + allergen rules
      for (const alt of cart1.cheaper_alternatives) {
        assert.ok(alt.estimated_final_total < cart1.pricing.total);
        const dish = db.dishById.get(alt.dish_id)!;
        assert.ok(isDishCompatibleWithDiet(dish, profile.diet));
        const aEval = evaluateDishAllergenSafety(dish, profile.allergens);
        assert.equal(aEval.conflicts.length, 0);
        assert.equal(aEval.missing_dish_data, false);
      }

      // Reduce quantity to 1 → immediate recalculation
      const cart2 = await updateCartItemQuantity(user.id, priceyDish.id, 1);
      assert.equal(cart2.item_count, 1);
      assert.equal(cart2.pricing.subtotal, priceyDish.price);
      assert.ok(cart2.pricing.total < cart1.pricing.total);

      // Preview blocks unapproved over-budget place_order
      const preview = await toolPreviewOrder(user.id, {});
      assert.equal(preview.within_budget, false);
      assert.equal(preview.requires_budget_confirm, true);
      assert.ok(preview.budget_label?.startsWith('Exceeds budget by ₹'));
      assert.ok(preview.budget_warning?.includes('Final payable total'));

      await assert.rejects(
        () => toolPlaceOrder(user.id, { confirmation_id: preview.confirmation_id }),
        (err: unknown) => err instanceof ToolError && err.code === 'BUDGET_APPROVAL_REQUIRED'
      );

      // Clear cart → totals reset immediately to 0
      const emptyCart = await clearUserCart(user.id);
      assert.equal(emptyCart.item_count, 0);
      assert.equal(emptyCart.pricing.total, 0);
      assert.equal(emptyCart.cheaper_alternatives.length, 0);
    });

    // 7. Live HTTP authoritativeness: tampered client totals/discounts are ignored
    await test('7. Live HTTP endpoints ignore tampered client prices, totals, taxes, and fake discounts', async () => {
      const baseUrl = 'http://localhost:3000';
      const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tamper Test User',
          city: 'Bengaluru',
          diet: 'veg',
          allergens: ['peanut'],
          budget: 250,
        }),
      });
      assert.ok(tokenRes.status === 200 || tokenRes.status === 201);
      const tokenJson = (await tokenRes.json()) as { token: string };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenJson.token}`,
      };

      const addRes = await fetch(`${baseUrl}/api/cart/items`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          dish_id: priceyDish.id,
          quantity: 1,
          unit_price: 1,
          subtotal: 1,
          total: 1,
          delivery_fee: 0,
          packaging_fee: 0,
          taxes: 0,
          discount_amount: 999,
        }),
      });
      assert.equal(addRes.status, 201);
      const addData = (await addRes.json()) as {
        cart: {
          pricing: { subtotal: number; discount_amount: number; packaging_fee: number; total: number };
          within_budget: boolean;
          budget_label: string;
        };
      };
      assert.equal(addData.cart.pricing.subtotal, priceyDish.price);
      assert.equal(addData.cart.pricing.discount_amount, 0);
      assert.equal(addData.cart.pricing.packaging_fee, 10);
      assert.ok(addData.cart.pricing.total > priceyDish.price);
      assert.equal(addData.cart.within_budget, false);
      assert.ok(addData.cart.budget_label.startsWith('Exceeds budget by ₹'));

      const previewRes = await fetch(`${baseUrl}/api/orders/preview`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          total: 10,
          discount_amount: 500,
          within_budget: true,
        }),
      });
      assert.ok(previewRes.status === 200 || previewRes.status === 201);
      const previewData = (await previewRes.json()) as {
        pricing: { subtotal: number; discount_amount: number; total: number };
        within_budget: boolean;
        budget_label: string;
      };
      assert.equal(previewData.pricing.subtotal, priceyDish.price);
      assert.equal(previewData.pricing.discount_amount, 0);
      assert.equal(previewData.pricing.total, addData.cart.pricing.total);
      assert.equal(previewData.within_budget, false);
      assert.ok(previewData.budget_label.startsWith('Exceeds budget by ₹'));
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
