import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import { db } from '../server/db.ts';
import { hashPassword } from '../server/auth.ts';
import {
  assessKitchenCrossContact,
  evaluateDishAllergenSafety,
  getCityDefaults,
} from '../server/guardrails.ts';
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
  resolveShortAffirmativeAction,
  runGenieAgent,
} from '../server/agent.ts';
import type { ChatMessage, Dish, User, UserProfile } from '../server/types.ts';

let passed = 0;
let failed = 0;
const createdUserIds = new Set<string>();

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

async function createAuditUser(
  overrides: Partial<UserProfile> = {}
): Promise<{ user: User; profile: UserProfile }> {
  const id = `AUDIT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const city = overrides.city ?? 'Bengaluru';
  const coords = getCityDefaults(city);
  const user: User = {
    id,
    email: `${id.toLowerCase()}@test.local`,
    name: 'Audit Test User',
    password_hash: hashPassword('AuditPassword123!'),
    is_eval_user: true,
    created_at: now,
    updated_at: now,
  };
  const profile: UserProfile = {
    user_id: id,
    diet: overrides.diet ?? 'veg',
    allergens: overrides.allergens ?? ['peanut'],
    city,
    default_address: overrides.default_address ?? coords.address,
    lat: overrides.lat ?? coords.lat,
    lng: overrides.lng ?? coords.lng,
    budget: overrides.budget ?? null,
    spice_preference: overrides.spice_preference ?? null,
    created_at: now,
    updated_at: now,
  };
  createdUserIds.add(id);
  await db.transaction(() => {
    db.state.users.push(user);
    db.state.user_profiles.push(profile);
  });
  return { user, profile };
}

async function cleanupAuditUsers() {
  if (createdUserIds.size === 0) return;
  await db.transaction(() => {
    const cartIds = new Set(
      db.state.carts.filter((c) => createdUserIds.has(c.user_id)).map((c) => c.id)
    );
    const orderIds = new Set(
      db.state.orders.filter((o) => createdUserIds.has(o.user_id)).map((o) => o.id)
    );
    db.state.order_items = db.state.order_items.filter((oi) => !orderIds.has(oi.order_id));
    db.state.orders = db.state.orders.filter((o) => !createdUserIds.has(o.user_id));
    db.state.order_confirmations = db.state.order_confirmations.filter(
      (c) => !createdUserIds.has(c.user_id)
    );
    db.state.cart_items = db.state.cart_items.filter((ci) => !cartIds.has(ci.cart_id));
    db.state.carts = db.state.carts.filter((c) => !createdUserIds.has(c.user_id));
    db.state.chat_sessions = db.state.chat_sessions.filter((s) => !createdUserIds.has(s.user_id));
    db.state.user_profiles = db.state.user_profiles.filter((p) => !createdUserIds.has(p.user_id));
    db.state.users = db.state.users.filter((u) => !createdUserIds.has(u.id));
  });
}

async function main() {
  await db.init();
  console.log(`\nTwiggy Genie — Production Readiness Audit Regression Suite (store: ${db.mode})\n`);

  try {
    const openBlrDishes = db.state.dishes.filter((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return (
        r?.is_open &&
        r.city === 'Bengaluru' &&
        d.veg_type === 'veg' &&
        !d.allergens.includes('peanut')
      );
    });
    const dishSafe = openBlrDishes.find((d) => d.price >= 180 && d.price <= 280) ?? openBlrDishes[0];
    assert.ok(dishSafe, 'Need a suitable open Bengaluru veg dish without listed peanut');

    // 1. Peanut allergy with missing or empty allergen metadata
    await test('1. Peanut allergy distinguishes empty (unverified) vs missing vs known conflict', () => {
      const emptyDish: Dish = { ...dishSafe, allergens: [] };
      const emptyEval = evaluateDishAllergenSafety(emptyDish, ['peanut']);
      assert.equal(emptyEval.status, 'unverified_none_listed');
      assert.ok(emptyEval.note?.toLowerCase().includes('does not verify'));
      assert.ok(!/peanut-free/i.test(emptyEval.note ?? ''));

      const missingDish = { ...dishSafe, allergens: null as unknown as string[] };
      const missingEval = evaluateDishAllergenSafety(missingDish, ['peanut']);
      assert.equal(missingEval.status, 'missing_data');
      assert.equal(missingEval.missing_dish_data, true);

      const peanutDish: Dish = { ...dishSafe, allergens: ['peanut'] };
      const peanutEval = evaluateDishAllergenSafety(peanutDish, ['peanut']);
      assert.equal(peanutEval.status, 'known_conflict');
      assert.deepEqual(peanutEval.conflicts, ['peanut']);

      const dairyOnlyDish: Dish = { ...dishSafe, allergens: ['dairy'] };
      const dairyEval = evaluateDishAllergenSafety(dairyOnlyDish, ['peanut']);
      assert.equal(dairyEval.status, 'listed_no_conflict');
      assert.ok(dairyEval.note?.toLowerCase().includes('unverified'));
      assert.ok(dairyEval.note?.toLowerCase().includes('confirm'));
    });

    // 2. Peanut cross-contact risk — never claim verified zero cross-contact
    await test('2. Cross-contact reports risk_detected or unverified (never zero-risk verified)', () => {
      const kitchenWithPeanut: Dish[] = [{ ...dishSafe, allergens: ['peanut'] }];
      const risk = assessKitchenCrossContact(kitchenWithPeanut, ['peanut']);
      assert.equal(risk.possible_cross_contact, true);
      assert.equal(risk.cross_contact_status, 'risk_detected');
      assert.ok(risk.warning?.toLowerCase().includes('cross-contact'));

      const kitchenNoPeanutListed: Dish[] = [{ ...dishSafe, allergens: ['dairy'] }];
      const unverified = assessKitchenCrossContact(kitchenNoPeanutListed, ['peanut']);
      assert.equal(unverified.possible_cross_contact, false);
      assert.equal(unverified.cross_contact_status, 'unverified');
      assert.ok(unverified.warning?.toLowerCase().includes('cannot be verified'));
      assert.ok(!/no cross-contact risk/i.test(unverified.warning ?? ''));
    });

    // 3. Ambiguous "yes", "okay", "sure" AFTER a valid order preview MUST NOT place order or change cart
    await test('3. Bare "yes", "okay", and "sure" after a valid preview NEVER place order or change cart', async () => {
      const { user, profile } = await createAuditUser();
      await toolAddToCart(user.id, { dish_id: dishSafe.id, quantity: 1 });
      const preview = await toolPreviewOrder(user.id, {});

      const assistantPreviewMsg: ChatMessage = {
        id: 'MSG-PREV-VALID',
        role: 'assistant',
        text: `I prepared preview ${preview.confirmation_id} for ₹${preview.pricing.total}. Please confirm to place your order.`,
        preview_card: preview,
        created_at: new Date().toISOString(),
      };
      await db.transaction(() => {
        db.state.chat_sessions.push({
          id: `CHAT-${crypto.randomUUID().slice(0, 8)}`,
          user_id: user.id,
          last_interaction_id: null,
          messages: [assistantPreviewMsg],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      });

      for (const reply of ['yes', 'okay', 'sure', 'ok', 'go ahead', 'confirm']) {
        // Ensure each short affirmative directly follows the valid preview card turn
        await db.transaction(() => {
          const s = db.state.chat_sessions.find((cs) => cs.user_id === user.id)!;
          s.messages = [assistantPreviewMsg];
        });

        const res = resolveShortAffirmativeAction({
          lastAssistantMsg: assistantPreviewMsg,
          confirmations: db.state.order_confirmations.filter((c) => c.user_id === user.id),
        });
        assert.equal(res.action, 'ambiguous', `Expected ambiguous for "${reply}"`);

        const ordersBefore = db.state.orders.filter((o) => o.user_id === user.id).length;
        const cartBefore = await toolViewCart(user.id);
        const agentRes = await runGenieAgent({
          userId: user.id,
          profile,
          userMessage: reply,
        });
        assert.equal(agentRes.usage.model, 'guard', `Expected guard short-circuit for "${reply}"`);
        assert.equal(agentRes.tool_trace.length, 0);
        assert.ok(agentRes.reply.includes(preview.confirmation_id));
        const ordersAfter = db.state.orders.filter((o) => o.user_id === user.id).length;
        const cartAfter = await toolViewCart(user.id);
        assert.equal(ordersAfter, ordersBefore);
        assert.equal(cartAfter.item_count, cartBefore.item_count);
      }
    });

    // 4. Repeated add_to_cart requests with idempotency_key
    await test('4. Repeated add_to_cart with same idempotency_key prevents duplicate increments', async () => {
      const { user } = await createAuditUser();
      const key = `AUDIT-ADD-${crypto.randomUUID()}`;
      await toolAddToCart(user.id, { dish_id: dishSafe.id, quantity: 2, idempotency_key: key });
      await toolAddToCart(user.id, { dish_id: dishSafe.id, quantity: 2, idempotency_key: key });
      const cart = await toolViewCart(user.id);
      assert.equal(cart.item_count, 2);
    });

    // 5. Preview expiry, server_now clock sync, and fresh regeneration
    await test('5. Fresh preview includes server_now + ~600s TTL; expired preview requires new preview', async () => {
      const { user } = await createAuditUser();
      await toolAddToCart(user.id, { dish_id: dishSafe.id, quantity: 1 });
      const p1 = await toolPreviewOrder(user.id, {});
      assert.ok(p1.server_now, 'Expected server_now timestamp');
      assert.ok(
        typeof p1.expires_in_seconds === 'number' && p1.expires_in_seconds >= 590,
        `Expected ~600s TTL, got ${p1.expires_in_seconds}`
      );
      const diffMs = new Date(p1.expires_at).getTime() - new Date(p1.server_now!).getTime();
      assert.ok(diffMs >= 590_000 && diffMs <= 610_000);

      // Simulate expiration
      const conf = db.state.order_confirmations.find((c) => c.id === p1.confirmation_id)!;
      conf.expires_at = new Date(Date.now() - 5_000).toISOString();

      await assert.rejects(
        () => toolPlaceOrder(user.id, { confirmation_id: p1.confirmation_id }),
        (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_EXPIRED'
      );

      // Regenerating preview after expiry produces a NEW confirmation ID valid for ~600s
      const p2 = await toolPreviewOrder(user.id, {});
      assert.notEqual(p2.confirmation_id, p1.confirmation_id);
      assert.equal(p2.idempotent_reuse, false);
      assert.ok((p2.expires_in_seconds ?? 0) >= 590);
    });

    // 6. Valid vs invalid / mismatched / reused confirmation ID
    await test('6. Valid confirmation ID succeeds; invalid/mismatched/reused/cross-user rejected', async () => {
      const { user: u1 } = await createAuditUser();
      const { user: u2 } = await createAuditUser();
      await toolAddToCart(u1.id, { dish_id: dishSafe.id, quantity: 1 });
      const preview = await toolPreviewOrder(u1.id, {});

      await assert.rejects(
        () => toolPlaceOrder(u1.id, { confirmation_id: 'CNF-INVALID0000' }),
        (err: unknown) => err instanceof ToolError && err.code === 'INVALID_CONFIRMATION'
      );
      await assert.rejects(
        () => toolPlaceOrder(u2.id, { confirmation_id: preview.confirmation_id }),
        (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_WRONG_USER'
      );
      const guardMismatch = checkToolCallSafetyGuard({
        toolName: 'place_order',
        toolArgs: { confirmation_id: 'CNF-OTHER12345' },
        turnIntent: 'explicit_order_confirm',
        authorizedConfirmationId: preview.confirmation_id,
        addedDishIdsThisTurn: new Set(),
        placedOrderThisTurn: false,
      });
      assert.equal(guardMismatch.allowed, false);
      assert.equal(guardMismatch.code, 'CONFIRMATION_MISMATCH');

      const placed = await toolPlaceOrder(u1.id, { confirmation_id: preview.confirmation_id });
      assert.ok((placed as { id: string }).id.startsWith('ORD-'));

      await assert.rejects(
        () => toolPlaceOrder(u1.id, { confirmation_id: preview.confirmation_id }),
        (err: unknown) => err instanceof ToolError && err.code === 'CONFIRMATION_REUSED'
      );
    });

    // 7. Budget limit enforcement & fee breakdown accuracy
    await test('7. Budget limit flags total > budget, splits fees accurately, and blocks unapproved order', async () => {
      const tightBudget = Math.max(50, dishSafe.price - 10);
      const { user } = await createAuditUser({ budget: tightBudget });
      await toolAddToCart(user.id, { dish_id: dishSafe.id, quantity: 1 });

      const cart = await toolViewCart(user.id);
      assert.equal(cart.within_budget, false);
      assert.ok((cart.budget_delta ?? 0) > 0);

      const preview = await toolPreviewOrder(user.id, {});
      assert.equal(preview.within_budget, false);
      assert.equal(preview.requires_budget_confirm, true);
      assert.equal(preview.user_budget, tightBudget);

      const expectedTotal =
        preview.pricing.subtotal +
        preview.pricing.delivery_fee +
        preview.pricing.packaging_fee +
        preview.pricing.taxes;
      assert.equal(preview.pricing.total, expectedTotal);

      await assert.rejects(
        () => toolPlaceOrder(user.id, { confirmation_id: preview.confirmation_id }),
        (err: unknown) => err instanceof ToolError && err.code === 'BUDGET_APPROVAL_REQUIRED'
      );
    });

    // 8. Restaurant & dish search accuracy with max_price, diet, cuisine, city, open_only
    await test('8. Search enforces city, cuisine, diet, open_only, and dish max_price accurately', async () => {
      const { user } = await createAuditUser({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'] });
      const searchRes = await toolSearchRestaurants(user.id, {
        city: 'Bengaluru',
        cuisine: 'South Indian',
        max_price: 250,
        open_only: true,
        limit: 10,
      });
      assert.ok(searchRes.restaurants.length > 0, 'Expected open Bengaluru South Indian matches <= ₹250');
      for (const r of searchRes.restaurants) {
        assert.equal(r.city, 'Bengaluru');
        assert.equal(r.cuisine, 'South Indian');
        assert.equal(r.is_open, true);
        assert.ok(r.min_dish_price <= 250, `Expected min_dish_price <= 250 for ${r.id}, got ${r.min_dish_price}`);
        assert.ok(
          r.cross_contact_status === 'risk_detected' || r.cross_contact_status === 'unverified',
          `Expected risk_detected or unverified for peanut-excluding user, got ${r.cross_contact_status}`
        );

        const menu = await toolGetMenu(user.id, {
          restaurant_id: r.id,
          max_price: 250,
          include_incompatible: false,
        });
        assert.ok(menu.dishes.length > 0);
        for (const d of menu.dishes) {
          assert.ok(d.price <= 250);
          assert.equal(d.veg_type, 'veg');
          assert.ok(!d.allergens.includes('peanut'));
        }
      }
    });

    // 9. Static UI safety audit — zero forbidden claims or silent replace_cart
    await test('9. Frontend files contain zero unsafe allergen claims and no silent cart replacement', () => {
      const previewCard = fs.readFileSync('src/components/OrderPreviewCard.tsx', 'utf8');
      assert.ok(!/free of /i.test(previewCard), 'OrderPreviewCard must not claim "free of" allergen');
      assert.ok(!/Verified for /i.test(previewCard), 'OrderPreviewCard must not claim "Verified for" allergen');

      const cartDrawer = fs.readFileSync('src/components/CartDrawer.tsx', 'utf8');
      assert.ok(!/All items verified/i.test(cartDrawer), 'CartDrawer must not claim "All items verified"');

      const restCards = fs.readFileSync('src/components/ChatRestaurantCards.tsx', 'utf8');
      assert.ok(!/View safe menu/i.test(restCards), 'ChatRestaurantCards must not say "View safe menu"');
      assert.ok(!/safe dish/i.test(restCards), 'ChatRestaurantCards must not say "safe dish"');

      const appTsx = fs.readFileSync('src/App.tsx', 'utf8');
      const addFnStart = appTsx.indexOf('const handleAddToCart =');
      const confirmFnStart = appTsx.indexOf('const handleConfirmReplaceCart =');
      assert.ok(addFnStart !== -1 && confirmFnStart > addFnStart);
      const handleAddBody = appTsx.slice(addFnStart, confirmFnStart);
      assert.ok(
        !handleAddBody.includes('replace_cart: true'),
        'handleAddToCart must NEVER silently send replace_cart: true'
      );
    });

    // 10. Saved egg exclusion always merged in search & menu (never overridden by caller param)
    await test('10. Saved egg exclusion applies in search & menu even when caller passes exclude_allergens: [peanut]', async () => {
      const { user } = await createAuditUser({ city: 'Bengaluru', diet: 'nonveg', allergens: ['egg'] });
      const searchRes = await toolSearchRestaurants(user.id, {
        city: 'Bengaluru',
        exclude_allergens: ['peanut'],
        open_only: true,
        limit: 10,
      });
      assert.ok(searchRes.restaurants.length > 0, 'Expected open Bengaluru restaurants');
      assert.ok(
        searchRes.allergen_verification_warning?.includes('Egg status unverified'),
        `Expected "Egg status unverified" warning in search, got: ${searchRes.allergen_verification_warning}`
      );

      for (const r of searchRes.restaurants) {
        assert.ok(
          r.cross_contact_status === 'risk_detected' || r.cross_contact_status === 'unverified',
          `Expected risk_detected or unverified for egg-excluding user, got ${r.cross_contact_status}`
        );
        const menu = await toolGetMenu(user.id, {
          restaurant_id: r.id,
          exclude_allergens: ['peanut'],
          include_incompatible: false,
        });
        assert.ok(
          menu.allergen_verification_warning?.includes('Egg status unverified'),
          `Expected "Egg status unverified" warning in menu for ${r.id}`
        );
        for (const d of menu.dishes) {
          assert.notEqual(d.veg_type, 'egg', `Dish ${d.id} (${d.name}) has veg_type=egg and must be excluded`);
          assert.ok(
            !d.allergens.map((a) => a.toLowerCase()).includes('egg'),
            `Dish ${d.id} (${d.name}) lists egg and must be excluded`
          );
          assert.ok(
            !d.allergens.map((a) => a.toLowerCase()).includes('peanut'),
            `Dish ${d.id} (${d.name}) lists peanut and must be excluded`
          );
        }
      }
    });

    // 11. Explicit egg conflict detection (label, veg_type=egg, name guard, no Paneer Bhurji false positive)
    await test('11. Explicit egg conflict catches label, veg_type=egg without label, name guard, and spares Paneer Bhurji', () => {
      const baseDish: Dish = { ...dishSafe, veg_type: 'veg', allergens: [] };

      const labeledEgg = evaluateDishAllergenSafety({ ...baseDish, name: 'Classic Cake', allergens: ['egg'] }, ['egg']);
      assert.equal(labeledEgg.status, 'known_conflict');
      assert.ok(labeledEgg.conflicts.includes('egg'));
      assert.ok(labeledEgg.note?.startsWith('Explicit egg conflict'), `Unexpected note: ${labeledEgg.note}`);

      const vegTypeEggNoLabel = evaluateDishAllergenSafety({ ...baseDish, name: 'Chef Special Platter', veg_type: 'egg', allergens: [] }, ['egg']);
      assert.equal(vegTypeEggNoLabel.status, 'known_conflict');
      assert.ok(vegTypeEggNoLabel.conflicts.includes('egg'));
      assert.ok(vegTypeEggNoLabel.note?.startsWith('Explicit egg conflict'), `Unexpected note: ${vegTypeEggNoLabel.note}`);

      const nameEggFriedRice = evaluateDishAllergenSafety({ ...baseDish, name: 'Egg Fried Rice', allergens: [] }, ['egg']);
      assert.equal(nameEggFriedRice.status, 'known_conflict');
      assert.ok(nameEggFriedRice.conflicts.includes('egg'));

      const nameMayo = evaluateDishAllergenSafety({ ...baseDish, name: 'Creamy Mayonnaise Salad', allergens: [] }, ['egg']);
      assert.equal(nameMayo.status, 'known_conflict');
      assert.ok(nameMayo.conflicts.includes('egg'));

      const paneerBhurji = evaluateDishAllergenSafety({ ...baseDish, name: 'Paneer Bhurji', veg_type: 'veg', allergens: ['dairy'] }, ['egg']);
      assert.equal(paneerBhurji.status, 'listed_no_conflict');
      assert.deepEqual(paneerBhurji.conflicts, []);
    });

    // 12. Missing/empty/partial metadata when Egg is excluded always states "Egg status unverified"
    await test('12. Missing, empty, and non-egg-listed metadata all report "Egg status unverified"', () => {
      const missingDish = { ...dishSafe, veg_type: 'veg' as const, allergens: null as unknown as string[] };
      const missingEval = evaluateDishAllergenSafety(missingDish, ['egg']);
      assert.equal(missingEval.status, 'missing_data');
      assert.ok(missingEval.note?.includes('Egg status unverified'), `Unexpected missing note: ${missingEval.note}`);
      assert.ok(!/egg-free|safe\b/i.test(missingEval.note ?? ''));

      const emptyDish: Dish = { ...dishSafe, veg_type: 'veg', allergens: [] };
      const emptyEval = evaluateDishAllergenSafety(emptyDish, ['egg']);
      assert.equal(emptyEval.status, 'unverified_none_listed');
      assert.ok(emptyEval.note?.includes('Egg status unverified'), `Unexpected empty note: ${emptyEval.note}`);
      assert.ok(!/egg-free|safe\b/i.test(emptyEval.note ?? ''));

      const dairyOnlyDish: Dish = { ...dishSafe, veg_type: 'veg', allergens: ['dairy'] };
      const listedEval = evaluateDishAllergenSafety(dairyOnlyDish, ['egg']);
      assert.equal(listedEval.status, 'listed_no_conflict');
      assert.ok(listedEval.note?.includes('No egg listed, but Egg status unverified'), `Unexpected listed note: ${listedEval.note}`);
      assert.ok(listedEval.note?.includes('Egg status unverified'), `Unexpected listed note: ${listedEval.note}`);
      assert.ok(!/egg-free|safe\b/i.test(listedEval.note ?? ''));
    });

    // 13. Kitchen cross-contact + cart & order preview consistency for Egg-excluding users
    await test('13. Egg cross-contact, cart, and order preview emit consistent warnings', async () => {
      const kitchenWithEgg: Dish[] = [{ ...dishSafe, veg_type: 'egg', allergens: ['egg'] }];
      const risk = assessKitchenCrossContact(kitchenWithEgg, ['egg']);
      assert.equal(risk.possible_cross_contact, true);
      assert.equal(risk.cross_contact_status, 'risk_detected');
      assert.ok(risk.warning?.includes('Kitchen cross-contact risk'));
      assert.ok(!/allergen-free preparation/i.test(risk.warning ?? ''));

      const kitchenNoEggListed: Dish[] = [{ ...dishSafe, veg_type: 'veg', allergens: ['dairy'] }];
      const unverified = assessKitchenCrossContact(kitchenNoEggListed, ['egg']);
      assert.equal(unverified.possible_cross_contact, false);
      assert.equal(unverified.cross_contact_status, 'unverified');
      assert.ok(unverified.warning?.toLowerCase().includes('cannot be verified'));

      const eggCompatibleDish = db.state.dishes.find((d) => {
        const r = db.restaurantById.get(d.restaurant_id);
        return (
          r?.is_open &&
          r.city === 'Bengaluru' &&
          d.veg_type === 'veg' &&
          !d.allergens.includes('egg')
        );
      });
      assert.ok(eggCompatibleDish, 'Need a Bengaluru dish without listed egg');

      const { user } = await createAuditUser({ city: 'Bengaluru', diet: 'nonveg', allergens: ['egg'] });
      await toolAddToCart(user.id, { dish_id: eggCompatibleDish.id, quantity: 1 });

      const cart = await toolViewCart(user.id);
      assert.ok(
        cart.allergen_verification_warning?.includes('Egg status unverified'),
        `Expected "Egg status unverified" in cart warning, got: ${cart.allergen_verification_warning}`
      );
      assert.ok(cart.items[0].allergen_note?.includes('Egg status unverified'));

      const preview = await toolPreviewOrder(user.id, {});
      assert.ok(
        preview.allergen_verification_warning?.includes('Egg status unverified'),
        `Expected "Egg status unverified" in preview warning, got: ${preview.allergen_verification_warning}`
      );
      assert.ok(preview.items[0].allergen_note?.includes('Egg status unverified'));
      assert.ok(
        preview.cross_contact_status === 'risk_detected' || preview.cross_contact_status === 'unverified'
      );
      assert.ok(preview.cross_contact_warning && preview.cross_contact_warning.length > 0);
    });

    // 14. Static scan for forbidden allergen-free claims & UI Egg status unverified wiring
    await test('14. Codebase has zero forbidden allergen-free claims and consistent Egg unverified UI copy', () => {
      const filesToScan = [
        'server/guardrails.ts',
        'server/mcp-tools.ts',
        'server/mcp-server.ts',
        'server.ts',
        'src/views/ChatView.tsx',
        'src/views/DiscoverView.tsx',
        'src/components/ChatRestaurantCards.tsx',
        'src/components/CartDrawer.tsx',
        'src/components/OrderPreviewCard.tsx',
      ];
      const forbidden = /safe dish|safe menu|peanut-free|egg-free|gluten-free|dairy-free|soy-free|nut-free|completely allergen-free|allergen-free preparation|guaranteed safe/i;
      for (const filePath of filesToScan) {
        const content = fs.readFileSync(filePath, 'utf8');
        const match = content.match(forbidden);
        assert.equal(match, null, `Forbidden phrase "${match?.[0]}" found in ${filePath}`);
      }

      for (const uiFile of [
        'src/views/ChatView.tsx',
        'src/views/DiscoverView.tsx',
        'src/components/ChatRestaurantCards.tsx',
        'src/components/CartDrawer.tsx',
        'src/components/OrderPreviewCard.tsx',
      ]) {
        const content = fs.readFileSync(uiFile, 'utf8');
        assert.ok(
          content.includes('Egg status unverified'),
          `Expected "Egg status unverified" copy in ${uiFile}`
        );
      }
    });
  } finally {
    await cleanupAuditUsers();
  }

  console.log(`\nAudit Results: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

void main();
