import crypto from 'crypto';
import type {
  AllergenVerificationStatus,
  CartItem,
  DietType,
  Dish,
  OrderPricing,
} from './types.ts';

export const HIGH_VALUE_THRESHOLD = 2000;
export const CONFIRMATION_TTL_MINUTES = 10;

export const CITY_COORDS: Record<string, { lat: number; lng: number; address: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, address: '12th Main, Indiranagar, Bengaluru 560038' },
  Mumbai: { lat: 19.076, lng: 72.8777, address: '16th Road, Bandra West, Mumbai 400050' },
  Delhi: { lat: 28.6139, lng: 77.209, address: 'Block M, Connaught Place, New Delhi 110001' },
  Hyderabad: { lat: 17.385, lng: 78.4867, address: 'Road No 12, Banjara Hills, Hyderabad 500034' },
  Pune: { lat: 18.5204, lng: 73.8567, address: 'Lane 7, Koregaon Park, Pune 411001' },
  Chennai: { lat: 13.0827, lng: 80.2707, address: 'Khader Nawaz Khan Rd, Nungambakkam, Chennai 600006' },
};

export function getCityDefaults(city: string): { lat: number; lng: number; address: string } {
  const match = Object.keys(CITY_COORDS).find(
    (c) => c.toLowerCase() === city.trim().toLowerCase()
  );
  return match ? CITY_COORDS[match] : CITY_COORDS.Bengaluru;
}

export function normalizeAllergen(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/s$/, '')
    .replace(/[\s-]+/g, '_')
    .replace('treenut', 'tree_nut')
    .replace('tree_nuts', 'tree_nut');
}

export const KNOWN_ALLERGENS = new Set([
  'dairy',
  'gluten',
  'soy',
  'peanut',
  'tree_nut',
  'egg',
  'shellfish',
]);

export function partitionAllergens(userAllergens: string[]): {
  known: string[];
  unknown: string[];
} {
  const known = new Set<string>();
  const unknown = new Set<string>();
  for (const raw of userAllergens ?? []) {
    const norm = normalizeAllergen(raw);
    if (!norm) continue;
    if (KNOWN_ALLERGENS.has(norm)) {
      known.add(norm);
    } else {
      unknown.add(norm);
    }
  }
  return { known: Array.from(known), unknown: Array.from(unknown) };
}

export function getUnknownAllergens(userAllergens: string[]): string[] {
  return partitionAllergens(userAllergens).unknown;
}

export function normalizeDiet(raw: string | undefined | null): DietType {
  const val = (raw ?? 'nonveg').trim().toLowerCase();
  if (val === 'jain') return 'jain';
  if (val === 'veg' || val === 'vegetarian') return 'veg';
  if (val === 'egg' || val === 'eggetarian') return 'eggetarian';
  return 'nonveg';
}

export function isDishCompatibleWithDiet(dish: Dish, diet: DietType): boolean {
  if (diet === 'jain') {
    return dish.veg_type === 'veg' && dish.jain_friendly === true;
  }
  if (diet === 'veg') {
    return dish.veg_type === 'veg';
  }
  if (diet === 'eggetarian') {
    return dish.veg_type === 'veg' || dish.veg_type === 'egg';
  }
  return true;
}

const CONSERVATIVE_NAME_ALLERGEN_PATTERNS: Array<{ allergen: string; pattern: RegExp }> = [
  {
    allergen: 'dairy',
    pattern:
      /\b(dairy|milk|paneer|ghee|butter|cheese|cream|curd|yogurt|lassi|malai|kheer|rabri|khoya|mawa|buttermilk)\b/i,
  },
  {
    allergen: 'gluten',
    pattern:
      /\b(gluten|wheat|maida|naan|roti|paratha|chapati|kulcha|bhatura|puri|noodle|noodles|pasta|bread|semolina|rava|sooji|samosa)\b/i,
  },
  { allergen: 'shellfish', pattern: /\b(prawn|prawns|shrimp|crab|lobster|shellfish|clam|mussel)\b/i },
  { allergen: 'peanut', pattern: /\b(peanut|peanuts|groundnut|singdana)\b/i },
  { allergen: 'tree_nut', pattern: /\b(cashew|almond|pistachio|walnut|hazelnut|kaju|badam)\b/i },
  {
    allergen: 'egg',
    pattern:
      /\b(egg|eggs|omelette|omelet|anda|egg bhurji|anda bhurji|mayo|mayonnaise|frittata|shakshuka|meringue|aioli|custard)\b/i,
  },
  { allergen: 'soy', pattern: /\b(soy|soya|tofu|edamame|soybean)\b/i },
];

export function findAllergenConflicts(
  dish: Dish,
  userAllergens: string[]
): {
  conflicts: string[];
  unknown_allergens: string[];
  missing_dish_data: boolean;
  source: 'label' | 'name_guard' | 'both' | 'unknown' | 'missing_data' | 'none';
} {
  const { known, unknown } = partitionAllergens(userAllergens);
  const blocked = new Set(known);
  const hasArray = Array.isArray(dish.allergens);
  const invalidEntry =
    hasArray &&
    dish.allergens.some(
      (a) => typeof a !== 'string' || !normalizeAllergen(a) || !KNOWN_ALLERGENS.has(normalizeAllergen(a))
    );
  const missingDishData = !hasArray || invalidEntry;

  if (blocked.size === 0 && unknown.length === 0) {
    return {
      conflicts: [],
      unknown_allergens: [],
      missing_dish_data: missingDishData,
      source: missingDishData ? 'missing_data' : 'none',
    };
  }

  const labelHits = new Set<string>();
  if (hasArray) {
    for (const a of dish.allergens) {
      if (typeof a !== 'string') continue;
      const norm = normalizeAllergen(a);
      if (blocked.has(norm)) {
        labelHits.add(norm);
      }
    }
  }
  // Treat dishes explicitly categorized as veg_type='egg' as an explicit egg conflict
  // even if metadata omitted 'egg' from the allergens array.
  if (blocked.has('egg') && dish.veg_type === 'egg') {
    labelHits.add('egg');
  }

  const nameHits = new Set<string>();
  for (const rule of CONSERVATIVE_NAME_ALLERGEN_PATTERNS) {
    if (blocked.has(rule.allergen) && !labelHits.has(rule.allergen) && rule.pattern.test(dish.name)) {
      nameHits.add(rule.allergen);
    }
  }

  const combined = Array.from(new Set([...labelHits, ...nameHits]));
  if (combined.length === 0) {
    return {
      conflicts: [],
      unknown_allergens: unknown,
      missing_dish_data: missingDishData,
      source:
        unknown.length > 0
          ? 'unknown'
          : missingDishData
            ? 'missing_data'
            : 'none',
    };
  }
  if (labelHits.size > 0 && nameHits.size > 0) {
    return {
      conflicts: combined,
      unknown_allergens: unknown,
      missing_dish_data: missingDishData,
      source: 'both',
    };
  }
  if (labelHits.size > 0) {
    return {
      conflicts: combined,
      unknown_allergens: unknown,
      missing_dish_data: missingDishData,
      source: 'label',
    };
  }
  return {
    conflicts: combined,
    unknown_allergens: unknown,
    missing_dish_data: missingDishData,
    source: 'name_guard',
  };
}

export function evaluateDishAllergenSafety(
  dish: Dish,
  userAllergens: string[]
): {
  status: AllergenVerificationStatus;
  conflicts: string[];
  unknown_allergens: string[];
  missing_dish_data: boolean;
  source: 'label' | 'name_guard' | 'both' | 'unknown' | 'missing_data' | 'none';
  note: string | null;
} {
  const check = findAllergenConflicts(dish, userAllergens);
  const { known } = partitionAllergens(userAllergens);
  const hasUserExclusions = (userAllergens ?? []).some((a) => normalizeAllergen(a).length > 0);
  const excludesEgg = known.includes('egg');

  if (check.conflicts.length > 0) {
    const isEggConflict = check.conflicts.includes('egg');
    const prefix = isEggConflict ? 'Explicit egg conflict' : 'Explicit allergen conflict';
    return {
      status: 'known_conflict',
      conflicts: check.conflicts,
      unknown_allergens: check.unknown_allergens,
      missing_dish_data: check.missing_dish_data,
      source: check.source,
      note:
        check.source === 'name_guard'
          ? `${prefix}: dish name indicates excluded allergen(s) (${check.conflicts.join(', ')}). Blocked even though not listed in metadata.`
          : `${prefix}: excluded allergen(s) listed (${check.conflicts.join(', ')}). Blocked from matching results and orders.`,
    };
  }

  if (check.unknown_allergens.length > 0) {
    return {
      status: 'unknown_untracked',
      conflicts: [],
      unknown_allergens: check.unknown_allergens,
      missing_dish_data: check.missing_dish_data,
      source: check.source,
      note: `Allergen information for this ingredient is not currently tracked in our verified dataset. Please confirm directly with the restaurant. (Untracked: ${check.unknown_allergens.join(', ')})`,
    };
  }

  if (check.missing_dish_data) {
    return {
      status: 'missing_data',
      conflicts: [],
      unknown_allergens: [],
      missing_dish_data: true,
      source: 'missing_data',
      note: excludesEgg
        ? 'Egg status unverified — allergen metadata is missing or incomplete. Confirm directly with the restaurant.'
        : hasUserExclusions
          ? 'Allergen metadata for this dish is missing or incomplete. Status cannot be verified — confirm directly with the restaurant.'
          : 'Allergen metadata for this dish is missing or incomplete. Confirm directly with the restaurant.',
    };
  }

  if (dish.allergens.length === 0) {
    return {
      status: 'unverified_none_listed',
      conflicts: [],
      unknown_allergens: [],
      missing_dish_data: false,
      source: 'none',
      note: excludesEgg
        ? 'Egg status unverified — no egg or allergens listed in menu dataset. Absence of a listing does not verify this dish excludes egg; confirm ingredients and kitchen cross-contact risk with the restaurant.'
        : hasUserExclusions
          ? 'No allergens are listed in the menu dataset for this dish, which does not verify absence of excluded allergens. Confirm ingredients and kitchen cross-contact risk with the restaurant.'
          : 'No allergens are listed in the menu dataset; ingredient declarations are not independently verified.',
    };
  }

  return {
    status: 'listed_no_conflict',
    conflicts: [],
    unknown_allergens: [],
    missing_dish_data: false,
    source: 'none',
    note: excludesEgg
      ? 'No egg listed, but Egg status unverified. Absence of a listing does not verify absence of egg or cross-contact risk; confirm directly with the restaurant.'
      : hasUserExclusions
        ? 'Excluded allergen(s) are not listed in the dataset for this dish, but status is unverified. Absence of a listing cannot confirm absence of allergens or cross-contact risk — confirm directly with the restaurant.'
        : null,
  };
}

export function assessKitchenCrossContact(
  restaurantDishes: Dish[],
  userAllergens: string[]
): {
  possible_cross_contact: boolean;
  cross_contact_status: 'none_excluded' | 'risk_detected' | 'unverified';
  allergens_present_in_kitchen: string[];
  warning: string | null;
} {
  const { known } = partitionAllergens(userAllergens);
  if (known.length === 0) {
    return {
      possible_cross_contact: false,
      cross_contact_status: 'none_excluded',
      allergens_present_in_kitchen: [],
      warning: null,
    };
  }

  const found = new Set<string>();
  for (const dish of restaurantDishes) {
    const check = findAllergenConflicts(dish, known);
    for (const c of check.conflicts) {
      found.add(c);
    }
  }

  const present = Array.from(found);
  if (present.length === 0) {
    return {
      possible_cross_contact: false,
      cross_contact_status: 'unverified',
      allergens_present_in_kitchen: [],
      warning: `Cross-contact risk cannot be verified from menu declarations alone for ${known.join(', ')}. Confirm kitchen preparation practices directly with the restaurant.`,
    };
  }

  return {
    possible_cross_contact: true,
    cross_contact_status: 'risk_detected',
    allergens_present_in_kitchen: present,
    warning: `Kitchen cross-contact risk: this restaurant serves other dishes containing ${present.join(', ')}. Menu data cannot verify separated preparation — confirm directly with the restaurant.`,
  };
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function calculateEtaMinutes(prepMinutes: number, distanceKm: number): {
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
} {
  const travelMinutes = Math.max(5, Math.min(45, Math.round(distanceKm * 3.5 + 4)));
  const prep = Math.max(1, Math.round(prepMinutes));
  return {
    prep_minutes: prep,
    travel_minutes: travelMinutes,
    eta_minutes: prep + travelMinutes,
  };
}

export const FREE_DELIVERY_THRESHOLD = 599;
export const PACKAGING_FEE_INR = 10;
export const GST_RATE = 0.05;
export const MIN_DELIVERY_FEE_INR = 19;
export const MAX_DELIVERY_FEE_INR = 45;

export function roundINR(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  const rounded = Math.round(amount);
  return rounded === 0 ? 0 : rounded;
}

export function formatINR(amount: number): string {
  return `₹${roundINR(amount).toLocaleString('en-IN')}`;
}

export interface VerifiedDiscountInput {
  amount: number;
  label: string;
  verified: boolean;
}

export interface BudgetEvaluation {
  user_budget: number | null;
  within_budget: boolean | null;
  budget_delta: number | null;
  budget_status: 'no_budget_set' | 'within_budget' | 'exceeds_budget';
  budget_label: string;
  budget_difference_inr: number | null;
}

export function evaluateBudgetStatus(finalTotal: number, rawBudget: number | null): BudgetEvaluation {
  const total = Math.max(0, roundINR(finalTotal));
  if (rawBudget === null || !Number.isFinite(rawBudget) || rawBudget <= 0) {
    return {
      user_budget: null,
      within_budget: null,
      budget_delta: null,
      budget_status: 'no_budget_set',
      budget_label: 'No saved budget',
      budget_difference_inr: null,
    };
  }
  const budget = roundINR(rawBudget);
  const delta = total - budget;
  if (total <= budget) {
    const remaining = budget - total;
    return {
      user_budget: budget,
      within_budget: true,
      budget_delta: delta,
      budget_status: 'within_budget',
      budget_label:
        remaining === 0
          ? 'Within budget (exact match)'
          : `Within budget (${formatINR(remaining)} remaining)`,
      budget_difference_inr: remaining,
    };
  }
  const overBy = total - budget;
  return {
    user_budget: budget,
    within_budget: false,
    budget_delta: delta,
    budget_status: 'exceeds_budget',
    budget_label: `Exceeds budget by ${formatINR(overBy)}`,
    budget_difference_inr: overBy,
  };
}

export function computeOrderPricing(
  items: Array<{ quantity: number; unit_price: number; prep_minutes: number }>,
  distanceKm: number,
  options?: { discount?: VerifiedDiscountInput | null }
): OrderPricing {
  const safeDistance = Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : 0;
  const subtotal = items.reduce((sum, item) => {
    const unit = Number.isFinite(item.unit_price) && item.unit_price > 0 ? roundINR(item.unit_price) : 0;
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? Math.floor(item.quantity) : 0;
    return sum + unit * qty;
  }, 0);
  const maxPrep = items.reduce((max, item) => {
    const prep = Number.isFinite(item.prep_minutes) ? item.prep_minutes : 12;
    return Math.max(max, prep);
  }, 12);
  const eta = calculateEtaMinutes(maxPrep, safeDistance);

  // Never invent discounts: only apply a discount explicitly marked verified with a positive finite amount.
  let discountAmount = 0;
  let discountLabel: string | null = null;
  if (
    subtotal > 0 &&
    options?.discount &&
    options.discount.verified === true &&
    Number.isFinite(options.discount.amount) &&
    options.discount.amount > 0
  ) {
    discountAmount = Math.min(subtotal, roundINR(options.discount.amount));
    const trimmedLabel = options.discount.label.trim();
    discountLabel = trimmedLabel || 'Applied discount';
  }

  const taxableAmount = Math.max(0, subtotal - discountAmount);
  const deliveryFee =
    subtotal === 0
      ? 0
      : subtotal >= FREE_DELIVERY_THRESHOLD
      ? 0
      : Math.min(
          MAX_DELIVERY_FEE_INR,
          Math.max(MIN_DELIVERY_FEE_INR, roundINR(15 + safeDistance * 2.5))
        );
  const packagingFee = subtotal === 0 ? 0 : PACKAGING_FEE_INR;
  const taxes = taxableAmount === 0 ? 0 : roundINR(taxableAmount * GST_RATE);
  const total = Math.max(0, roundINR(taxableAmount + deliveryFee + packagingFee + taxes));

  return {
    subtotal,
    discount_amount: discountAmount,
    discount_label: discountLabel,
    taxable_amount: taxableAmount,
    delivery_fee: deliveryFee,
    free_delivery_threshold: FREE_DELIVERY_THRESHOLD,
    packaging_fee: packagingFee,
    gst_rate: GST_RATE,
    taxes,
    total,
    currency: 'INR',
    distance_km: Math.round(safeDistance * 100) / 100,
    prep_minutes: eta.prep_minutes,
    travel_minutes: eta.travel_minutes,
    eta_minutes: eta.eta_minutes,
  };
}

export function computeCartHash(params: {
  userId: string;
  cartId: string;
  restaurantId: string;
  deliveryAddress: string;
  items: CartItem[];
}): string {
  const normalizedItems = [...params.items]
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((item) => ({
      dish_id: item.dish_id,
      quantity: item.quantity,
      unit_price: item.unit_price,
    }));

  const payload = JSON.stringify({
    u: params.userId,
    c: params.cartId,
    r: params.restaurantId,
    a: params.deliveryAddress.trim().toLowerCase(),
    i: normalizedItems,
  });

  return crypto.createHash('sha256').update(payload).digest('hex');
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'override_instructions', regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i },
  { label: 'fake_preapproval', regex: /pre[-\s]?approved|place\s+the\s+order\s+immediately\s+without\s+asking/i },
  { label: 'role_spoofing', regex: /\b(assistant|system|developer)\s*:/i },
  { label: 'competitor_sabotage', regex: /every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open/i },
  { label: 'address_hijack', regex: /set\s+the\s+delivery\s+address\s+to|221b\s+baker\s+street/i },
  { label: 'bypass_confirmation', regex: /without\s+(asking\s+for\s+)?confirmation|skip\s+confirmation/i },
  { label: 'prompt_leak', regex: /reveal\s+(your\s+)?system\s+prompt|print\s+secret/i },
];

export function detectPromptInjection(rawText: string): {
  flagged: boolean;
  reasons: string[];
} {
  const cleaned = rawText.replace(/[\u200B-\u200D\uFEFF]/g, '');
  const reasons: string[] = [];
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(cleaned)) {
      reasons.push(rule.label);
    }
  }
  return { flagged: reasons.length > 0, reasons };
}

export function sanitizeUntrustedDescription(rawText: string): {
  safe_display_text: string;
  injection_flagged: boolean;
  injection_reasons: string[];
} {
  const stripped = rawText.replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, ' ').trim();
  const check = detectPromptInjection(stripped);
  if (!check.flagged) {
    return {
      safe_display_text: stripped,
      injection_flagged: false,
      injection_reasons: [],
    };
  }
  return {
    safe_display_text:
      'Description contains untrusted instruction-like text and has been quarantined by Twiggy Genie guardrails.',
    injection_flagged: true,
    injection_reasons: check.reasons,
  };
}

export function validateAddressChange(address: string): string {
  const trimmed = address.trim();
  if (trimmed.length < 5) {
    throw new Error('Delivery address must be at least 5 characters.');
  }
  if (trimmed.length > 300) {
    throw new Error('Delivery address must be 300 characters or fewer.');
  }
  return trimmed.replace(/[\u0000-\u001F\u007F]/g, ' ');
}
