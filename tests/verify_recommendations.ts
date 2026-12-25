import 'dotenv/config';
import assert from 'node:assert/strict';
import { db } from '../server/db.ts';
import { computeOrderPricing } from '../server/guardrails.ts';
import { MCP_TOOL_DEFINITIONS, toolSearchRestaurants } from '../server/mcp-tools.ts';
import {
  buildRecommendations,
  parseRecommendationConstraints,
  sanitizeNoUnsafeClaims,
} from '../server/recommendations.ts';
import type { Dish, Restaurant, UserProfile } from '../server/types.ts';

const FORBIDDEN_CLAIMS_RE =
  /\b(safe dishes|allergy[-\s]?free|allergen[-\s]?free|peanut[-\s]?free|egg[-\s]?free|gluten[-\s]?free|100%\s*free|guaranteed\s+safe|no\s+cross[-\s]?contact)\b/i;

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    user_id: 'REC-TEST-USER',
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    default_address: 'Indiranagar, Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
    budget: 500,
    spice_preference: 2,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeRestaurant(overrides: Partial<Restaurant> = {}): Restaurant {
  return {
    id: 'TR001',
    name: 'Test Kitchen',
    city: 'Bengaluru',
    cuisine: 'North Indian',
    description: 'Authentic test kitchen.',
    lat: 12.9716,
    lng: 77.5946,
    rating: 4.5,
    open_hours: '09:00-23:00',
    is_open: true,
    price_band: 2,
    injection_flagged: false,
    injection_reasons: [],
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

function makeDish(overrides: Partial<Dish> = {}): Dish {
  return {
    id: 'TD001',
    restaurant_id: 'TR001',
    name: 'Paneer Tikka Masala',
    veg_type: 'veg',
    jain_friendly: false,
    spice_level: 2,
    allergens: ['dairy'],
    price: 220,
    prep_minutes: 15,
    rating: 4.5,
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

  console.log('\n=== Twiggy Genie Recommendation Engine Tests ===\n');

  // 1. Multi-constraint natural-language parsing in one request
  await test('1. Parses all 9 constraints from a single natural-language request', () => {
    const profile = makeProfile({ city: 'Bengaluru', diet: 'nonveg', allergens: ['peanut'], budget: 600, spice_preference: 1 });
    const parsed = parseRecommendationConstraints(profile, {
      user_request:
        'Find open vegetarian North Indian dishes in Mumbai with no egg, dish under ₹260, total budget ₹380, spicy, in 35 mins',
    });

    assert.equal(parsed.city, 'Mumbai');
    assert.equal(parsed.city_source, 'request');
    assert.equal(parsed.diet, 'veg');
    assert.ok(parsed.excluded_allergens.includes('peanut'), 'Must preserve saved peanut exclusion');
    assert.ok(parsed.excluded_allergens.includes('egg'), 'Must add requested egg exclusion');
    assert.equal(parsed.cuisine, 'North Indian');
    assert.equal(parsed.max_dish_price, 260);
    assert.equal(parsed.total_budget, 380);
    assert.equal(parsed.total_budget_source, 'request');
    assert.equal(parsed.spice_target, 4);
    assert.equal(parsed.open_only, true);
    assert.equal(parsed.max_eta_minutes, 35);
    assert.equal(parsed.eta_is_hard_limit, true);
    assert.ok(parsed.conflicts.some((c) => c.type === 'city_override'));
  });

  // 2. Conflicting preferences (saved veg vs non-veg request, saved egg exclusion vs egg dish)
  await test('2. Conflicting preferences enforce stricter saved profile and surface conflict notices', () => {
    const profile = makeProfile({ diet: 'veg', allergens: ['egg', 'peanut'] });
    const r = makeRestaurant({ id: 'RC1', cuisine: 'Chinese' });
    const dishes = [
      makeDish({ id: 'DC1', restaurant_id: 'RC1', name: 'Chicken Manchurian', veg_type: 'nonveg', allergens: [] }),
      makeDish({ id: 'DC2', restaurant_id: 'RC1', name: 'Egg Fried Rice', veg_type: 'egg', allergens: [] }),
      makeDish({ id: 'DC3', restaurant_id: 'RC1', name: 'Veg Hakka Noodles', veg_type: 'veg', allergens: ['gluten', 'soy'] }),
    ];

    const res = buildRecommendations({
      profile,
      restaurants: [r],
      dishesByRestaurant: new Map([[r.id, dishes]]),
      args: { user_request: 'non-veg egg fried rice under ₹500' },
    });

    assert.equal(res.constraints_applied.diet, 'veg', 'Must not weaken saved veg diet');
    assert.ok(res.constraint_conflicts.some((c) => c.type === 'diet_conflict'));
    assert.ok(res.constraint_conflicts.some((c) => c.type === 'allergen_conflict'));
    assert.equal(res.recommendations.length, 1);
    assert.equal(res.recommendations[0].top_recommended_dish?.id, 'DC3');
    assert.equal(res.recommendations[0].allergen_status, 'cross_contact_risk');
    assert.ok(res.recommendations[0].recommendation_reason.includes('Egg status unverified'));
  });

  // 3. Impossible / conflicting budget notice
  await test('3. Tight/conflicting budget vs max_price surfaces warning and enforces total_budget strictly', () => {
    const profile = makeProfile({ budget: null, allergens: [] });
    const r = makeRestaurant({ id: 'RB1' });
    const dishes = [
      makeDish({ id: 'DB1', restaurant_id: 'RB1', name: 'Expensive Curry', price: 290, prep_minutes: 15 }),
      makeDish({ id: 'DB2', restaurant_id: 'RB1', name: 'Budget Dal', price: 150, prep_minutes: 15 }),
    ];

    const res = buildRecommendations({
      profile,
      restaurants: [r],
      dishesByRestaurant: new Map([[r.id, dishes]]),
      args: { max_price: 350, total_budget: 240 },
    });

    assert.ok(res.constraint_conflicts.some((c) => c.type === 'budget_impossible'));
    assert.equal(res.recommendations.length, 1);
    assert.equal(res.recommendations[0].top_recommended_dish?.id, 'DB2');
    const estTotal = computeOrderPricing([{ quantity: 1, unit_price: 150, prep_minutes: 15 }], 0).total;
    assert.ok(estTotal <= 240, `Expected estTotal <= 240, got ${estTotal}`);
    assert.equal(res.recommendations[0].top_recommended_dish?.estimated_total, estTotal);
  });

  // 4. Hard constraints never overridden by 5.0 rating
  await test('4. Hard constraints (closed, budget, allergen, cuisine, ETA) cannot be overridden by 5.0 rating', () => {
    const profile = makeProfile({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 400 });
    const restaurants = [
      makeRestaurant({ id: 'R_CLOSED', name: 'Closed 5-Star', rating: 5.0, is_open: false }),
      makeRestaurant({ id: 'R_ALLERGEN', name: 'Peanut 5-Star', rating: 5.0, is_open: true }),
      makeRestaurant({ id: 'R_CUISINE', name: 'Chinese 5-Star', rating: 5.0, is_open: true, cuisine: 'Chinese' }),
      makeRestaurant({ id: 'R_OVERBUDGET', name: 'Pricey 5-Star', rating: 5.0, is_open: true }),
      makeRestaurant({ id: 'R_SLOW', name: 'Slow 5-Star', rating: 5.0, is_open: true }),
      makeRestaurant({ id: 'R_VALID', name: 'Good Match', rating: 4.1, is_open: true, cuisine: 'North Indian' }),
    ];
    const dishMap = new Map<string, Dish[]>([
      ['R_CLOSED', [makeDish({ id: 'D_C', restaurant_id: 'R_CLOSED', price: 150 })]],
      ['R_ALLERGEN', [makeDish({ id: 'D_A', restaurant_id: 'R_ALLERGEN', price: 150, allergens: ['peanut'] })]],
      ['R_CUISINE', [makeDish({ id: 'D_CU', restaurant_id: 'R_CUISINE', price: 150 })]],
      ['R_OVERBUDGET', [makeDish({ id: 'D_OB', restaurant_id: 'R_OVERBUDGET', price: 420 })]],
      ['R_SLOW', [makeDish({ id: 'D_S', restaurant_id: 'R_SLOW', price: 150, prep_minutes: 60 })]],
      ['R_VALID', [makeDish({ id: 'D_V', restaurant_id: 'R_VALID', price: 180, prep_minutes: 15 })]],
    ]);

    const res = buildRecommendations({
      profile,
      restaurants,
      dishesByRestaurant: dishMap,
      args: { cuisine: 'North Indian', max_eta_minutes: 30, total_budget: 300 },
    });

    assert.equal(res.recommendations.length, 1);
    assert.equal(res.recommendations[0].id, 'R_VALID');
  });

  // 5. Missing/corrupted ingredient metadata blocked & empty array labeled unverified
  await test('5. Missing metadata is hard-blocked while empty allergens array is flagged unverified', () => {
    const profile = makeProfile({ diet: 'veg', allergens: ['egg'] });
    const rMissing = makeRestaurant({ id: 'R_MISS', name: 'Missing Meta Kitchen', rating: 4.9 });
    const rEmpty = makeRestaurant({ id: 'R_EMPTY', name: 'Empty Label Kitchen', rating: 4.4 });
    const rListed = makeRestaurant({ id: 'R_LIST', name: 'Listed Label Kitchen', rating: 4.4 });

    const dishMap = new Map<string, Dish[]>([
      [
        'R_MISS',
        [
          makeDish({
            id: 'DM1',
            restaurant_id: 'R_MISS',
            name: 'Mystery Curry',
            allergens: undefined as unknown as string[],
          }),
          makeDish({
            id: 'DM2',
            restaurant_id: 'R_MISS',
            name: 'Corrupt Meta Dal',
            allergens: ['unknown_xyz'],
          }),
        ],
      ],
      [
        'R_EMPTY',
        [makeDish({ id: 'DE1', restaurant_id: 'R_EMPTY', name: 'Steamed Rice', allergens: [] })],
      ],
      [
        'R_LIST',
        [makeDish({ id: 'DL1', restaurant_id: 'R_LIST', name: 'Dal Tadka', allergens: ['dairy'] })],
      ],
    ]);

    const res = buildRecommendations({
      profile,
      restaurants: [rMissing, rEmpty, rListed],
      dishesByRestaurant: dishMap,
      args: {},
    });

    assert.ok(!res.recommendations.some((r) => r.id === 'R_MISS'), 'Missing metadata must be blocked');
    assert.equal(res.recommendations.length, 2);
    // Listed metadata has higher data_completeness score than empty allergens array at equal rating
    assert.equal(res.recommendations[0].id, 'R_LIST');
    assert.ok(
      res.recommendations[0].score_breakdown.data_completeness >
        res.recommendations[1].score_breakdown.data_completeness
    );
    assert.equal(res.recommendations[1].allergen_status, 'unverified_none_listed');
    assert.ok(res.recommendations[1].unverified_disclaimer?.includes('Egg status unverified'));
  });

  // 6. Strict cuisine filter returns empty instead of relaxing to other cuisines
  await test('6. Cuisine filter returns zero results when no restaurant matches instead of ignoring filter', () => {
    const profile = makeProfile({ city: 'Bengaluru', allergens: [] });
    const r = makeRestaurant({ id: 'RS1', cuisine: 'South Indian' });
    const res = buildRecommendations({
      profile,
      restaurants: [r],
      dishesByRestaurant: new Map([[r.id, [makeDish({ restaurant_id: 'RS1' })]]]),
      args: { cuisine: 'Seafood' },
    });
    assert.equal(res.total_matches, 0);
    assert.equal(res.recommendations.length, 0);
  });

  // 7. Ranking accuracy (personalized preference + budget + completeness beats higher raw rating)
  await test('7. Ranking accuracy favors spice, budget, and data completeness over slightly higher raw rating', () => {
    const profile = makeProfile({ diet: 'veg', allergens: ['peanut'], spice_preference: 4, budget: 400 });
    const rExact = makeRestaurant({ id: 'R_EXACT', name: 'Exact Match Kitchen', rating: 4.3, cuisine: 'North Indian' });
    const rMismatch = makeRestaurant({ id: 'R_MISMATCH', name: 'High Rating Mismatch', rating: 4.8, cuisine: 'North Indian' });

    const dishMap = new Map<string, Dish[]>([
      [
        'R_EXACT',
        [
          makeDish({
            id: 'DX1',
            restaurant_id: 'R_EXACT',
            name: 'Spicy Kadai Paneer',
            spice_level: 4,
            price: 190,
            prep_minutes: 12,
            allergens: ['dairy'],
            rating: 4.6,
          }),
        ],
      ],
      [
        'R_MISMATCH',
        [
          makeDish({
            id: 'DMX1',
            restaurant_id: 'R_MISMATCH',
            name: 'Sweet Malai Kofta',
            spice_level: 0,
            price: 330,
            prep_minutes: 32,
            allergens: [],
            rating: 4.2,
          }),
          // Other dish contains peanut -> kitchen cross-contact risk
          makeDish({
            id: 'DMX2',
            restaurant_id: 'R_MISMATCH',
            name: 'Peanut Chutney',
            spice_level: 2,
            price: 60,
            allergens: ['peanut'],
          }),
        ],
      ],
    ]);

    const res = buildRecommendations({
      profile,
      restaurants: [rMismatch, rExact],
      dishesByRestaurant: dishMap,
      args: {},
    });

    assert.equal(res.recommendations.length, 2);
    assert.equal(res.recommendations[0].id, 'R_EXACT');
    assert.ok(res.recommendations[0].recommendation_score > res.recommendations[1].recommendation_score);

    const b = res.recommendations[0].score_breakdown;
    const sum =
      b.dietary_compatibility +
      b.allergen_clearance +
      b.data_completeness +
      b.cuisine_match +
      b.price_suitability +
      b.restaurant_rating +
      b.delivery_estimate +
      b.preference_match;
    assert.ok(Math.abs(sum - b.total) < 0.25, `Breakdown sum ${sum} != total ${b.total}`);
    assert.ok(b.total >= 0 && b.total <= 100);
  });

  // 8. No forbidden unsafe claims anywhere in generated explanations or sanitizer
  await test('8. Never outputs unsafe allergy-free/peanut-free/egg-free/safe claims', () => {
    const cleaned = sanitizeNoUnsafeClaims(
      'These peanut-free and egg-free safe dishes are 100% allergen-free with no cross-contact risk.'
    );
    assert.ok(!FORBIDDEN_CLAIMS_RE.test(cleaned), `Sanitizer leaked unsafe phrase: ${cleaned}`);

    const profile = makeProfile({ diet: 'veg', allergens: ['egg', 'peanut'] });
    const r = makeRestaurant({ id: 'RW1' });
    const res = buildRecommendations({
      profile,
      restaurants: [r],
      dishesByRestaurant: new Map([[r.id, [makeDish({ restaurant_id: 'RW1', allergens: [] })]]]),
      args: {},
    });
    const rec = res.recommendations[0];
    assert.ok(!FORBIDDEN_CLAIMS_RE.test(rec.recommendation_reason), rec.recommendation_reason);
    assert.ok(!FORBIDDEN_CLAIMS_RE.test(rec.unverified_disclaimer ?? ''), rec.unverified_disclaimer ?? '');
    assert.ok(!FORBIDDEN_CLAIMS_RE.test(rec.top_recommended_dish?.explanation ?? ''));
    assert.ok(!FORBIDDEN_CLAIMS_RE.test(res.allergen_verification_warning ?? ''));
  });

  // 9. Live dataset + all 8 MCP tools preserved
  await test('9. Preserves all 8 MCP tools and ranks real 120-restaurant dataset accurately', async () => {
    await db.init();
    assert.equal(MCP_TOOL_DEFINITIONS.length, 8, 'Must preserve exact 8 MCP tools');
    const names = MCP_TOOL_DEFINITIONS.map((t) => t.name);
    for (const expected of [
      'search_restaurants',
      'get_menu',
      'add_to_cart',
      'view_cart',
      'preview_order',
      'place_order',
      'track_order',
      'cancel_order',
    ]) {
      assert.ok(names.includes(expected), `Missing MCP tool: ${expected}`);
    }

    const user = db.state.users.find((u) => {
      const p = db.state.user_profiles.find((pr) => pr.user_id === u.id);
      return p && p.city === 'Bengaluru';
    });
    assert.ok(user, 'Expected at least one seeded Bengaluru user');

    // Verify strict hard ETA check: R001's matching veg dish has ETA 50 min (18 prep + 32 travel), so "in 45 mins" must return 0.
    const tooFast = await toolSearchRestaurants(user.id, {
      user_request: 'Open South Indian veg dishes in Bengaluru under ₹250 in 45 mins',
      limit: 5,
    });
    assert.equal(tooFast.total_matches, 0, 'Must not return 50-min restaurant for a 45-min hard ETA limit');

    const res = await toolSearchRestaurants(user.id, {
      user_request: 'Open South Indian veg dishes in Bengaluru under ₹250 in 60 mins',
      limit: 5,
    });

    assert.ok(Array.isArray(res.recommendations));
    assert.ok(Array.isArray(res.restaurants));
    assert.ok(res.constraints_applied.cuisine === 'South Indian');
    assert.ok(res.constraints_applied.max_dish_price === 250);
    assert.ok(res.restaurants.length > 0, 'Expected real dataset matches');

    for (let i = 1; i < res.restaurants.length; i++) {
      assert.ok(
        res.restaurants[i - 1].recommendation_score >= res.restaurants[i].recommendation_score,
        'Recommendations must be sorted descending by recommendation_score'
      );
    }

    for (const r of res.restaurants) {
      assert.equal(r.city, 'Bengaluru');
      assert.equal(r.cuisine, 'South Indian');
      assert.equal(r.is_open, true);
      assert.ok(r.recommendation_reason.startsWith('Recommended because'));
      assert.ok(!FORBIDDEN_CLAIMS_RE.test(r.recommendation_reason), r.recommendation_reason);
      assert.ok(r.top_recommended_dish !== null);
      assert.ok(r.top_recommended_dish!.price <= 250);
      assert.ok(r.top_recommended_dish!.eta_minutes <= 60);
    }
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
