import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../server/db.ts';
import {
  ALL_ALLERGENS,
  type Allergen,
} from '../server/types.ts';
import {
  assessKitchenCrossContact,
  evaluateDishAllergenSafety,
  findAllergenConflicts,
} from '../server/guardrails.ts';
import {
  ToolError,
  buildCartView,
  toolAddToCart,
  toolGetMenu,
  toolPlaceOrder,
  toolPreviewOrder,
  toolSearchRestaurants,
} from '../server/mcp-tools.ts';
import type { Dish } from '../server/types.ts';

const FORBIDDEN_UI_COPY_RE =
  /\b(safe dishes|safe for my profile|verified peanut[-\s]?free|verified egg[-\s]?free|verified allergen[-\s]?free|allergen[-\s]?free|allergy[-\s]?free|guaranteed safe|completely safe|100% safe|no cross[-\s]?contact risk)\b/i;

function makeDish(overrides: Partial<Dish> = {}): Dish {
  return {
    id: 'FS-D1',
    restaurant_id: 'FS-R1',
    name: 'Plain Steamed Rice',
    veg_type: 'veg',
    jain_friendly: true,
    spice_level: 0,
    allergens: [],
    price: 120,
    prep_minutes: 10,
    rating: 4.2,
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

async function run() {
  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      console.log(`  PASS  ${name}`);
      passed++;
    } catch (err) {
      failed++;
      console.error(`  FAIL  ${name}`);
      console.error('       ', err instanceof Error ? err.message : err);
    }
  }

  await db.init();
  console.log('\n=== Twiggy Genie Comprehensive Food Safety & 7-Allergen Regression Tests ===\n');

  const nameGuardSamples: Record<Allergen, string> = {
    dairy: 'Paneer Tikka Masala',
    gluten: 'Garlic Naan',
    soy: 'Tofu Stir Fry',
    peanut: 'Peanut Chutney Bowl',
    tree_nut: 'Cashew Korma',
    egg: 'Masala Omelette',
    shellfish: 'Coastal Prawn Curry',
  };

  // 1. Explicit dataset declarations blocked across all 7 allergens in search, menu, and cart
  await test('1. All 7 supported allergens are hard-blocked across search, menu, and add_to_cart', async () => {
    assert.deepEqual(
      [...ALL_ALLERGENS].sort(),
      ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut']
    );

    for (const allergen of ALL_ALLERGENS) {
      const userId = `FS-USER-${allergen}-${Date.now()}`;
      await db.transaction(() => {
        db.state.users.push({
          id: userId,
          email: `${userId.toLowerCase()}@test.local`,
          name: `Test ${allergen}`,
          password_hash: 'x',
          is_eval_user: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        db.state.user_profiles.push({
          user_id: userId,
          diet: 'nonveg',
          allergens: [allergen],
          city: 'Bengaluru',
          default_address: 'Indiranagar, Bengaluru',
          lat: 12.9716,
          lng: 77.5946,
          budget: 2000,
          spice_preference: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      });

      const targetDish = db.state.dishes.find((d) => {
        const r = db.restaurantById.get(d.restaurant_id);
        return (
          r &&
          r.is_open &&
          Array.isArray(d.allergens) &&
          d.allergens.includes(allergen)
        );
      });
      assert.ok(targetDish, `Expected open dish declaring ${allergen}`);
      const targetRest = db.restaurantById.get(targetDish.restaurant_id)!;

      // Search must carry unverified warning naming the excluded allergen
      const searchRes = await toolSearchRestaurants(userId, {
        city: targetRest.city,
        open_only: true,
        limit: 40,
      });
      assert.ok(
        searchRes.allergen_verification_warning &&
          searchRes.allergen_verification_warning.toLowerCase().includes(allergen.replace('_', ' ').split(' ')[0]),
        `Search warning missing for ${allergen}: ${searchRes.allergen_verification_warning}`
      );

      // Menu with include_incompatible: false must exclude the conflicting dish
      const menuRes = await toolGetMenu(userId, {
        restaurant_id: targetDish.restaurant_id,
        include_incompatible: false,
      });
      assert.ok(
        !menuRes.dishes.some((d) => d.id === targetDish.id),
        `Menu leaked dish ${targetDish.id} with explicit ${allergen}`
      );

      // Cart addition must reject with ALLERGEN_VIOLATION
      await assert.rejects(
        () => toolAddToCart(userId, { dish_id: targetDish.id, quantity: 1 }),
        (err: unknown) => err instanceof ToolError && err.code === 'ALLERGEN_VIOLATION',
        `Expected ALLERGEN_VIOLATION for ${allergen} on ${targetDish.id}`
      );
    }
  });

  // 2. Conservative name-guard catches undeclared allergens for all 7 allergens
  await test('2. Name-guard blocks undeclared allergens for all 7 fields even when allergens array is empty', () => {
    for (const allergen of ALL_ALLERGENS) {
      const dish = makeDish({ name: nameGuardSamples[allergen], allergens: [] });
      const check = findAllergenConflicts(dish, [allergen]);
      assert.ok(check.conflicts.includes(allergen), `Name guard missed ${allergen} on "${dish.name}"`);
      assert.equal(check.source, 'name_guard');

      const evalRes = evaluateDishAllergenSafety(dish, [allergen]);
      assert.equal(evalRes.status, 'known_conflict');
      assert.ok(evalRes.note?.toLowerCase().includes('blocked'));
    }
  });

  // 3. Missing/incomplete metadata is never treated as allergen-free
  await test('3. Missing, non-array, or malformed allergen metadata is flagged missing_data and never allergen-free', () => {
    for (const badAllergens of [undefined, null, 'peanut', ['mystery_allergen'], ['']]) {
      const dish = makeDish({ allergens: badAllergens as unknown as string[] });
      const evalRes = evaluateDishAllergenSafety(dish, ['peanut']);
      assert.equal(evalRes.status, 'missing_data', `Expected missing_data for ${JSON.stringify(badAllergens)}`);
      assert.ok(evalRes.missing_dish_data);
      assert.ok(evalRes.note?.toLowerCase().includes('unverified') || evalRes.note?.toLowerCase().includes('cannot be verified'));
      assert.ok(!FORBIDDEN_UI_COPY_RE.test(evalRes.note ?? ''), evalRes.note ?? '');
    }
  });

  // 4. Empty allergens array distinguishes unverified_none_listed vs kitchen cross-contact risk
  await test('4. Empty allergens array is unverified_none_listed and cross-contact distinguishes risk_detected vs unverified', () => {
    const cleanDish = makeDish({ name: 'Plain Rice', allergens: [] });
    const evalRes = evaluateDishAllergenSafety(cleanDish, ['dairy']);
    assert.equal(evalRes.status, 'unverified_none_listed');
    assert.ok(evalRes.note?.toLowerCase().includes('does not verify'));
    assert.ok(!FORBIDDEN_UI_COPY_RE.test(evalRes.note ?? ''));

    const withRisk = assessKitchenCrossContact(
      [cleanDish, makeDish({ id: 'FS-D2', name: 'Butter Dal', allergens: ['dairy'] })],
      ['dairy']
    );
    assert.equal(withRisk.cross_contact_status, 'risk_detected');
    assert.equal(withRisk.possible_cross_contact, true);
    assert.ok(withRisk.warning?.includes('dairy'));

    const withoutRiskListed = assessKitchenCrossContact([cleanDish], ['dairy']);
    assert.equal(withoutRiskListed.cross_contact_status, 'unverified');
    assert.equal(withoutRiskListed.possible_cross_contact, false);
    assert.ok(withoutRiskListed.warning?.toLowerCase().includes('cannot be verified'));
    assert.ok(!FORBIDDEN_UI_COPY_RE.test(withoutRiskListed.warning ?? ''));
  });

  // 5. Profile change invalidates preview & fails cart validation + blocks place_order
  await test('5. Changing excluded allergens after adding to cart blocks preview and place_order', async () => {
    const userId = `FS-PROF-${Date.now()}`;
    await db.transaction(() => {
      db.state.users.push({
        id: userId,
        email: `${userId.toLowerCase()}@test.local`,
        name: 'Profile Change Test',
        password_hash: 'x',
        is_eval_user: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      db.state.user_profiles.push({
        user_id: userId,
        diet: 'nonveg',
        allergens: [],
        city: 'Bengaluru',
        default_address: 'Indiranagar, Bengaluru',
        lat: 12.9716,
        lng: 77.5946,
        budget: 2000,
        spice_preference: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    });

    const dairyDish = db.state.dishes.find((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return r && r.is_open && r.city === 'Bengaluru' && Array.isArray(d.allergens) && d.allergens.includes('dairy');
    });
    assert.ok(dairyDish, 'Expected open Bengaluru dairy dish');

    await toolAddToCart(userId, { dish_id: dairyDish.id, quantity: 1 });
    const preview = await toolPreviewOrder(userId, {});
    assert.ok(preview.confirmation_id);

    // User now updates profile to exclude dairy
    await db.transaction(() => {
      const p = db.state.user_profiles.find((pr) => pr.user_id === userId)!;
      p.allergens = ['dairy'];
    });

    const revalidated = buildCartView(userId);
    assert.equal(revalidated.all_items_safe, false);
    assert.ok(revalidated.validation_issues.length > 0);
    assert.ok(revalidated.items[0].allergen_conflicts.includes('dairy'));

    await assert.rejects(
      () => toolPreviewOrder(userId, {}),
      (err: unknown) => err instanceof ToolError && err.code === 'ALLERGEN_VIOLATION'
    );
    await assert.rejects(
      () => toolPlaceOrder(userId, { confirmation_id: preview.confirmation_id }),
      (err: unknown) => err instanceof ToolError && err.code === 'ALLERGEN_VIOLATION'
    );
  });

  // 6. Frontend UI source contains zero unsupported allergen-free / safe-dishes claims
  await test('6. All frontend views/components contain zero unsupported allergen-free or safe-dish claims', () => {
    const dirs = ['src/views', 'src/components', 'src/lib'];
    for (const dir of dirs) {
      const fullDir = path.resolve(process.cwd(), dir);
      for (const file of fs.readdirSync(fullDir)) {
        if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue;
        const content = fs.readFileSync(path.join(fullDir, file), 'utf8');
        const match = content.match(FORBIDDEN_UI_COPY_RE);
        assert.equal(match, null, `Forbidden claim "${match?.[0]}" found in ${dir}/${file}`);
      }
    }
  });

  // 7. Live HTTP PUT /api/profile revalidates cart & invalidates active confirmation_id (if server reachable)
  await test('7. Live PUT /api/profile returns revalidated cart conflicts and invalidates active confirmations', async () => {
    const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3000';
    let healthy = false;
    try {
      const h = await fetch(`${baseUrl}/api/health`);
      healthy = h.ok;
    } catch {
      healthy = false;
    }
    if (!healthy) {
      console.log('        (skipped live HTTP check — dev server not reachable)');
      return;
    }

    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 2000 }),
    });
    assert.ok(tokenRes.status === 200 || tokenRes.status === 201, `Expected 200/201, got ${tokenRes.status}`);
    const { token } = (await tokenRes.json()) as { token: string };
    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    const dairyDish = db.state.dishes.find((d) => {
      const r = db.restaurantById.get(d.restaurant_id);
      return r && r.is_open && r.city === 'Bengaluru' && Array.isArray(d.allergens) && d.allergens.includes('dairy');
    })!;

    const addRes = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ dish_id: dairyDish.id, quantity: 1 }),
    });
    assert.ok(addRes.status === 200 || addRes.status === 201, `addRes status ${addRes.status}`);

    const prevRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.ok(prevRes.status === 200 || prevRes.status === 201, `prevRes status ${prevRes.status}`);
    const preview = (await prevRes.json()) as { confirmation_id: string };

    const profRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ allergens: ['dairy'] }),
    });
    assert.equal(profRes.status, 200);
    const profBody = (await profRes.json()) as {
      invalidated_confirmations: number;
      profile_change_warnings: string[];
      cart: { all_items_safe: boolean; validation_issues: string[] };
    };
    assert.ok(profBody.invalidated_confirmations >= 1, 'Expected active confirmation to be invalidated');
    assert.equal(profBody.cart.all_items_safe, false);
    assert.ok(profBody.profile_change_warnings.length > 0);

    // Confirm old confirmation ID cannot place order
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    assert.ok(ordRes.status >= 400, `Expected rejected order after profile change, got ${ordRes.status}`);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
