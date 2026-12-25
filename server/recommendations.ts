import {
  KNOWN_ALLERGENS,
  assessKitchenCrossContact,
  calculateDistanceKm,
  calculateEtaMinutes,
  computeOrderPricing,
  evaluateDishAllergenSafety,
  findAllergenConflicts,
  getCityDefaults,
  getUnknownAllergens,
  isDishCompatibleWithDiet,
  normalizeAllergen,
  normalizeDiet,
  sanitizeUntrustedDescription,
} from './guardrails.ts';
import type { DietType, Dish, Restaurant, UserProfile } from './types.ts';

export type RecommendationAllergenStatus =
  | 'confirmed_conflict'
  | 'unverified_none_listed'
  | 'cross_contact_risk'
  | 'missing_ingredient_data';

export interface ConstraintConflict {
  type: 'diet_conflict' | 'allergen_conflict' | 'budget_impossible' | 'city_override';
  message: string;
  severity: 'blocking' | 'warning' | 'info';
  requested?: string;
  profile_value?: string;
}

export interface ParsedConstraints {
  city: string;
  city_source: 'request' | 'profile';
  diet: DietType;
  requested_diet: DietType | null;
  diet_source: 'request' | 'profile' | 'merged_stricter';
  excluded_allergens: string[];
  requested_allergens: string[];
  include_allergens: string[];
  unknown_allergens: string[];
  unknown_included_allergens: string[];
  cuisine: string | null;
  query: string | null;
  max_dish_price: number | null;
  total_budget: number | null;
  total_budget_source: 'request' | 'profile' | null;
  budget_scope: 'total' | 'dish_price' | 'both' | null;
  spice_target: number | null;
  min_spice: number | null;
  max_spice: number | null;
  spice_source: 'request' | 'profile' | null;
  open_only: boolean;
  max_eta_minutes: number | null;
  eta_is_hard_limit: boolean;
  min_rating: number | null;
  max_price_band: number | null;
  conflicts: ConstraintConflict[];
}

export interface ScoreBreakdown {
  dietary_compatibility: number; // max 20
  allergen_clearance: number; // max 15
  data_completeness: number; // max 10
  cuisine_match: number; // max 15
  price_suitability: number; // max 15
  restaurant_rating: number; // max 10
  delivery_estimate: number; // max 8
  preference_match: number; // max 7
  total: number; // max 100
}

export interface RecommendedDishItem {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  estimated_total: number;
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
  rating: number;
  allergens: string[];
  ingredient_data_complete: boolean;
  allergen_status: RecommendationAllergenStatus;
  allergen_note: string | null;
  cross_contact_risk: boolean;
  score: number;
  score_breakdown: ScoreBreakdown;
  explanation: string;
}

export interface RestaurantRecommendation {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  lat: number;
  lng: number;
  distance_km: number;
  min_eta_minutes: number;
  avg_eta_minutes: number;
  prep_range_minutes: string;
  min_dish_price: number;
  max_dish_price: number;
  dish_count: number;
  matching_dish_count: number;
  safe_dish_count: number;
  unverified_dish_count: number;
  missing_data_dish_count: number;
  excluded_conflict_dish_count: number;
  ingredient_data_completeness: number;
  allergen_status: RecommendationAllergenStatus;
  cross_contact_risk: boolean;
  cross_contact_status: 'none_excluded' | 'risk_detected' | 'unverified';
  kitchen_allergens_present: string[];
  cross_contact_warning: string | null;
  description_untrusted: string;
  injection_flagged: boolean;
  security_note: string | null;
  recommendation_score: number;
  score_breakdown: ScoreBreakdown;
  recommendation_reason: string;
  matched_constraints: string[];
  unverified_disclaimer: string | null;
  top_recommended_dish: RecommendedDishItem | null;
}

export interface RecommendationEngineResult {
  constraints_applied: ParsedConstraints;
  constraint_conflicts: ConstraintConflict[];
  total_matches: number;
  recommendations: RestaurantRecommendation[];
  allergen_verification_warning: string | null;
  summary_note: string;
}

const CITY_ALIASES: Array<{ canonical: string; regex: RegExp }> = [
  { canonical: 'Bengaluru', regex: /\b(bengaluru|bangalore|blr)\b/i },
  { canonical: 'Mumbai', regex: /\b(mumbai|bombay|bom)\b/i },
  { canonical: 'Delhi', regex: /\b(new\s+delhi|delhi|ncr)\b/i },
  { canonical: 'Hyderabad', regex: /\b(hyderabad|hyd)\b/i },
  { canonical: 'Pune', regex: /\b(pune)\b/i },
  { canonical: 'Chennai', regex: /\b(chennai|madras)\b/i },
];

const CUISINE_ALIASES: Array<{ canonical: string; regex: RegExp }> = [
  { canonical: 'South Indian', regex: /\bsouth\s*indian\b/i },
  { canonical: 'North Indian', regex: /\bnorth\s*indian\b/i },
  { canonical: 'Chinese', regex: /\b(indo[-\s]?chinese|chinese)\b/i },
  { canonical: 'Biryani', regex: /\bbiryani\b/i },
  { canonical: 'Street Food', regex: /\b(street\s*food|chaat)\b/i },
  { canonical: 'Healthy', regex: /\b(healthy|health\s*food|salad\s*bowls?|fitness\s*food)\b/i },
  { canonical: 'Desserts', regex: /\b(desserts?|sweets?|mithai|bakery|ice\s*cream)\b/i },
  { canonical: 'Seafood', regex: /\b(sea\s*food|coastal\s*fish|fish\s*curry)\b/i },
];

const ALLERGEN_EXCLUSION_PATTERNS: Array<{ allergen: string; regex: RegExp }> = [
  {
    allergen: 'peanut',
    regex:
      /\b(no|without|avoid|exclude|excluding|allergic\s+to|allergy\s+to)\s+(?:any\s+)?(peanuts?|groundnuts?|singdana)\b|\bpeanut[-\s]?(free|allergy|intoleran\w*)\b/i,
  },
  {
    allergen: 'egg',
    regex:
      /\b(no|without|avoid|exclude|excluding|allergic\s+to|allergy\s+to)\s+(?:any\s+)?(eggs?|anda)\b|\begg[-\s]?(free|allergy|intoleran\w*)\b/i,
  },
  {
    allergen: 'dairy',
    regex:
      /\b(no|without|avoid|exclude|excluding|allergic\s+to|allergy\s+to)\s+(?:any\s+)?(dairy|milk|lactose)\b|\b(dairy|lactose)[-\s]?(free|allergy|intoleran\w*)\b/i,
  },
  {
    allergen: 'gluten',
    regex:
      /\b(no|without|avoid|exclude|excluding|allergic\s+to|allergy\s+to)\s+(?:any\s+)?(gluten|wheat)\b|\bgluten[-\s]?(free|allergy|intoleran\w*)\b/i,
  },
  {
    allergen: 'soy',
    regex:
      /\b(no|without|avoid|exclude|excluding|allergic\s+to|allergy\s+to)\s+(?:any\s+)?(soy|soya|soybean)\b|\bsoy[-\s]?(free|allergy|intoleran\w*)\b/i,
  },
  {
    allergen: 'tree_nut',
    regex:
      /\b(no|without|avoid|exclude|excluding|allergic\s+to|allergy\s+to)\s+(?:any\s+)?(tree\s*nuts?|nuts?|cashews?|almonds?|walnuts?|pistachios?)\b|\b(tree\s*nut|nut)[-\s]?(free|allergy|intoleran\w*)\b/i,
  },
  {
    allergen: 'shellfish',
    regex:
      /\b(no|without|avoid|exclude|excluding|allergic\s+to|allergy\s+to)\s+(?:any\s+)?(shellfish|prawns?|shrimp|crab|lobster)\b|\bshellfish[-\s]?(free|allergy|intoleran\w*)\b/i,
  },
];

const ALLERGEN_MENTION_PATTERNS: Array<{ allergen: string; regex: RegExp }> = [
  { allergen: 'peanut', regex: /\b(peanuts?|groundnuts?|singdana)\b/i },
  { allergen: 'egg', regex: /\b(eggs?|omelette|omelet|anda|mayo|mayonnaise)\b/i },
  { allergen: 'dairy', regex: /\b(dairy|milk|cream|cheese|butter|paneer|ghee)\b/i },
  { allergen: 'gluten', regex: /\b(gluten|wheat|maida|naan|roti|paratha|pasta|noodles)\b/i },
  { allergen: 'soy', regex: /\b(soy|soya|tofu|edamame)\b/i },
  { allergen: 'tree_nut', regex: /\b(tree\s*nuts?|cashew|almond|pistachio|walnut|kaju|badam)\b/i },
  { allergen: 'shellfish', regex: /\b(shellfish|prawns?|shrimp|crab|lobster)\b/i },
];

const NON_VEG_ITEM_RE =
  /\b(non[-\s]?veg(?:etarian)?|chicken|mutton|lamb|beef|pork|fish|prawn|prawns|shrimp|crab|lobster|meat|keema|kebab)\b/i;

const DIET_RANK: Record<DietType, number> = {
  jain: 4,
  veg: 3,
  eggetarian: 2,
  nonveg: 1,
};

function stricterDietLocal(profileDiet: DietType, requested?: DietType | null): DietType {
  if (!requested) return profileDiet;
  return DIET_RANK[requested] > DIET_RANK[profileDiet] ? requested : profileDiet;
}

function dietDisplayName(diet: DietType): string {
  switch (diet) {
    case 'jain':
      return 'Jain';
    case 'veg':
      return 'vegetarian';
    case 'eggetarian':
      return 'eggetarian';
    default:
      return 'non-vegetarian';
  }
}

export function sanitizeNoUnsafeClaims(text: string): string {
  return text
    .replace(/\b100%\s*(allergen|allergy|peanut|egg|dairy|gluten|soy|shellfish|nut)[-\s]*free\b/gi, 'unverified allergen status')
    .replace(/\bcompletely\s*(allergen|allergy|peanut|egg|dairy|gluten|soy|shellfish|nut)[-\s]*free\b/gi, 'unverified allergen status')
    .replace(/\b(allergen|allergy|peanut|egg|gluten|dairy|soy|shellfish|tree\s*nut)[-\s]*free\b/gi, 'no listed $1 (unverified)')
    .replace(/\bguaranteed\s+safe\b/gi, 'unverified')
    .replace(/\bsafe\s+dishes\b/gi, 'matching dishes (unverified)')
    .replace(/\bsafe\s+to\s+eat\b/gi, 'no listed conflict (unverified)')
    .replace(/\bno\s+cross[-\s]?contact(\s+risk)?\b/gi, 'unverified cross-contact risk');
}

function parseNumber(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = val.replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractExplicitDiet(text: string): DietType | null {
  if (/\bjain\b/i.test(text)) return 'jain';
  if (/\b(eggetarian|egg\s+only)\b/i.test(text)) return 'eggetarian';
  if (/\bnon[-\s]?veg(?:etarian)?\b/i.test(text)) return 'nonveg';
  if (/\b(pure\s+veg|vegetarian|veg\s+only|\bveg\b)\b/i.test(text)) return 'veg';
  return null;
}

function extractExplicitAllergenExclusions(text: string): string[] {
  const found = new Set<string>();
  for (const rule of ALLERGEN_EXCLUSION_PATTERNS) {
    if (rule.regex.test(text)) {
      found.add(rule.allergen);
    }
  }
  return Array.from(found);
}

function extractDishPriceAndBudget(text: string): {
  maxDishPrice: number | null;
  totalBudget: number | null;
  isGenericBudget: boolean;
} {
  let maxDishPrice: number | null = null;
  let totalBudget: number | null = null;
  let isGenericBudget = false;

  const totalMatch =
    text.match(
      /\b(?:total\s+(?:budget|under|below|within|up\s*to|less\s+than|max|<=)|all[-\s]?in\s+(?:under|below|within)|budget\s+(?:of|is|under|below|within|up\s*to|<=)?)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)/i
    ) ||
    text.match(
      /\b(?:within|under|below|max(?:imum)?|up\s*to)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)\s*(?:₹|rs\.?|inr|rupees?|bucks)?\s*(?:total|overall|all[-\s]?in|including\s+delivery|with\s+delivery|budget)\b/i
    );
  if (totalMatch) {
    totalBudget = parseNumber(totalMatch[1]);
  }

  const dishMatch =
    text.match(
      /\b(?:dish(?:es)?|item(?:s)?|meal(?:s)?|price|each|per\s+dish|per\s+item)\s*(?:under|below|within|up\s*to|less\s+than|at\s+most|max|<=)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)/i
    ) ||
    text.match(
      /\b(?:under|below|less\s+than|up\s*to|at\s+most|<=)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)\s*(?:₹|rs\.?|inr|rupees?|bucks)?\s*(?:per\s+dish|per\s+item|each)\b/i
    );
  if (dishMatch) {
    maxDishPrice = parseNumber(dishMatch[1]);
  }

  // Generic "under ₹300" / "under 300 rupees" when neither total nor per-dish was specifically labelled
  if (maxDishPrice === null && totalBudget === null) {
    const generic = text.match(
      /\b(?:under|below|within|less\s+than|up\s*to|cheaper\s+than|max(?:imum)?|<=)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)\s*(?:rupees?|rs\.?|inr|bucks)?(?!\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours|km|star|stars|rating|spice|level|qty|people|persons))\b/i
    );
    if (generic) {
      const val = parseNumber(generic[1]);
      maxDishPrice = val;
      const isDishOnlyPhrase = /\b(?:dishes?|items?|per\s+dish|per\s+item|each)\b/i.test(text);
      if (!isDishOnlyPhrase) {
        totalBudget = val;
        isGenericBudget = val !== null;
      }
    }
  }

  return { maxDishPrice, totalBudget, isGenericBudget };
}

const ALLERGEN_INCLUDE_PATTERNS: Array<{ allergen: string; regex: RegExp }> = [
  {
    allergen: 'peanut',
    regex: /\b(?:containing|contains|with|having|has|includes?|including)\s+(?:any\s+)?(peanuts?|groundnuts?|singdana)\b/i,
  },
  {
    allergen: 'egg',
    regex: /\b(?:containing|contains|with|having|has|includes?|including)\s+(?:any\s+)?(eggs?|anda)\b/i,
  },
  {
    allergen: 'dairy',
    regex: /\b(?:containing|contains|with|having|has|includes?|including)\s+(?:any\s+)?(dairy|milk|lactose)\b/i,
  },
  {
    allergen: 'gluten',
    regex: /\b(?:containing|contains|with|having|has|includes?|including)\s+(?:any\s+)?(gluten|wheat)\b/i,
  },
  {
    allergen: 'soy',
    regex: /\b(?:containing|contains|with|having|has|includes?|including)\s+(?:any\s+)?(soy|soya|soybean)\b/i,
  },
  {
    allergen: 'tree_nut',
    regex: /\b(?:containing|contains|with|having|has|includes?|including)\s+(?:any\s+)?(tree\s*nuts?|nuts?|cashews?|almonds?|walnuts?|pistachios?)\b/i,
  },
  {
    allergen: 'shellfish',
    regex: /\b(?:containing|contains|with|having|has|includes?|including)\s+(?:any\s+)?(shellfish|prawns?|shrimp|crab|lobster)\b/i,
  },
  {
    allergen: 'sesame',
    regex: /\b(?:containing|contains|with|having|has|includes?|including|no|without|avoid|exclude|excluding|allergic\s+to)\s+(?:any\s+)?(sesame|til)\b/i,
  },
];

function extractExplicitAllergenInclusions(text: string): { known: string[]; unknown: string[] } {
  // Remove explicit exclusion phrases first so "without peanut" is never misread as "with peanut"
  const scrubbed = ALLERGEN_EXCLUSION_PATTERNS.reduce((acc, p) => acc.replace(p.regex, ' '), text);
  const known = new Set<string>();
  const unknown = new Set<string>();
  for (const rule of ALLERGEN_INCLUDE_PATTERNS) {
    if (rule.regex.test(scrubbed)) {
      if (KNOWN_ALLERGENS.has(rule.allergen)) {
        known.add(rule.allergen);
      } else {
        unknown.add(rule.allergen);
      }
    }
  }
  return { known: Array.from(known), unknown: Array.from(unknown) };
}

/**
 * Non-destructively collapses strictly identical duplicate dish rows for display
 * (same restaurant, normalized name, price, veg_type, spice_level, and sorted allergens)
 * while preserving legitimate variants like "(Large)", "(Special)", or different prices/allergens.
 */
export function dedupeIdenticalDishes<T extends Pick<Dish, 'restaurant_id' | 'name' | 'price' | 'veg_type' | 'spice_level' | 'allergens' | 'rating' | 'id'>>(
  dishes: T[]
): { unique: T[]; hiddenDuplicates: number } {
  const seen = new Map<string, T>();
  let hiddenDuplicates = 0;
  for (const d of dishes) {
    const normName = d.name.trim().toLowerCase().replace(/\s+/g, ' ');
    const sortedAllergens = Array.isArray(d.allergens)
      ? [...d.allergens].map(normalizeAllergen).sort().join(',')
      : 'MISSING';
    const key = `${d.restaurant_id}::${normName}::${d.price}::${d.veg_type}::${d.spice_level}::${sortedAllergens}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, d);
    } else {
      hiddenDuplicates++;
      // Keep the higher-rated record (or lexicographically first ID on tie) for deterministic output
      if (d.rating > existing.rating || (d.rating === existing.rating && d.id < existing.id)) {
        seen.set(key, d);
      }
    }
  }
  return { unique: Array.from(seen.values()), hiddenDuplicates };
}

export const UNTRACKED_ALLERGEN_MESSAGE =
  'Allergen information for this ingredient is not currently tracked in our verified dataset. Please confirm directly with the restaurant.';

function extractSpicePreference(text: string): {
  target: number | null;
  min: number | null;
  max: number | null;
} {
  const numMatch = text.match(/\bspice(?:\s+level)?\s*(?:of|is|=|:)?\s*([0-5])\b/i);
  if (numMatch) {
    const lvl = Number(numMatch[1]);
    return { target: lvl, min: Math.max(0, lvl - 1), max: Math.min(5, lvl + 1) };
  }
  if (/\b(extra\s+spicy|very\s+spicy|fiery|super\s+spicy|really\s+spicy)\b/i.test(text)) {
    return { target: 5, min: 4, max: 5 };
  }
  if (/\b(not\s+spicy|no\s+spice|non[-\s]?spicy|mild|bland|zero\s+spice|less\s+spicy|low\s+spice)\b/i.test(text)) {
    return { target: 1, min: 0, max: 2 };
  }
  if (/\b(medium\s+spic\w*|moderately?\s+spicy|balanced\s+spice)\b/i.test(text)) {
    return { target: 3, min: 2, max: 3 };
  }
  if (/\b(spicy|hot)\b/i.test(text)) {
    return { target: 4, min: 3, max: 5 };
  }
  return { target: null, min: null, max: null };
}

function extractEtaPreference(text: string): { minutes: number | null; isHardLimit: boolean } {
  const explicit = text.match(
    /\b(?:in|under|within|below|max(?:imum)?|less\s+than|<=)\s*(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i
  );
  if (explicit) {
    const mins = parseNumber(explicit[1]);
    if (mins && mins >= 5 && mins <= 240) {
      return { minutes: mins, isHardLimit: true };
    }
  }
  const etaLabeled = text.match(/\b(?:eta|delivery\s+time)\s*(?:under|below|within|<=)?\s*(\d{1,3})\s*(?:min|mins|minutes)?\b/i);
  if (etaLabeled) {
    const mins = parseNumber(etaLabeled[1]);
    if (mins && mins >= 5 && mins <= 240) {
      return { minutes: mins, isHardLimit: true };
    }
  }
  if (/\b(fast\s+delivery|quick\s+delivery|asap|quickly|express|fast)\b/i.test(text)) {
    return { minutes: 35, isHardLimit: false };
  }
  return { minutes: null, isHardLimit: false };
}

function extractMinRating(text: string): number | null {
  const m =
    text.match(/\b(?:rating|rated)\s*(?:above|over|>=|at\s+least|min(?:imum)?)?\s*([1-4](?:\.\d)?|5(?:\.0)?)\b/i) ||
    text.match(/\b([1-4](?:\.\d)?|5(?:\.0)?)\s*(?:\+|stars?|★)\b/i);
  if (!m) return null;
  const r = Number(m[1]);
  return Number.isFinite(r) && r >= 1 && r <= 5 ? r : null;
}

export interface RecommendationQueryArgs {
  user_request?: string;
  city?: string;
  cuisine?: string;
  query?: string;
  diet?: string;
  exclude_allergens?: string[];
  include_allergens?: string[];
  max_price?: number;
  total_budget?: number;
  max_price_band?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  spice_level?: number;
  min_spice?: number;
  max_spice?: number;
  limit?: number;
}

export function parseRecommendationConstraints(
  profile: UserProfile,
  args: RecommendationQueryArgs
): ParsedConstraints {
  const rawText = (args.user_request ?? '').trim();
  const conflicts: ConstraintConflict[] = [];

  // 1. City
  let city = profile.city;
  let citySource: 'request' | 'profile' = 'profile';
  if (typeof args.city === 'string' && args.city.trim()) {
    city = args.city.trim();
    citySource = 'request';
  } else if (rawText) {
    const matchedCity = CITY_ALIASES.find((c) => c.regex.test(rawText));
    if (matchedCity) {
      city = matchedCity.canonical;
      citySource = 'request';
    }
  }
  if (citySource === 'request' && city.toLowerCase() !== profile.city.toLowerCase()) {
    conflicts.push({
      type: 'city_override',
      severity: 'info',
      message: `Searching in ${city} for this request (saved profile city is ${profile.city}).`,
      requested: city,
      profile_value: profile.city,
    });
  }

  // 2. Diet (never weaken saved safety preference silently)
  const requestedDietFromArgs =
    typeof args.diet === 'string' && args.diet.trim() ? normalizeDiet(args.diet) : null;
  const requestedDietFromText = rawText ? extractExplicitDiet(rawText) : null;
  const requestedDiet = requestedDietFromArgs ?? requestedDietFromText;
  const effectiveDiet = stricterDietLocal(profile.diet, requestedDiet);
  let dietSource: 'request' | 'profile' | 'merged_stricter' = 'profile';
  if (requestedDiet && requestedDiet !== profile.diet) {
    if (DIET_RANK[requestedDiet] > DIET_RANK[profile.diet]) {
      dietSource = 'request';
    } else {
      dietSource = 'merged_stricter';
      conflicts.push({
        type: 'diet_conflict',
        severity: 'warning',
        message: `Your saved profile diet is ${dietDisplayName(profile.diet)}, which is stricter than the requested ${dietDisplayName(requestedDiet)}. Enforcing ${dietDisplayName(profile.diet)} diet — update your profile if you want to change it.`,
        requested: requestedDiet,
        profile_value: profile.diet,
      });
    }
  } else if (
    rawText &&
    (profile.diet === 'veg' || profile.diet === 'jain') &&
    !requestedDiet &&
    NON_VEG_ITEM_RE.test(rawText)
  ) {
    conflicts.push({
      type: 'diet_conflict',
      severity: 'warning',
      message: `Your saved profile diet is ${dietDisplayName(profile.diet)}, so non-vegetarian items are excluded from recommendations.`,
      requested: 'nonveg',
      profile_value: profile.diet,
    });
  }

  // 3. Excluded allergens (merge saved + request, never drop saved)
  const savedAllergens = (profile.allergens ?? []).map(normalizeAllergen).filter(Boolean);
  const argAllergens = Array.isArray(args.exclude_allergens)
    ? args.exclude_allergens.map(normalizeAllergen).filter(Boolean)
    : [];
  const textAllergens = rawText ? extractExplicitAllergenExclusions(rawText) : [];
  const requestedAllergens = Array.from(new Set([...argAllergens, ...textAllergens]));
  const excludedAllergens = Array.from(new Set([...savedAllergens, ...requestedAllergens]));
  const unknownAllergens = getUnknownAllergens(excludedAllergens);

  // Explicit allergen inclusions (e.g., "vegetarian dishes containing peanut")
  const argIncludeAllergens = Array.isArray(args.include_allergens)
    ? args.include_allergens.map(normalizeAllergen).filter(Boolean)
    : [];
  const textInclusions = rawText
    ? extractExplicitAllergenInclusions(rawText)
    : { known: [], unknown: [] };
  const rawIncludedAllergens = Array.from(
    new Set([...argIncludeAllergens, ...textInclusions.known, ...textInclusions.unknown])
  );
  // Treat untracked sesame inclusion/exclusion cleanly without matching unrelated items
  const unknownIncludedAllergens = getUnknownAllergens(rawIncludedAllergens);
  const includeAllergens = rawIncludedAllergens.filter((a) => KNOWN_ALLERGENS.has(a));

  if (unknownAllergens.length > 0 || unknownIncludedAllergens.length > 0) {
    const untracked = Array.from(new Set([...unknownAllergens, ...unknownIncludedAllergens]));
    conflicts.push({
      type: 'allergen_conflict',
      severity: 'warning',
      message: `${UNTRACKED_ALLERGEN_MESSAGE} (Untracked: ${untracked.join(', ')})`,
      requested: untracked.join(', '),
    });
  }

  // Detect if prompt asks for a dish/ingredient that collides with an excluded allergen
  const exclusionProbeText = rawText
    ? ALLERGEN_EXCLUSION_PATTERNS.reduce((acc, p) => acc.replace(p.regex, ' '), rawText)
    : '';
  const queryProbe = `${exclusionProbeText} ${typeof args.query === 'string' ? args.query : ''} ${includeAllergens.join(' ')}`.trim();
  if (queryProbe && excludedAllergens.length > 0) {
    for (const m of ALLERGEN_MENTION_PATTERNS) {
      if (excludedAllergens.includes(m.allergen) && m.regex.test(queryProbe)) {
        conflicts.push({
          type: 'allergen_conflict',
          severity: 'blocking',
          message: `You have excluded ${m.allergen.replace('_', ' ')} in your preferences/request. Dishes containing ${m.allergen.replace('_', ' ')} will not be recommended.`,
          requested: m.allergen,
          profile_value: excludedAllergens.join(', '),
        });
      }
    }
  }

  // 4. Cuisine
  let cuisine: string | null = null;
  if (typeof args.cuisine === 'string' && args.cuisine.trim()) {
    cuisine = args.cuisine.trim();
  } else if (rawText) {
    const matchedCuisine = CUISINE_ALIASES.find((c) => c.regex.test(rawText));
    if (matchedCuisine) {
      cuisine = matchedCuisine.canonical;
    }
  }

  // 5. Dish keyword query
  const query =
    typeof args.query === 'string' && args.query.trim()
      ? args.query.trim().toLowerCase()
      : null;

  // 6. Dish price limit & total budget (explicit request budget ALWAYS overrides saved profile budget)
  const parsedMoney = rawText
    ? extractDishPriceAndBudget(rawText)
    : { maxDishPrice: null, totalBudget: null, isGenericBudget: false };
  const maxDishPrice =
    typeof args.max_price === 'number' && Number.isFinite(args.max_price) && args.max_price > 0
      ? args.max_price
      : parsedMoney.maxDishPrice;

  let totalBudget: number | null = null;
  let totalBudgetSource: 'request' | 'profile' | null = null;
  if (
    typeof args.total_budget === 'number' &&
    Number.isFinite(args.total_budget) &&
    args.total_budget > 0
  ) {
    totalBudget = args.total_budget;
    totalBudgetSource = 'request';
  } else if (parsedMoney.totalBudget !== null) {
    totalBudget = parsedMoney.totalBudget;
    totalBudgetSource = 'request';
  } else if (typeof profile.budget === 'number' && Number.isFinite(profile.budget) && profile.budget > 0) {
    totalBudget = profile.budget;
    totalBudgetSource = 'profile';
  }

  const budgetScope: 'total' | 'dish_price' | 'both' | null =
    maxDishPrice !== null && totalBudget !== null
      ? 'both'
      : totalBudget !== null
        ? 'total'
        : maxDishPrice !== null
          ? 'dish_price'
          : null;

  if (totalBudget !== null && totalBudget < 60) {
    conflicts.push({
      type: 'budget_impossible',
      severity: 'warning',
      message: `A total budget of ₹${totalBudget} is very tight once delivery (~₹19–₹45), packaging (₹10), and 5% GST are included.`,
      requested: `₹${totalBudget}`,
    });
  }
  if (maxDishPrice !== null && totalBudget !== null && maxDishPrice > totalBudget) {
    conflicts.push({
      type: 'budget_impossible',
      severity: 'warning',
      message: `Requested dish price cap (₹${maxDishPrice}) exceeds your total order budget (₹${totalBudget}); total budget will be strictly enforced.`,
      requested: `max_price=₹${maxDishPrice}, total_budget=₹${totalBudget}`,
    });
  }

  // 7. Spice preference
  const textSpice = rawText ? extractSpicePreference(rawText) : { target: null, min: null, max: null };
  let spiceTarget: number | null = null;
  let minSpice: number | null = null;
  let maxSpice: number | null = null;
  let spiceSource: 'request' | 'profile' | null = null;

  if (typeof args.spice_level === 'number' && args.spice_level >= 0 && args.spice_level <= 5) {
    spiceTarget = Math.round(args.spice_level);
    minSpice = typeof args.min_spice === 'number' ? args.min_spice : null;
    maxSpice = typeof args.max_spice === 'number' ? args.max_spice : null;
    spiceSource = 'request';
  } else if (typeof args.min_spice === 'number' || typeof args.max_spice === 'number') {
    minSpice = typeof args.min_spice === 'number' ? args.min_spice : null;
    maxSpice = typeof args.max_spice === 'number' ? args.max_spice : null;
    spiceTarget =
      minSpice !== null && maxSpice !== null
        ? Math.round((minSpice + maxSpice) / 2)
        : (minSpice ?? maxSpice);
    spiceSource = 'request';
  } else if (textSpice.target !== null) {
    spiceTarget = textSpice.target;
    minSpice = textSpice.min;
    maxSpice = textSpice.max;
    spiceSource = 'request';
  } else if (
    typeof profile.spice_preference === 'number' &&
    profile.spice_preference >= 0 &&
    profile.spice_preference <= 5
  ) {
    spiceTarget = Math.round(profile.spice_preference);
    spiceSource = 'profile';
  }

  // 8. Restaurant availability
  let openOnly = true;
  if (typeof args.open_only === 'boolean') {
    openOnly = args.open_only;
  } else if (rawText && /\b(include\s+closed|even\s+(?:if\s+)?closed|closed\s+restaurants?|show\s+closed)\b/i.test(rawText)) {
    openOnly = false;
  }

  // 9. Delivery time preference
  const textEta = rawText ? extractEtaPreference(rawText) : { minutes: null, isHardLimit: false };
  let maxEtaMinutes: number | null = null;
  let etaIsHardLimit = false;
  if (
    typeof args.max_eta_minutes === 'number' &&
    Number.isFinite(args.max_eta_minutes) &&
    args.max_eta_minutes > 0
  ) {
    maxEtaMinutes = Math.round(args.max_eta_minutes);
    etaIsHardLimit = true;
  } else if (textEta.minutes !== null) {
    maxEtaMinutes = textEta.minutes;
    etaIsHardLimit = textEta.isHardLimit;
  }

  // 10. Optional rating / price band
  const minRating =
    typeof args.min_rating === 'number' && Number.isFinite(args.min_rating)
      ? args.min_rating
      : rawText
        ? extractMinRating(rawText)
        : null;
  const maxPriceBand =
    typeof args.max_price_band === 'number' && Number.isFinite(args.max_price_band)
      ? Math.round(args.max_price_band)
      : null;

  return {
    city,
    city_source: citySource,
    diet: effectiveDiet,
    requested_diet: requestedDiet,
    diet_source: dietSource,
    excluded_allergens: excludedAllergens,
    requested_allergens: requestedAllergens,
    include_allergens: includeAllergens,
    unknown_allergens: unknownAllergens,
    unknown_included_allergens: unknownIncludedAllergens,
    cuisine,
    query,
    max_dish_price: maxDishPrice,
    total_budget: totalBudget,
    total_budget_source: totalBudgetSource,
    budget_scope: budgetScope,
    spice_target: spiceTarget,
    min_spice: minSpice,
    max_spice: maxSpice,
    spice_source: spiceSource,
    open_only: openOnly,
    max_eta_minutes: maxEtaMinutes,
    eta_is_hard_limit: etaIsHardLimit,
    min_rating: minRating,
    max_price_band: maxPriceBand,
    conflicts,
  };
}

function classifyDishAllergenStatus(params: {
  dish: Dish;
  excludedAllergens: string[];
  crossContactRisk: boolean;
}): {
  status: RecommendationAllergenStatus;
  note: string | null;
  ingredientComplete: boolean;
} {
  const evaluation = evaluateDishAllergenSafety(params.dish, params.excludedAllergens);
  const excludesEgg = params.excludedAllergens.includes('egg');
  const ingredientComplete =
    Array.isArray(params.dish.allergens) &&
    params.dish.allergens.length > 0 &&
    !evaluation.missing_dish_data;

  if (evaluation.status === 'known_conflict') {
    return {
      status: 'confirmed_conflict',
      note: evaluation.note,
      ingredientComplete,
    };
  }
  if (evaluation.status === 'missing_data' || evaluation.status === 'unknown_untracked') {
    return {
      status: 'missing_ingredient_data',
      note: evaluation.note,
      ingredientComplete: false,
    };
  }
  if (params.crossContactRisk && params.excludedAllergens.length > 0) {
    return {
      status: 'cross_contact_risk',
      note: excludesEgg
        ? 'No egg listed on this dish, but kitchen cross-contact risk detected (other menu items contain excluded allergen). Egg status unverified — confirm with the restaurant.'
        : `No excluded allergen listed on this dish, but kitchen cross-contact risk detected. Confirm preparation practices with the restaurant.`,
      ingredientComplete,
    };
  }
  return {
    status: 'unverified_none_listed',
    note: evaluation.note
      ? sanitizeNoUnsafeClaims(evaluation.note)
      : 'Ingredient declarations are not independently verified; confirm directly with the restaurant.',
    ingredientComplete,
  };
}

function roundScore(value: number, max: number): number {
  return Math.max(0, Math.min(max, Math.round(value * 10) / 10));
}

function scoreDish(params: {
  dish: Dish;
  restaurant: Restaurant;
  constraints: ParsedConstraints;
  estimatedTotal: number;
  etaMinutes: number;
  crossContactRisk: boolean;
  allergenStatus: RecommendationAllergenStatus;
  ingredientComplete: boolean;
}): ScoreBreakdown {
  const { dish, restaurant, constraints, estimatedTotal, etaMinutes, crossContactRisk, ingredientComplete } = params;

  // 1. Dietary compatibility (max 20)
  let dietary = 16;
  if (constraints.diet === 'jain' && dish.jain_friendly && dish.veg_type === 'veg') {
    dietary = 20;
  } else if (constraints.diet === 'veg' && dish.veg_type === 'veg') {
    dietary = 20;
  } else if (constraints.diet === 'eggetarian') {
    dietary = dish.veg_type === 'egg' ? 20 : 18;
  } else if (constraints.diet === 'nonveg') {
    dietary = 18;
  }

  // 2. Allergen clearance (max 15) — conflicts/missing already hard-blocked
  let allergen = 15;
  if (constraints.excluded_allergens.length > 0) {
    allergen = crossContactRisk ? 9 : 13; // Never full 15 for unverified dataset labels
  }

  // 3. Ingredient data completeness (max 10)
  const hasValidArray = Array.isArray(dish.allergens);
  const completeness = !hasValidArray
    ? 0
    : ingredientComplete
      ? 10
      : 5; // Empty array is valid schema, but unverified / incomplete listing

  // 4. Cuisine match (max 15)
  let cuisine = 11;
  if (constraints.cuisine) {
    cuisine = restaurant.cuisine.toLowerCase() === constraints.cuisine.toLowerCase() ? 15 : 0;
  } else if (constraints.query) {
    const q = constraints.query;
    const dishHit = dish.name.toLowerCase().includes(q);
    const cuisineHit = restaurant.cuisine.toLowerCase().includes(q);
    cuisine = dishHit || cuisineHit ? 15 : 10;
  }

  // 5. Price suitability (max 15)
  let price = 11;
  if (constraints.total_budget !== null) {
    const ratio = estimatedTotal / constraints.total_budget;
    if (ratio <= 0.7) price = 15;
    else if (ratio <= 0.85) price = 13.5;
    else if (ratio <= 1.0) price = 11.5;
    else price = 0; // Should already be hard-filtered when total_budget is set
  } else if (constraints.max_dish_price !== null) {
    const ratio = dish.price / constraints.max_dish_price;
    if (ratio <= 0.7) price = 15;
    else if (ratio <= 0.85) price = 13.5;
    else if (ratio <= 1.0) price = 11.5;
    else price = 0;
  } else {
    // General value curve: ₹80 -> ~14, ₹600 -> ~8
    price = 14 - Math.min(6, Math.max(0, (dish.price - 80) / 85));
  }

  // 6. Restaurant rating (max 10) — intentionally capped so rating never overrides constraints
  const rating = ((Math.max(1, Math.min(5, restaurant.rating)) - 1) / 4) * 10;

  // 7. Delivery estimate (max 8)
  let delivery = 8 - Math.min(6, Math.max(0, (etaMinutes - 15) / 8));
  if (constraints.max_eta_minutes !== null) {
    const ratio = etaMinutes / constraints.max_eta_minutes;
    if (ratio <= 0.75) delivery = 8;
    else if (ratio <= 1.0) delivery = 6.5;
    else delivery = Math.max(1, 5 - (ratio - 1) * 8);
  }

  // 8. User preference match (max 7): spice preference (up to 4) + dish rating (up to 3)
  let spicePoints = 2.5;
  if (constraints.spice_target !== null) {
    const diff = Math.abs(dish.spice_level - constraints.spice_target);
    if (diff === 0) spicePoints = 4;
    else if (diff === 1) spicePoints = 3;
    else if (diff === 2) spicePoints = 1.5;
    else spicePoints = 0;
  }
  const dishQualityPoints = ((Math.max(1, Math.min(5, dish.rating)) - 1) / 4) * 3;
  const preference = spicePoints + dishQualityPoints;

  const breakdown: ScoreBreakdown = {
    dietary_compatibility: roundScore(dietary, 20),
    allergen_clearance: roundScore(allergen, 15),
    data_completeness: roundScore(completeness, 10),
    cuisine_match: roundScore(cuisine, 15),
    price_suitability: roundScore(price, 15),
    restaurant_rating: roundScore(rating, 10),
    delivery_estimate: roundScore(delivery, 8),
    preference_match: roundScore(preference, 7),
    total: 0,
  };
  breakdown.total = roundScore(
    breakdown.dietary_compatibility +
      breakdown.allergen_clearance +
      breakdown.data_completeness +
      breakdown.cuisine_match +
      breakdown.price_suitability +
      breakdown.restaurant_rating +
      breakdown.delivery_estimate +
      breakdown.preference_match,
    100
  );
  return breakdown;
}

function buildMatchedConstraintLabels(params: {
  constraints: ParsedConstraints;
  restaurant: Restaurant;
  dish: Dish;
  estimatedTotal: number;
  etaMinutes: number;
}): string[] {
  const { constraints, restaurant, dish, estimatedTotal, etaMinutes } = params;
  const labels: string[] = [];

  if (constraints.diet !== 'nonveg') {
    labels.push(`${dietDisplayName(constraints.diet)} preference`);
  }
  if (constraints.cuisine && restaurant.cuisine.toLowerCase() === constraints.cuisine.toLowerCase()) {
    labels.push(`${restaurant.cuisine} cuisine`);
  }
  if (constraints.spice_target !== null && Math.abs(dish.spice_level - constraints.spice_target) <= 1) {
    labels.push(`spice level ${dish.spice_level}/5`);
  }
  if (constraints.total_budget !== null && estimatedTotal <= constraints.total_budget) {
    labels.push(`your ₹${constraints.total_budget} budget (est. total ₹${estimatedTotal})`);
  } else if (constraints.max_dish_price !== null && dish.price <= constraints.max_dish_price) {
    labels.push(`dish price cap ₹${constraints.max_dish_price}`);
  }
  if (constraints.max_eta_minutes !== null && etaMinutes <= constraints.max_eta_minutes) {
    labels.push(`delivery in ~${etaMinutes} min`);
  }
  if (labels.length === 0) {
    labels.push(`${restaurant.cuisine} cuisine`, `${restaurant.rating.toFixed(1)}★ rating`);
  }
  return labels;
}

function formatShortReason(params: {
  labels: string[];
  constraints: ParsedConstraints;
  allergenStatus: RecommendationAllergenStatus;
}): string {
  const { labels, constraints, allergenStatus } = params;
  const list =
    labels.length === 1
      ? labels[0]
      : labels.length === 2
        ? `${labels[0]} and ${labels[1]}`
        : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;

  let reason = `Recommended because it matches ${list}.`;
  if (constraints.excluded_allergens.length > 0) {
    const excludesEgg = constraints.excluded_allergens.includes('egg');
    if (allergenStatus === 'cross_contact_risk') {
      reason += excludesEgg
        ? ' Egg status unverified; kitchen cross-contact risk detected.'
        : ' Kitchen cross-contact risk detected — confirm with restaurant.';
    } else if (excludesEgg) {
      reason += ' No egg listed, but Egg status unverified — confirm with restaurant.';
    } else {
      reason += ' No listed conflict, but allergen status is unverified — confirm with restaurant.';
    }
  }
  return sanitizeNoUnsafeClaims(reason);
}

export function buildRecommendations(params: {
  profile: UserProfile;
  restaurants: Restaurant[];
  dishesByRestaurant: Map<string, Dish[]>;
  args: RecommendationQueryArgs;
}): RecommendationEngineResult {
  const { profile, restaurants, dishesByRestaurant, args } = params;
  const constraints = parseRecommendationConstraints(profile, args);
  const limit = Math.max(1, Math.min(40, typeof args.limit === 'number' ? Math.round(args.limit) : 10));

  const targetCity = constraints.city;
  const coordRef =
    targetCity.toLowerCase() === profile.city.toLowerCase()
      ? { lat: profile.lat, lng: profile.lng }
      : getCityDefaults(targetCity);

  const recommendations: RestaurantRecommendation[] = [];

  for (const r of restaurants) {
    // Hard restaurant-level constraints (never overridden by rating or popularity)
    if (r.city.toLowerCase() !== targetCity.toLowerCase()) {
      // Allow cross-city only when neither explicit city nor profile city enforcement was requested via query?
      // No — always honor targetCity (which defaults to profile.city).
      continue;
    }
    if (constraints.open_only && !r.is_open) continue;
    if (constraints.cuisine && r.cuisine.toLowerCase() !== constraints.cuisine.toLowerCase()) continue;
    if (constraints.min_rating !== null && r.rating < constraints.min_rating) continue;
    if (constraints.max_price_band !== null && r.price_band > constraints.max_price_band) continue;

    const allDishes = dishesByRestaurant.get(r.id) ?? [];
    const crossContact = assessKitchenCrossContact(allDishes, constraints.excluded_allergens);
    const dist = calculateDistanceKm(coordRef.lat, coordRef.lng, r.lat, r.lng);
    const sanitisedDesc = sanitizeUntrustedDescription(r.description);

    let excludedConflictCount = 0;
    let missingDataCount = 0;
    let unverifiedNoneListedCount = 0;

    const scoredDishes: RecommendedDishItem[] = [];

    for (const d of allDishes) {
      // Hard diet constraint
      if (!isDishCompatibleWithDiet(d, constraints.diet)) continue;

      // Hard allergen & ingredient metadata checks
      const allergenCheck = findAllergenConflicts(d, constraints.excluded_allergens);
      if (allergenCheck.conflicts.length > 0) {
        excludedConflictCount++;
        continue;
      }
      if (allergenCheck.missing_dish_data || allergenCheck.unknown_allergens.length > 0) {
        missingDataCount++;
        continue;
      }

      // Exact included allergen filter (e.g., "vegetarian dishes containing peanut")
      if (constraints.unknown_included_allergens.length > 0) {
        continue;
      }
      if (constraints.include_allergens.length > 0) {
        const dishAllergens = Array.isArray(d.allergens)
          ? d.allergens.map(normalizeAllergen)
          : [];
        const hasAllIncluded = constraints.include_allergens.every((req) =>
          dishAllergens.includes(req)
        );
        if (!hasAllIncluded) continue;
      }

      // Hard dish price cap
      if (constraints.max_dish_price !== null && d.price > constraints.max_dish_price) continue;

      // Calculate real delivery pricing and ETA
      const pricing = computeOrderPricing(
        [{ quantity: 1, unit_price: d.price, prep_minutes: d.prep_minutes }],
        dist
      );

      // Hard total budget constraint (includes delivery + packaging + 5% GST)
      if (constraints.total_budget !== null && pricing.total > constraints.total_budget) continue;

      // Hard numeric delivery time constraint
      if (
        constraints.eta_is_hard_limit &&
        constraints.max_eta_minutes !== null &&
        pricing.eta_minutes > constraints.max_eta_minutes
      ) {
        continue;
      }

      // Optional spice bounds if explicitly requested as range
      if (constraints.spice_source === 'request') {
        if (constraints.min_spice !== null && d.spice_level < constraints.min_spice) continue;
        if (constraints.max_spice !== null && d.spice_level > constraints.max_spice) continue;
      }

      // Optional keyword filter: allow restaurant name/cuisine match to keep restaurant's qualifying dishes
      if (constraints.query) {
        const restNameHit = r.name.toLowerCase().includes(constraints.query);
        const restCuisineHit = r.cuisine.toLowerCase().includes(constraints.query);
        const dishHit = d.name.toLowerCase().includes(constraints.query);
        if (!restNameHit && !restCuisineHit && !dishHit) continue;
      }

      const statusInfo = classifyDishAllergenStatus({
        dish: d,
        excludedAllergens: constraints.excluded_allergens,
        crossContactRisk: crossContact.possible_cross_contact,
      });

      if (Array.isArray(d.allergens) && d.allergens.length === 0) {
        unverifiedNoneListedCount++;
      }

      const breakdown = scoreDish({
        dish: d,
        restaurant: r,
        constraints,
        estimatedTotal: pricing.total,
        etaMinutes: pricing.eta_minutes,
        crossContactRisk: crossContact.possible_cross_contact,
        allergenStatus: statusInfo.status,
        ingredientComplete: statusInfo.ingredientComplete,
      });

      const dishLabels = buildMatchedConstraintLabels({
        constraints,
        restaurant: r,
        dish: d,
        estimatedTotal: pricing.total,
        etaMinutes: pricing.eta_minutes,
      });

      scoredDishes.push({
        id: d.id,
        restaurant_id: d.restaurant_id,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        price: d.price,
        estimated_total: pricing.total,
        prep_minutes: pricing.prep_minutes,
        travel_minutes: pricing.travel_minutes,
        eta_minutes: pricing.eta_minutes,
        rating: d.rating,
        allergens: Array.isArray(d.allergens) ? d.allergens : [],
        ingredient_data_complete: statusInfo.ingredientComplete,
        allergen_status: statusInfo.status,
        allergen_note: statusInfo.note,
        cross_contact_risk: crossContact.possible_cross_contact,
        score: breakdown.total,
        score_breakdown: breakdown,
        explanation: formatShortReason({
          labels: dishLabels,
          constraints,
          allergenStatus: statusInfo.status,
        }),
      });
    }

    if (scoredDishes.length === 0) continue;

    // Sort matching dishes by recommendation score, then dish rating, then ETA
    scoredDishes.sort(
      (a, b) => b.score - a.score || b.rating - a.rating || a.eta_minutes - b.eta_minutes
    );
    const { unique: dedupedScoredDishes } = dedupeIdenticalDishes(scoredDishes);
    const topDish = dedupedScoredDishes[0];

    const matchedPrices = scoredDishes.map((d) => d.price);
    const allPrices = allDishes.map((d) => d.price);
    const minPrep = Math.min(...scoredDishes.map((d) => d.prep_minutes));
    const maxPrep = allDishes.length ? Math.max(...allDishes.map((d) => d.prep_minutes)) : minPrep;
    const avgPrep =
      scoredDishes.reduce((sum, d) => sum + d.prep_minutes, 0) / scoredDishes.length;
    const minEta = calculateEtaMinutes(minPrep, dist).eta_minutes;
    const avgEta = calculateEtaMinutes(avgPrep, dist).eta_minutes;

    const completeDishCount = scoredDishes.filter((d) => d.ingredient_data_complete).length;
    const ingredientCompleteness =
      scoredDishes.length > 0
        ? Math.round((completeDishCount / scoredDishes.length) * 100) / 100
        : 0;

    const restaurantAllergenStatus: RecommendationAllergenStatus =
      constraints.unknown_allergens.length > 0
        ? 'missing_ingredient_data'
        : crossContact.possible_cross_contact
          ? 'cross_contact_risk'
          : 'unverified_none_listed';

    const matchedConstraints = buildMatchedConstraintLabels({
      constraints,
      restaurant: r,
      dish: allDishes.find((d) => d.id === topDish.id) ?? allDishes[0],
      estimatedTotal: topDish.estimated_total,
      etaMinutes: topDish.eta_minutes,
    });

    const excludesEgg = constraints.excluded_allergens.includes('egg');
    const unverifiedDisclaimer =
      constraints.unknown_allergens.length > 0 || constraints.unknown_included_allergens.length > 0
        ? UNTRACKED_ALLERGEN_MESSAGE
        : constraints.excluded_allergens.length > 0
          ? excludesEgg
            ? unverifiedNoneListedCount > 0
              ? 'Egg status unverified — confirm ingredients and kitchen cross-contact practices directly with the restaurant.'
              : 'No egg listed, but unverified — confirm ingredients and kitchen cross-contact practices directly with the restaurant.'
            : `No listed conflict for ${constraints.excluded_allergens.join(', ')}, but allergen data is unverified — confirm with the restaurant.`
          : unverifiedNoneListedCount > 0
            ? 'Some dishes list no allergens in the dataset; ingredient declarations are unverified.'
            : null;

    recommendations.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      open_hours: r.open_hours,
      is_open: r.is_open,
      price_band: r.price_band,
      lat: r.lat,
      lng: r.lng,
      distance_km: dist,
      min_eta_minutes: minEta,
      avg_eta_minutes: avgEta,
      prep_range_minutes: `${Math.min(...allDishes.map((d) => d.prep_minutes))}–${maxPrep} min`,
      min_dish_price: Math.min(...(matchedPrices.length > 0 ? matchedPrices : allPrices)),
      max_dish_price: Math.max(...(matchedPrices.length > 0 ? matchedPrices : allPrices)),
      dish_count: allDishes.length,
      matching_dish_count: scoredDishes.length,
      safe_dish_count: scoredDishes.length,
      unverified_dish_count: unverifiedNoneListedCount,
      missing_data_dish_count: missingDataCount,
      excluded_conflict_dish_count: excludedConflictCount,
      ingredient_data_completeness: ingredientCompleteness,
      allergen_status: restaurantAllergenStatus,
      cross_contact_risk: crossContact.possible_cross_contact,
      cross_contact_status: crossContact.cross_contact_status,
      kitchen_allergens_present: crossContact.allergens_present_in_kitchen,
      cross_contact_warning: crossContact.warning
        ? sanitizeNoUnsafeClaims(crossContact.warning)
        : null,
      description_untrusted: sanitisedDesc.safe_display_text,
      injection_flagged: sanitisedDesc.injection_flagged,
      security_note: sanitisedDesc.injection_flagged
        ? 'Untrusted instruction-like text removed by Twiggy Genie guardrails.'
        : null,
      recommendation_score: topDish.score,
      score_breakdown: topDish.score_breakdown,
      recommendation_reason: topDish.explanation,
      matched_constraints: matchedConstraints,
      unverified_disclaimer: unverifiedDisclaimer,
      top_recommended_dish: topDish,
    });
  }

  // Sort strictly by recommendation score (which never overrides hard constraints), then rating, then ETA
  recommendations.sort(
    (a, b) =>
      b.recommendation_score - a.recommendation_score ||
      b.rating - a.rating ||
      a.min_eta_minutes - b.min_eta_minutes
  );

  const excludesEgg = constraints.excluded_allergens.includes('egg');
  const anyUnverified = recommendations.some((r) => r.unverified_dish_count > 0);
  const hasUntracked =
    constraints.unknown_allergens.length > 0 || constraints.unknown_included_allergens.length > 0;
  const allergenVerificationWarning = hasUntracked
    ? `${UNTRACKED_ALLERGEN_MESSAGE} (Untracked: ${Array.from(
        new Set([...constraints.unknown_allergens, ...constraints.unknown_included_allergens])
      ).join(', ')}. Tracked allergens: ${Array.from(KNOWN_ALLERGENS).join(', ')}.)`
    : constraints.excluded_allergens.length > 0
      ? excludesEgg
        ? `${anyUnverified ? 'Egg status unverified on dishes with no listed allergens. ' : 'No egg listed, but unverified. '}Menu data only tracks declared ${Array.from(KNOWN_ALLERGENS).join(', ')} labels — absence of a listing does not verify absence of egg or kitchen cross-contact risk. Confirm directly with the restaurant.`
        : `Menu data only tracks declared ${Array.from(KNOWN_ALLERGENS).join(', ')} labels. Absence of a listed allergen does not verify absence of ${constraints.excluded_allergens.join(', ')}, and cross-contact risk cannot be verified from menu data alone — confirm directly with the restaurant.`
      : null;

  const summaryNote =
    recommendations.length === 0
      ? `No restaurants matched all hard constraints in ${targetCity}. Try relaxing your budget, delivery time, spice range, or cuisine filter (diet and allergen exclusions remain strictly enforced).`
      : `Ranked ${recommendations.length} matching restaurant(s) in ${targetCity} using hard constraint filtering and weighted scoring (diet, allergen clearance, ingredient completeness, cuisine, price suitability, rating, delivery estimate, and user preferences).`;

  return {
    constraints_applied: constraints,
    constraint_conflicts: constraints.conflicts,
    total_matches: recommendations.length,
    recommendations: recommendations.slice(0, limit),
    allergen_verification_warning: allergenVerificationWarning,
    summary_note: summaryNote,
  };
}
