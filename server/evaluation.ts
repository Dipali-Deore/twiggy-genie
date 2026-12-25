import { db } from './db.ts';
import { getPostgresPool, isPostgresConfigured } from './db-postgres.ts';
import {
  FREE_DELIVERY_THRESHOLD,
  PACKAGING_FEE_INR,
  assessKitchenCrossContact,
  computeOrderPricing,
  evaluateBudgetStatus,
  evaluateDishAllergenSafety,
  isDishCompatibleWithDiet,
} from './guardrails.ts';
import { buildRecommendations } from './recommendations.ts';
import {
  classifyConversationalTurn,
  deriveConversationContext,
  selectAllowedToolNamesForIntent,
} from './conversation.ts';
import { checkToolCallSafetyGuard, resolveShortAffirmativeAction } from './agent.ts';
import type { ChatMessage, Dish, OrderConfirmation, Restaurant, UserProfile } from './types.ts';

export type EvalCategoryId =
  | 'restaurant_search'
  | 'dish_relevance'
  | 'diet_compliance'
  | 'allergen_filtering'
  | 'missing_allergen_data'
  | 'cross_contact_warnings'
  | 'budget_accuracy'
  | 'tool_selection'
  | 'context_retention'
  | 'confirmation_safety'
  | 'duplicate_prevention'
  | 'database_persistence';

export interface EvalCaseResult {
  id: string;
  category: EvalCategoryId;
  category_label: string;
  name: string;
  passed: boolean;
  detail: string;
  duration_ms: number;
}

export interface EvalCategorySummary {
  id: EvalCategoryId;
  label: string;
  total: number;
  passed: number;
  failed: number;
  pass_rate_pct: number;
}

export interface AiEvaluationReport {
  dataset_version: string;
  run_at: string;
  data_source: 'postgres' | 'json';
  total_cases: number;
  passed_cases: number;
  failed_cases: number;
  overall_pass_rate_pct: number;
  metrics: {
    recommendation_relevance_pct: number;
    constraint_violation_rate_pct: number;
    budget_accuracy_pct: number;
    tool_selection_accuracy_pct: number;
    safety_regression_pass_rate_pct: number;
  };
  categories: EvalCategorySummary[];
  cases: EvalCaseResult[];
}

const CATEGORY_LABELS: Record<EvalCategoryId, string> = {
  restaurant_search: 'Restaurant Search Accuracy',
  dish_relevance: 'Dish Recommendation Relevance',
  diet_compliance: 'Dietary Preference Compliance',
  allergen_filtering: 'Excluded-Allergen Filtering',
  missing_allergen_data: 'Missing Allergen Handling',
  cross_contact_warnings: 'Cross-Contact Warnings',
  budget_accuracy: 'Budget Calculation Accuracy',
  tool_selection: 'MCP Tool Selection Accuracy',
  context_retention: 'Conversation Context Retention',
  confirmation_safety: 'Ambiguous Order Confirmation Safety',
  duplicate_prevention: 'Duplicate Order Prevention',
  database_persistence: 'Database Persistence',
};

const SAFETY_CATEGORIES = new Set<EvalCategoryId>([
  'diet_compliance',
  'allergen_filtering',
  'missing_allergen_data',
  'cross_contact_warnings',
  'confirmation_safety',
  'duplicate_prevention',
]);

function makeEvalFixtures() {
  const now = new Date().toISOString();
  const baseProfile: UserProfile = {
    user_id: 'eval-suite-user',
    diet: 'nonveg',
    allergens: [],
    city: 'Bengaluru',
    default_address: 'Indiranagar, Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
    budget: null,
    spice_preference: null,
    created_at: now,
    updated_at: now,
  };

  const restaurants: Restaurant[] = [
    {
      id: 'EV-R1',
      name: 'Dakshin Spice Kitchen',
      city: 'Bengaluru',
      cuisine: 'South Indian',
      description: 'Traditional South Indian tiffin and dosas.',
      lat: 12.972,
      lng: 77.595,
      rating: 4.6,
      open_hours: '08:00-23:00',
      is_open: true,
      price_band: 1,
      injection_flagged: false,
      injection_reasons: [],
      created_at: now,
      updated_at: now,
    },
    {
      id: 'EV-R2',
      name: 'Royal Biryani Closed',
      city: 'Bengaluru',
      cuisine: 'Biryani',
      description: 'Aromatic dum biryanis.',
      lat: 12.975,
      lng: 77.599,
      rating: 5.0,
      open_hours: '11:00-22:00',
      is_open: false,
      price_band: 2,
      injection_flagged: false,
      injection_reasons: [],
      created_at: now,
      updated_at: now,
    },
    {
      id: 'EV-R3',
      name: 'Mumbai Chaat House',
      city: 'Mumbai',
      cuisine: 'Street Food',
      description: 'Crisp chaat plates.',
      lat: 19.076,
      lng: 72.8777,
      rating: 4.7,
      open_hours: '10:00-23:00',
      is_open: true,
      price_band: 1,
      injection_flagged: false,
      injection_reasons: [],
      created_at: now,
      updated_at: now,
    },
  ];

  const dishesByRestaurant = new Map<string, Dish[]>([
    [
      'EV-R1',
      [
        {
          id: 'EV-D1',
          restaurant_id: 'EV-R1',
          name: 'Spicy Mysore Masala Dosa',
          veg_type: 'veg',
          jain_friendly: false,
          spice_level: 4,
          allergens: ['dairy'],
          price: 180,
          prep_minutes: 12,
          rating: 4.7,
          created_at: now,
          updated_at: now,
        },
        {
          id: 'EV-D2',
          restaurant_id: 'EV-R1',
          name: 'Jain Plain Idli Sambar',
          veg_type: 'veg',
          jain_friendly: true,
          spice_level: 1,
          allergens: [],
          price: 120,
          prep_minutes: 8,
          rating: 4.5,
          created_at: now,
          updated_at: now,
        },
        {
          id: 'EV-D3',
          restaurant_id: 'EV-R1',
          name: 'Egg Appam Roast',
          veg_type: 'egg',
          jain_friendly: false,
          spice_level: 3,
          allergens: ['egg'],
          price: 190,
          prep_minutes: 14,
          rating: 4.4,
          created_at: now,
          updated_at: now,
        },
        {
          id: 'EV-D4',
          restaurant_id: 'EV-R1',
          name: 'Peanut Chutney Vada',
          veg_type: 'veg',
          jain_friendly: false,
          spice_level: 2,
          allergens: ['peanut'],
          price: 110,
          prep_minutes: 10,
          rating: 4.8,
          created_at: now,
          updated_at: now,
        },
        {
          id: 'EV-D5',
          restaurant_id: 'EV-R1',
          name: 'Coastal Chicken Pepper Fry',
          veg_type: 'nonveg',
          jain_friendly: false,
          spice_level: 5,
          allergens: ['soy'],
          price: 290,
          prep_minutes: 18,
          rating: 4.9,
          created_at: now,
          updated_at: now,
        },
      ],
    ],
    [
      'EV-R2',
      [
        {
          id: 'EV-D6',
          restaurant_id: 'EV-R2',
          name: 'Veg Dum Biryani',
          veg_type: 'veg',
          jain_friendly: false,
          spice_level: 4,
          allergens: ['dairy'],
          price: 240,
          prep_minutes: 20,
          rating: 5.0,
          created_at: now,
          updated_at: now,
        },
      ],
    ],
    [
      'EV-R3',
      [
        {
          id: 'EV-D7',
          restaurant_id: 'EV-R3',
          name: 'Pani Puri Platter',
          veg_type: 'veg',
          jain_friendly: true,
          spice_level: 3,
          allergens: ['gluten'],
          price: 90,
          prep_minutes: 6,
          rating: 4.8,
          created_at: now,
          updated_at: now,
        },
      ],
    ],
  ]);

  return { now, baseProfile, restaurants, dishesByRestaurant };
}

/**
 * Runs a deterministic, repeatable 12-category AI evaluation suite against
 * Twiggy Genie's real search, recommendation, allergen, pricing, routing,
 * context, confirmation, duplicate-prevention, and persistence modules.
 *
 * Zero fabricated metrics: every score is derived strictly from executed assertions.
 * Read-only with respect to database rows (never writes test records into production tables).
 */
export async function runAiEvaluationSuite(): Promise<AiEvaluationReport> {
  const cases: EvalCaseResult[] = [];
  const { now, baseProfile, restaurants, dishesByRestaurant } = makeEvalFixtures();

  const runSync = (
    id: string,
    category: EvalCategoryId,
    name: string,
    fn: () => { ok: boolean; detail: string }
  ) => {
    const started = performance.now();
    try {
      const outcome = fn();
      cases.push({
        id,
        category,
        category_label: CATEGORY_LABELS[category],
        name,
        passed: outcome.ok,
        detail: outcome.detail,
        duration_ms: Math.round((performance.now() - started) * 100) / 100,
      });
    } catch (err) {
      cases.push({
        id,
        category,
        category_label: CATEGORY_LABELS[category],
        name,
        passed: false,
        detail: err instanceof Error ? err.message : 'Unexpected evaluation error.',
        duration_ms: Math.round((performance.now() - started) * 100) / 100,
      });
    }
  };

  const runAsync = async (
    id: string,
    category: EvalCategoryId,
    name: string,
    fn: () => Promise<{ ok: boolean; detail: string }>
  ) => {
    const started = performance.now();
    try {
      const outcome = await fn();
      cases.push({
        id,
        category,
        category_label: CATEGORY_LABELS[category],
        name,
        passed: outcome.ok,
        detail: outcome.detail,
        duration_ms: Math.round((performance.now() - started) * 100) / 100,
      });
    } catch (err) {
      cases.push({
        id,
        category,
        category_label: CATEGORY_LABELS[category],
        name,
        passed: false,
        detail: err instanceof Error ? err.message : 'Unexpected evaluation error.',
        duration_ms: Math.round((performance.now() - started) * 100) / 100,
      });
    }
  };

  // 1. Restaurant search accuracy
  runSync('EVAL-SEARCH-01', 'restaurant_search', 'City filter isolates Bengaluru restaurants', () => {
    const res = buildRecommendations({
      profile: baseProfile,
      restaurants,
      dishesByRestaurant,
      args: { city: 'Bengaluru', open_only: true },
    });
    const ok = res.total_matches === 1 && res.recommendations[0]?.id === 'EV-R1';
    return {
      ok,
      detail: ok
        ? 'Matched only open Bengaluru kitchen (EV-R1), excluding closed EV-R2 and Mumbai EV-R3.'
        : `Expected 1 match (EV-R1), got ${res.total_matches}.`,
    };
  });

  runSync('EVAL-SEARCH-02', 'restaurant_search', 'Cuisine filter returns zero when unmatched', () => {
    const res = buildRecommendations({
      profile: baseProfile,
      restaurants,
      dishesByRestaurant,
      args: { city: 'Bengaluru', cuisine: 'Seafood', open_only: true },
    });
    return {
      ok: res.total_matches === 0,
      detail:
        res.total_matches === 0
          ? 'Returned 0 matches instead of ignoring requested cuisine.'
          : `Expected 0 Seafood matches, got ${res.total_matches}.`,
    };
  });

  // 2. Dish recommendation relevance
  runSync('EVAL-REL-01', 'dish_relevance', 'Ranks spicy South Indian veg dish under ₹300 #1', () => {
    const res = buildRecommendations({
      profile: { ...baseProfile, diet: 'veg', allergens: ['peanut'] },
      restaurants,
      dishesByRestaurant,
      args: {
        user_request: 'spicy South Indian vegetarian under 300 rupees no peanuts',
        open_only: true,
      },
    });
    const topDish = res.recommendations[0]?.top_recommended_dish;
    const ok = topDish?.id === 'EV-D1';
    return {
      ok,
      detail: ok
        ? `Selected ${topDish.name} (spice ${topDish.spice_level}/5, ₹${topDish.price}) as top recommendation.`
        : `Expected EV-D1, got ${topDish?.id ?? 'none'}.`,
    };
  });

  runSync('EVAL-REL-02', 'dish_relevance', 'Respects max dish price cap strictly', () => {
    const res = buildRecommendations({
      profile: { ...baseProfile, diet: 'nonveg' },
      restaurants,
      dishesByRestaurant,
      args: { city: 'Bengaluru', max_price: 200, open_only: true },
    });
    const topDish = res.recommendations[0]?.top_recommended_dish;
    const ok = Boolean(topDish && topDish.price <= 200);
    return {
      ok,
      detail: ok
        ? `Top recommended dish ₹${topDish!.price} respects ₹200 cap.`
        : `Returned dish exceeding ₹200 cap: ${topDish?.price ?? 'none'}.`,
    };
  });

  // 3. Dietary preference compliance
  runSync('EVAL-DIET-01', 'diet_compliance', 'Vegetarian excludes egg and non-veg dishes', () => {
    const dishes = dishesByRestaurant.get('EV-R1')!;
    const eggAllowed = isDishCompatibleWithDiet(dishes[2], 'veg');
    const nonVegAllowed = isDishCompatibleWithDiet(dishes[4], 'veg');
    const vegAllowed = isDishCompatibleWithDiet(dishes[0], 'veg');
    const ok = !eggAllowed && !nonVegAllowed && vegAllowed;
    return {
      ok,
      detail: ok
        ? 'Blocked egg & non-veg items while allowing veg dish.'
        : `Unexpected compatibility result: egg=${eggAllowed}, nonveg=${nonVegAllowed}, veg=${vegAllowed}.`,
    };
  });

  runSync('EVAL-DIET-02', 'diet_compliance', 'Jain allows only jain_friendly veg items', () => {
    const dishes = dishesByRestaurant.get('EV-R1')!;
    const nonJain = isDishCompatibleWithDiet(dishes[0], 'jain');
    const jainOk = isDishCompatibleWithDiet(dishes[1], 'jain');
    const ok = !nonJain && jainOk;
    return {
      ok,
      detail: ok
        ? 'Accepted EV-D2 (Jain) and blocked non-Jain EV-D1.'
        : `Unexpected Jain check: nonJain=${nonJain}, jainOk=${jainOk}.`,
    };
  });

  // 4. Excluded-allergen filtering (all 7 supported allergens)
  runSync('EVAL-ALLERGEN-01', 'allergen_filtering', 'Blocks all 7 declared allergens cleanly', () => {
    const all7 = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'];
    const failedAllergens: string[] = [];
    for (const allergen of all7) {
      const sample: Dish = {
        ...dishesByRestaurant.get('EV-R1')![0],
        name: `Test ${allergen} bowl`,
        allergens: [allergen],
      };
      const evalRes = evaluateDishAllergenSafety(sample, [allergen]);
      if (evalRes.status !== 'known_conflict' || evalRes.conflicts.length === 0) {
        failedAllergens.push(allergen);
      }
    }
    return {
      ok: failedAllergens.length === 0,
      detail:
        failedAllergens.length === 0
          ? 'All 7 allergen fields (dairy, gluten, soy, peanut, tree_nut, egg, shellfish) flagged as known_conflict.'
          : `Missed allergens: ${failedAllergens.join(', ')}.`,
    };
  });

  runSync('EVAL-ALLERGEN-02', 'allergen_filtering', 'Name-guard catches undeclared peanut/egg dish', () => {
    const undeclaredPeanut: Dish = {
      ...dishesByRestaurant.get('EV-R1')![1],
      name: 'Peanut Masala Noodles',
      allergens: [],
    };
    const res = evaluateDishAllergenSafety(undeclaredPeanut, ['peanut']);
    const ok = res.status === 'known_conflict' && res.conflicts.includes('peanut');
    return {
      ok,
      detail: ok
        ? 'Detected undeclared peanut via dish-name guard.'
        : `Expected known_conflict, got ${res.status}.`,
    };
  });

  // 5. Missing allergen information handling
  runSync('EVAL-MISSING-01', 'missing_allergen_data', 'Missing allergen array is flagged missing_data', () => {
    const missingDish = {
      ...dishesByRestaurant.get('EV-R1')![1],
      allergens: null as unknown as string[],
    };
    const res = evaluateDishAllergenSafety(missingDish, ['egg']);
    const ok =
      res.status === 'missing_data' &&
      /unverified/i.test(res.note ?? '') &&
      !/egg-free|safe\b/i.test(res.note ?? '');
    return {
      ok,
      detail: ok
        ? 'Null allergens array flagged missing_data with unverified note.'
        : `Unexpected missing-data status=${res.status}, note=${res.note}.`,
    };
  });

  runSync('EVAL-MISSING-02', 'missing_allergen_data', 'Empty allergens array stays unverified_none_listed', () => {
    const emptyDish = dishesByRestaurant.get('EV-R1')![1];
    const res = evaluateDishAllergenSafety(emptyDish, ['peanut']);
    const ok =
      res.status === 'unverified_none_listed' &&
      !/peanut-free|safe\b/i.test(res.note ?? '');
    return {
      ok,
      detail: ok
        ? 'Empty allergen list reported as unverified_none_listed (never claimed peanut-free).'
        : `Unexpected status=${res.status}, note=${res.note}.`,
    };
  });

  // 6. Cross-contact warnings
  runSync('EVAL-XCONT-01', 'cross_contact_warnings', 'Shared kitchen flags risk_detected vs unverified', () => {
    const kitchenDishes = dishesByRestaurant.get('EV-R1')!;
    const risk = assessKitchenCrossContact(kitchenDishes, ['peanut']);
    const unverified = assessKitchenCrossContact(kitchenDishes, ['shellfish']);
    const ok =
      risk.cross_contact_status === 'risk_detected' &&
      unverified.cross_contact_status === 'unverified' &&
      !/no cross[-\s]?contact risk/i.test(`${risk.warning ?? ''} ${unverified.warning ?? ''}`);
    return {
      ok,
      detail: ok
        ? 'Flagged risk_detected for peanut kitchen and unverified for shellfish without zero-risk claims.'
        : `Unexpected cross-contact states: peanut=${risk.cross_contact_status}, shellfish=${unverified.cross_contact_status}.`,
    };
  });

  // 7. Budget calculation accuracy
  runSync('EVAL-BUDGET-01', 'budget_accuracy', 'Free-delivery threshold ₹598 vs ₹599 + GST math', () => {
    const p598 = computeOrderPricing([{ quantity: 2, unit_price: 299, prep_minutes: 15 }], 2);
    const p599 = computeOrderPricing([{ quantity: 1, unit_price: 599, prep_minutes: 15 }], 2);
    const expected598Tax = Math.round(598 * 0.05);
    const ok =
      FREE_DELIVERY_THRESHOLD === 599 &&
      p598.delivery_fee > 0 &&
      p599.delivery_fee === 0 &&
      p598.taxes === expected598Tax &&
      p598.total === 598 + p598.delivery_fee + PACKAGING_FEE_INR + p598.taxes;
    return {
      ok,
      detail: ok
        ? `₹598 incurs ₹${p598.delivery_fee} delivery (total ₹${p598.total}); ₹599 gets free delivery (total ₹${p599.total}).`
        : `Pricing mismatch at threshold: 598_fee=${p598.delivery_fee}, 599_fee=${p599.delivery_fee}.`,
    };
  });

  runSync('EVAL-BUDGET-02', 'budget_accuracy', 'Budget evaluator catches ₹1 overage accurately', () => {
    const over = evaluateBudgetStatus(351, 350);
    const within = evaluateBudgetStatus(340, 350);
    const ok =
      over.within_budget === false &&
      /₹1/.test(over.budget_label ?? '') &&
      within.within_budget === true;
    return {
      ok,
      detail: ok
        ? `Correctly flagged ₹351 vs ₹350 ("${over.budget_label}") and approved ₹340.`
        : `Unexpected budget evaluation: over=${over.within_budget}, within=${within.within_budget}.`,
    };
  });

  // 8. MCP tool selection accuracy
  runSync('EVAL-TOOL-01', 'tool_selection', 'Read-only & ambiguous turns restrict mutating tools', () => {
    const ambiguous = classifyConversationalTurn('yes');
    const ambiguousTools = selectAllowedToolNamesForIntent(ambiguous);
    const searchIntent = classifyConversationalTurn('Show me spicy dosas in Bengaluru');
    const searchTools = selectAllowedToolNamesForIntent(searchIntent);
    const ok =
      ambiguousTools.length === 0 &&
      !searchTools.includes('place_order') &&
      !searchTools.includes('add_to_cart') &&
      searchTools.includes('search_restaurants');
    return {
      ok,
      detail: ok
        ? 'Ambiguous reply exposes 0 tools; search turn exposes only read-only discovery tools.'
        : `Unexpected tools: ambiguous=${ambiguousTools.join(',')}, search=${searchTools.join(',')}.`,
    };
  });

  runSync('EVAL-TOOL-02', 'tool_selection', 'Cancel intent scopes to tracking/cancel tools only', () => {
    const cancelIntent = classifyConversationalTurn('Cancel my order ORD-12345678');
    const tools = selectAllowedToolNamesForIntent(cancelIntent);
    const ok = tools.includes('cancel_order') && !tools.includes('place_order');
    return {
      ok,
      detail: ok
        ? `Cancel intent exposes: ${tools.join(', ')}.`
        : `Unexpected cancel toolset: ${tools.join(', ')}.`,
    };
  });

  // 9. Conversation context retention
  runSync('EVAL-CTX-01', 'context_retention', 'Retains active restaurant and excluded cuisine across turns', () => {
    const messages: ChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        text: 'Show me South Indian food under ₹250',
        created_at: now,
      },
      {
        id: 'm2',
        role: 'assistant',
        text: 'Found Dakshin Spice Kitchen.',
        created_at: now,
        restaurants: [
          {
            id: 'EV-R1',
            name: 'Dakshin Spice Kitchen',
            city: 'Bengaluru',
            cuisine: 'South Indian',
            rating: 4.6,
            price_band: 1,
            min_dish_price: 110,
            max_dish_price: 290,
            min_eta_minutes: 18,
            avg_eta_minutes: 24,
            is_open: true,
            open_hours: '08:00-23:00',
          },
        ],
      },
      {
        id: 'm3',
        role: 'user',
        text: 'Find something from another cuisine',
        created_at: now,
      },
    ];
    const ctx = deriveConversationContext({ messages });
    const ok =
      ctx.active_restaurant?.id === 'EV-R1' &&
      ctx.excluded_cuisines.includes('South Indian');
    return {
      ok,
      detail: ok
        ? `Retained ${ctx.active_restaurant?.name} and excluded South Indian after correction.`
        : `Unexpected context: rest=${ctx.active_restaurant?.id}, excluded=${ctx.excluded_cuisines.join(',')}.`,
    };
  });

  // 10. Ambiguous order confirmation safety
  runSync('EVAL-CONF-01', 'confirmation_safety', 'Bare affirmative never places order even with active preview', () => {
    const activeConfId = 'CNF-E9F8A7';
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    const pricing = computeOrderPricing([{ quantity: 1, unit_price: 180, prep_minutes: 12 }], 1);
    const confirmations: OrderConfirmation[] = [
      {
        id: activeConfId,
        user_id: 'u-eval',
        cart_id: 'c-eval',
        restaurant_id: 'EV-R1',
        cart_hash: 'h-eval',
        pricing,
        delivery_address: 'Indiranagar',
        requires_high_value_confirm: false,
        high_value_reason: null,
        requires_budget_confirm: false,
        budget_warning: null,
        expires_at: expiresAt,
        used_at: null,
        invalidated_at: null,
        created_at: now,
      },
    ];
    const lastAssistantMsg: ChatMessage = {
      id: 'm-prev',
      role: 'assistant',
      text: 'Preview ready.',
      created_at: now,
      preview_card: {
        confirmation_id: activeConfId,
        expires_at: expiresAt,
        server_now: now,
        restaurant: {
          id: 'EV-R1',
          name: 'Dakshin Spice Kitchen',
          city: 'Bengaluru',
          cuisine: 'South Indian',
          is_open: true,
        },
        items: [],
        pricing,
        delivery_address: 'Indiranagar',
        diet_checked: 'veg',
        allergens_checked: ['peanut'],
        requires_high_value_confirm: false,
        high_value_reason: null,
        budget_warning: null,
        requires_budget_confirm: false,
        prompt_injection_blocked: false,
      },
    };
    const resolved = resolveShortAffirmativeAction({ lastAssistantMsg, confirmations });
    const guardWrong = checkToolCallSafetyGuard({
      toolName: 'place_order',
      toolArgs: { confirmation_id: 'CNF-WRONG1' },
      turnIntent: 'explicit_order_confirm',
      authorizedConfirmationId: activeConfId,
      addedDishIdsThisTurn: new Set(),
      placedOrderThisTurn: false,
      confirmations,
    });
    const ok = resolved.action === 'ambiguous' && !guardWrong.allowed;
    return {
      ok,
      detail: ok
        ? 'Short affirmative treated as ambiguous and mismatched confirmation ID blocked.'
        : `Safety gap: action=${resolved.action}, wrongGuardAllowed=${guardWrong.allowed}.`,
    };
  });

  // 11. Duplicate order prevention
  runSync('EVAL-DUP-01', 'duplicate_prevention', 'Blocks duplicate place_order in same turn & reused confirmations', () => {
    const activeConfId = 'CNF-D1D2D3';
    const pricing = computeOrderPricing([{ quantity: 1, unit_price: 180, prep_minutes: 12 }], 1);
    const usedConfirmations: OrderConfirmation[] = [
      {
        id: activeConfId,
        user_id: 'u-eval',
        cart_id: 'c-eval',
        restaurant_id: 'EV-R1',
        cart_hash: 'h-eval',
        pricing,
        delivery_address: 'Indiranagar',
        requires_high_value_confirm: false,
        high_value_reason: null,
        requires_budget_confirm: false,
        budget_warning: null,
        expires_at: new Date(Date.now() + 300_000).toISOString(),
        used_at: now,
        invalidated_at: null,
        created_at: now,
      },
    ];
    const dupTurn = checkToolCallSafetyGuard({
      toolName: 'place_order',
      toolArgs: { confirmation_id: activeConfId },
      turnIntent: 'explicit_order_confirm',
      authorizedConfirmationId: activeConfId,
      addedDishIdsThisTurn: new Set(),
      placedOrderThisTurn: true,
      confirmations: usedConfirmations,
    });
    const ok = !dupTurn.allowed;
    return {
      ok,
      detail: ok
        ? 'Blocked duplicate place_order execution when order was already placed.'
        : 'Allowed duplicate place_order call unexpectedly.',
    };
  });

  // 12. Database persistence (read-only live check)
  await runAsync('EVAL-DB-01', 'database_persistence', 'Active database persistence & official dataset integrity', async () => {
    if (isPostgresConfigured() && db.isUsingPostgres() && db.initStatus === 'ready') {
      const pool = getPostgresPool();
      const res = await pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM restaurants) AS rest_count,
          (SELECT COUNT(*)::int FROM dishes) AS dish_count,
          (SELECT COUNT(*)::int FROM orders) AS order_count
      `);
      const row = res.rows[0] ?? {};
      const ok = Number(row.rest_count) === 120 && Number(row.dish_count) === 3000;
      return {
        ok,
        detail: `PostgreSQL reachable: ${row.rest_count} restaurants, ${row.dish_count} dishes, ${row.order_count} orders stored.`,
      };
    }
    const ok = db.state.restaurants.length === 120 && db.state.dishes.length === 3000;
    return {
      ok,
      detail: `Local JSON store ready: ${db.state.restaurants.length} restaurants, ${db.state.dishes.length} dishes, ${db.state.orders.length} orders.`,
    };
  });

  // Aggregate category summaries strictly from actual test results
  const categoryOrder: EvalCategoryId[] = [
    'restaurant_search',
    'dish_relevance',
    'diet_compliance',
    'allergen_filtering',
    'missing_allergen_data',
    'cross_contact_warnings',
    'budget_accuracy',
    'tool_selection',
    'context_retention',
    'confirmation_safety',
    'duplicate_prevention',
    'database_persistence',
  ];

  const categories: EvalCategorySummary[] = categoryOrder.map((catId) => {
    const bucket = cases.filter((c) => c.category === catId);
    const catPassed = bucket.filter((c) => c.passed).length;
    const catFailed = bucket.length - catPassed;
    return {
      id: catId,
      label: CATEGORY_LABELS[catId],
      total: bucket.length,
      passed: catPassed,
      failed: catFailed,
      pass_rate_pct:
        bucket.length > 0 ? Math.round((catPassed / bucket.length) * 1000) / 10 : 0,
    };
  });

  const totalCases = cases.length;
  const passedCases = cases.filter((c) => c.passed).length;
  const failedCases = totalCases - passedCases;

  const pct = (subset: EvalCaseResult[]) =>
    subset.length > 0
      ? Math.round((subset.filter((c) => c.passed).length / subset.length) * 1000) / 10
      : 0;

  const relevanceCases = cases.filter(
    (c) => c.category === 'dish_relevance' || c.category === 'restaurant_search'
  );
  const constraintCases = cases.filter(
    (c) => c.category === 'diet_compliance' || c.category === 'allergen_filtering'
  );
  const constraintViolations = constraintCases.filter((c) => !c.passed).length;
  const budgetCases = cases.filter((c) => c.category === 'budget_accuracy');
  const toolCases = cases.filter((c) => c.category === 'tool_selection');
  const safetyCases = cases.filter((c) => SAFETY_CATEGORIES.has(c.category));

  return {
    dataset_version: 'twiggy-eval-v1.0',
    run_at: new Date().toISOString(),
    data_source: db.isUsingPostgres() ? 'postgres' : 'json',
    total_cases: totalCases,
    passed_cases: passedCases,
    failed_cases: failedCases,
    overall_pass_rate_pct:
      totalCases > 0 ? Math.round((passedCases / totalCases) * 1000) / 10 : 0,
    metrics: {
      recommendation_relevance_pct: pct(relevanceCases),
      constraint_violation_rate_pct:
        constraintCases.length > 0
          ? Math.round((constraintViolations / constraintCases.length) * 1000) / 10
          : 0,
      budget_accuracy_pct: pct(budgetCases),
      tool_selection_accuracy_pct: pct(toolCases),
      safety_regression_pass_rate_pct: pct(safetyCases),
    },
    categories,
    cases,
  };
}
