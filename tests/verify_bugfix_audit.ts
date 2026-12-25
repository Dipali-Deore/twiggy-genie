import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { synchronizeCardsWithReply } from '../server/agent.ts';
import { getAdminAnalytics } from '../server/analytics.ts';
import { db } from '../server/db.ts';
import { evaluateDishAllergenSafety } from '../server/guardrails.ts';
import {
  UNTRACKED_ALLERGEN_MESSAGE,
  buildRecommendations,
  dedupeIdenticalDishes,
  parseRecommendationConstraints,
} from '../server/recommendations.ts';
import type { ChatRestaurantCard, Dish, Restaurant, UserProfile } from '../server/types.ts';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    user_id: 'BUGFIX-USER',
    diet: 'veg',
    allergens: [],
    city: 'Bengaluru',
    default_address: 'Indiranagar, Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
    budget: 350,
    spice_preference: 2,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeRestaurant(overrides: Partial<Restaurant> = {}): Restaurant {
  return {
    id: 'R901',
    name: 'Udupi Spice Corner',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    description: 'Fresh south indian kitchen.',
    lat: 12.9716,
    lng: 77.5946,
    rating: 4.5,
    open_hours: '08:00-23:00',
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
    id: 'D9001',
    restaurant_id: 'R901',
    name: 'Rava Upma',
    veg_type: 'veg',
    jain_friendly: true,
    spice_level: 2,
    allergens: ['gluten'],
    price: 160,
    prep_minutes: 15,
    rating: 4.3,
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

  console.log('\n=== Twiggy Genie Bugfix Audit Regression Tests ===\n');

  await test('1. Card/reply sync pins exact dish ID cited by Genie reply instead of stale search dish', () => {
    const cards: ChatRestaurantCard[] = [
      {
        id: 'R902',
        name: 'Other Kitchen',
        city: 'Bengaluru',
        cuisine: 'North Indian',
        rating: 4.2,
        price_band: 2,
        min_dish_price: 180,
        max_dish_price: 260,
        min_eta_minutes: 25,
        avg_eta_minutes: 30,
        is_open: true,
        open_hours: '09:00-23:00',
        top_recommended_dish: {
          id: 'D8001',
          name: 'Dal Fry',
          price: 180,
          estimated_total: 228,
          spice_level: 2,
          veg_type: 'veg',
          eta_minutes: 25,
          allergens: ['dairy'],
          allergen_status: 'unverified_none_listed',
          explanation: 'Default recommendation.',
        },
      },
      {
        id: 'R901',
        name: 'Udupi Spice Corner',
        city: 'Bengaluru',
        cuisine: 'South Indian',
        rating: 4.6,
        price_band: 2,
        min_dish_price: 160,
        max_dish_price: 240,
        min_eta_minutes: 22,
        avg_eta_minutes: 28,
        is_open: true,
        open_hours: '08:00-23:00',
        top_recommended_dish: {
          id: 'D9001',
          name: 'Rava Upma',
          price: 160,
          estimated_total: 207,
          spice_level: 2,
          veg_type: 'veg',
          eta_minutes: 22,
          allergens: ['gluten'],
          allergen_status: 'unverified_none_listed',
          explanation: 'Search top pick.',
        },
      },
    ];

    const observed = new Map([
      [
        'R901',
        [
          {
            id: 'D9001',
            restaurant_id: 'R901',
            name: 'Rava Upma',
            price: 160,
            eta_minutes: 22,
            spice_level: 2,
            veg_type: 'veg' as const,
            allergens: ['gluten'],
            allergen_status: 'unverified_none_listed' as const,
          },
          {
            id: 'D9009',
            restaurant_id: 'R901',
            name: 'Mysore Masala Dosa (Special)',
            price: 210,
            eta_minutes: 24,
            spice_level: 3,
            veg_type: 'veg' as const,
            allergens: ['dairy'],
            allergen_status: 'unverified_none_listed' as const,
          },
        ],
      ],
    ]);

    const reply =
      'I recommend **Mysore Masala Dosa (Special)** (#D9009) from **Udupi Spice Corner** for ₹210 (24 min).';
    const synced = synchronizeCardsWithReply(cards, observed, reply);
    assert.equal(synced[0].id, 'R901', 'Cited restaurant should be ordered first');
    assert.equal(synced[0].top_recommended_dish?.id, 'D9009', 'Card must pin exact cited dish ID');
    assert.equal(
      synced[0].top_recommended_dish?.name,
      'Mysore Masala Dosa (Special)',
      'Card must display exact cited dish name'
    );
    assert.deepEqual(synced[0].top_recommended_dish?.allergens, ['dairy']);
  });

  await test('2. Explicit query budget "under ₹300" overrides saved profile budget ₹350', () => {
    const profile = makeProfile({ budget: 350 });
    const parsed = parseRecommendationConstraints(profile, {
      user_request: 'vegetarian South Indian food under ₹300',
    });
    assert.equal(parsed.total_budget, 300);
    assert.equal(parsed.max_dish_price, 300);
    assert.equal(parsed.total_budget_source, 'request');
    assert.equal(parsed.budget_scope, 'both');
  });

  await test('3. Exact include_allergens search returns vegetarian dishes containing peanut (and rejects non-peanut)', () => {
    const profile = makeProfile({ diet: 'veg', allergens: [], budget: 600 });
    const rest = makeRestaurant({ id: 'RP01', name: 'Peanut Chaat House' });
    const dishes = [
      makeDish({ id: 'DP01', restaurant_id: 'RP01', name: 'Peanut Masala', allergens: ['peanut', 'soy'], price: 180 }),
      makeDish({ id: 'DP02', restaurant_id: 'RP01', name: 'Plain Idli', allergens: [], price: 120 }),
      makeDish({ id: 'DP03', restaurant_id: 'RP01', name: 'Chicken Peanut Fry', veg_type: 'nonveg', allergens: ['peanut'], price: 240 }),
    ];

    const res = buildRecommendations({
      profile,
      restaurants: [rest],
      dishesByRestaurant: new Map([[rest.id, dishes]]),
      args: { user_request: 'vegetarian dishes containing peanut' },
    });

    assert.deepEqual(res.constraints_applied.include_allergens, ['peanut']);
    assert.equal(res.recommendations.length, 1);
    assert.equal(res.recommendations[0].top_recommended_dish?.id, 'DP01');
    assert.deepEqual(res.recommendations[0].top_recommended_dish?.allergens, ['peanut', 'soy']);
  });

  await test('4. Saved peanut exclusion still blocks peanut when query asks for dishes containing peanut', () => {
    const profile = makeProfile({ diet: 'veg', allergens: ['peanut'], budget: 600 });
    const rest = makeRestaurant({ id: 'RP02', name: 'Peanut Chaat House' });
    const dishes = [
      makeDish({ id: 'DP11', restaurant_id: 'RP02', name: 'Peanut Masala', allergens: ['peanut'], price: 180 }),
    ];
    const res = buildRecommendations({
      profile,
      restaurants: [rest],
      dishesByRestaurant: new Map([[rest.id, dishes]]),
      args: { user_request: 'vegetarian dishes containing peanut' },
    });
    assert.equal(res.total_matches, 0);
    assert.ok(res.constraint_conflicts.some((c) => c.type === 'allergen_conflict' && c.severity === 'blocking'));
  });

  await test('5. Untracked Sesame allergen returns exact required message and blocks unverified claims', () => {
    const expected =
      'Allergen information for this ingredient is not currently tracked in our verified dataset. Please confirm directly with the restaurant.';
    assert.equal(UNTRACKED_ALLERGEN_MESSAGE, expected);

    const safety = evaluateDishAllergenSafety(makeDish(), ['sesame']);
    assert.equal(safety.status, 'unknown_untracked');
    assert.ok(safety.note?.includes(expected), `Expected exact message in note, got: ${safety.note}`);

    const res = buildRecommendations({
      profile: makeProfile({ allergens: [] }),
      restaurants: [makeRestaurant()],
      dishesByRestaurant: new Map([['R901', [makeDish()]]]),
      args: { user_request: 'vegetarian dishes containing sesame' },
    });
    assert.equal(res.total_matches, 0);
    assert.ok(res.allergen_verification_warning?.includes(expected));
  });

  await test('6. Duplicate dish deduplication collapses identical rows while preserving distinct variants', () => {
    const dishes = [
      makeDish({ id: 'D0001', name: 'Rasmalai', price: 180, spice_level: 0, allergens: ['dairy', 'tree_nut'], rating: 4.2 }),
      makeDish({ id: 'D0002', name: 'Rasmalai', price: 180, spice_level: 0, allergens: ['tree_nut', 'dairy'], rating: 4.5 }),
      makeDish({ id: 'D0003', name: 'Rasmalai (Large)', price: 260, spice_level: 0, allergens: ['dairy', 'tree_nut'], rating: 4.4 }),
      makeDish({ id: 'D0004', name: 'Rasmalai', price: 220, spice_level: 0, allergens: ['dairy', 'tree_nut'], rating: 4.1 }),
    ];
    const { unique, hiddenDuplicates } = dedupeIdenticalDishes(dishes);
    assert.equal(hiddenDuplicates, 1, 'Should collapse exactly one identical duplicate');
    assert.equal(unique.length, 3, 'Should keep higher-rated Rasmalai, (Large) variant, and distinct ₹220 row');
    assert.ok(unique.some((d) => d.id === 'D0002'), 'Should keep higher-rated duplicate D0002');
    assert.ok(unique.some((d) => d.id === 'D0003'), 'Should preserve (Large) variant');
    assert.ok(unique.some((d) => d.id === 'D0004'), 'Should preserve different-price entry');
  });

  await test('7. Official dataset ratings stay strictly within [1.0, 5.0]', () => {
    const rests = JSON.parse(
      fs.readFileSync(path.resolve('public/assets/aistudio/restaurants_4b5456c2.json'), 'utf8')
    ) as Array<{ id: string; rating: number }>;
    const dishes = JSON.parse(
      fs.readFileSync(path.resolve('public/assets/aistudio/dishes_c83e1dea.json'), 'utf8')
    ) as Array<{ id: string; rating: number }>;
    assert.ok(rests.length >= 100);
    assert.ok(dishes.length >= 1000);
    for (const r of rests) {
      assert.ok(r.rating >= 1 && r.rating <= 5, `Restaurant ${r.id} rating out of bounds: ${r.rating}`);
    }
    for (const d of dishes) {
      assert.ok(d.rating >= 1 && d.rating <= 5, `Dish ${d.id} rating out of bounds: ${d.rating}`);
    }
  });

  await test('8. Analytics excludeEvalUsers filter accurately separates customer vs EVAL-* orders', async () => {
    await db.init();
    const prevOrders = [...db.state.orders];
    const ts = new Date().toISOString();
    try {
      db.state.orders = [
        {
          id: 'ORD-CUST-1',
          user_id: 'USR-REAL-1',
          restaurant_id: 'R001',
          restaurant_name: 'Real Kitchen',
          confirmation_id: 'CONF-1',
          status: 'DELIVERED',
          delivery_address: 'Addr',
          delivery_lat: 12.97,
          delivery_lng: 77.59,
          subtotal: 200,
          delivery_fee: 30,
          packaging_fee: 10,
          taxes: 10,
          total: 250,
          distance_km: 2,
          prep_minutes: 15,
          travel_minutes: 10,
          eta_minutes: 25,
          high_value_confirmed: false,
          budget_confirmed: false,
          notes: '',
          timeline: [{ status: 'PLACED', timestamp: ts, note: '' }],
          cancelled_reason: null,
          created_at: ts,
          updated_at: ts,
        },
        {
          id: 'ORD-EVAL-1',
          user_id: 'EVAL-TEST-99',
          restaurant_id: 'R001',
          restaurant_name: 'Real Kitchen',
          confirmation_id: 'CONF-2',
          status: 'CANCELLED',
          delivery_address: 'Addr',
          delivery_lat: 12.97,
          delivery_lng: 77.59,
          subtotal: 150,
          delivery_fee: 30,
          packaging_fee: 10,
          taxes: 8,
          total: 198,
          distance_km: 2,
          prep_minutes: 15,
          travel_minutes: 10,
          eta_minutes: 25,
          high_value_confirmed: false,
          budget_confirmed: false,
          notes: '',
          timeline: [{ status: 'CANCELLED', timestamp: ts, note: '' }],
          cancelled_reason: 'Eval test',
          created_at: ts,
          updated_at: ts,
        },
      ];
      // Temporarily verify local-store branch if running without Postgres env
      if (!db.isUsingPostgres()) {
        const allReport = await getAdminAnalytics(null, { excludeEvalUsers: false });
        assert.equal(allReport.summary.total_orders, 2);
        assert.equal(allReport.summary.cancelled_orders, 1);
        assert.equal(allReport.eval_orders_count, 1);

        const custReport = await getAdminAnalytics(null, { excludeEvalUsers: true });
        assert.equal(custReport.summary.total_orders, 1);
        assert.equal(custReport.summary.cancelled_orders, 0);
        assert.equal(custReport.eval_orders_count, 1);
      } else {
        const custReport = await getAdminAnalytics(null, { excludeEvalUsers: true });
        assert.equal(custReport.exclude_eval_users, true);
        assert.ok(typeof custReport.eval_orders_count === 'number');
      }
    } finally {
      db.state.orders = prevOrders;
    }
  });

  await test('9. Static UI verification: tagline, rating x.x/5, no /100 concatenation, Bag width, simulator pacing', () => {
    const landing = fs.readFileSync(path.resolve('src/views/LandingView.tsx'), 'utf8');
    assert.ok(
      landing.includes('Your cravings, your preferences, your perfect meal — powered by AI.'),
      'Missing new homepage tagline'
    );
    assert.ok(
      !landing.includes('Dinner ordered in plain language, verified before you pay.'),
      'Old homepage tagline should be replaced'
    );

    const cards = fs.readFileSync(path.resolve('src/components/ChatRestaurantCards.tsx'), 'utf8');
    assert.ok(cards.includes('{r.rating.toFixed(1)}/5'), 'ChatRestaurantCards must display rating/5');
    assert.ok(!cards.includes('/100'), 'ChatRestaurantCards must not render /100 next to ratings');
    assert.ok(cards.includes('Match {Math.round(r.recommendation_score)}%'));
    assert.ok(cards.includes('Show fewer (top {INITIAL_VISIBLE})'));

    const discover = fs.readFileSync(path.resolve('src/views/DiscoverView.tsx'), 'utf8');
    assert.ok(!discover.includes('/100 match'), 'DiscoverView must use Match X% instead of /100 match');
    assert.ok(discover.includes('{r.rating.toFixed(1)}/5'));
    assert.ok(discover.includes('{rec.rating.toFixed(1)}/5'));

    const cartDrawer = fs.readFileSync(path.resolve('src/components/CartDrawer.tsx'), 'utf8');
    assert.ok(cartDrawer.includes('sm:max-w-lg'), 'CartDrawer should be widened on sm+ screens');

    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.ok(serverSrc.includes('PLACED: 120'), 'Simulator must keep newly placed orders in PLACED for at least 120s');
  });

  console.log(`\nBugfix Audit Results: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
