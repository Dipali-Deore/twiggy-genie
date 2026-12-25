export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type Allergen =
  | 'dairy'
  | 'gluten'
  | 'soy'
  | 'peanut'
  | 'tree_nut'
  | 'egg'
  | 'shellfish';

export type AllergenVerificationStatus =
  | 'listed_no_conflict'
  | 'unverified_none_listed'
  | 'known_conflict'
  | 'unknown_untracked'
  | 'missing_data';

export const ALL_ALLERGENS: Allergen[] = [
  'dairy',
  'gluten',
  'soy',
  'peanut',
  'tree_nut',
  'egg',
  'shellfish',
];

export const ALL_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Pune',
  'Chennai',
] as const;

export type CityName = (typeof ALL_CITIES)[number];

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type OrderDisplayStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  injection_flagged: boolean;
  injection_reasons: string[];
  created_at: string;
  updated_at: string;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  is_eval_user: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserProfile {
  user_id: string;
  diet: DietType;
  allergens: string[];
  city: string;
  default_address: string;
  lat: number;
  lng: number;
  budget: number | null;
  spice_preference: number | null;
  created_at: string;
  updated_at: string;
}

export interface Cart {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CartItem {
  id: string;
  cart_id: string;
  dish_id: string;
  quantity: number;
  unit_price: number;
  created_at: string;
  updated_at: string;
}

export type BudgetStatus = 'no_budget_set' | 'within_budget' | 'exceeds_budget';

export interface BudgetAlternative {
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  dish_id: string;
  dish_name: string;
  dish_price: number;
  estimated_final_total: number;
  savings_vs_current: number;
  within_budget: boolean;
  same_restaurant: boolean;
  eta_minutes: number;
  rating: number;
  allergen_status: AllergenVerificationStatus;
}

export interface OrderPricing {
  subtotal: number;
  discount_amount?: number;
  discount_label?: string | null;
  taxable_amount?: number;
  delivery_fee: number;
  free_delivery_threshold?: number;
  packaging_fee: number;
  gst_rate?: number;
  taxes: number;
  total: number;
  currency: 'INR';
  distance_km: number;
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
}

export interface OrderConfirmation {
  id: string;
  user_id: string;
  cart_id: string;
  restaurant_id: string;
  cart_hash: string;
  pricing: OrderPricing;
  delivery_address: string;
  requires_high_value_confirm: boolean;
  high_value_reason: string | null;
  requires_budget_confirm: boolean;
  budget_warning: string | null;
  expires_at: string;
  used_at: string | null;
  invalidated_at: string | null;
  created_at: string;
}

export interface OrderTimelineEvent {
  status: OrderDisplayStatus;
  timestamp: string;
  note: string;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: OrderStatus;
  delivery_address: string;
  delivery_lat: number;
  delivery_lng: number;
  subtotal: number;
  delivery_fee: number;
  packaging_fee: number;
  taxes: number;
  total: number;
  distance_km: number;
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
  high_value_confirmed: boolean;
  budget_confirmed: boolean;
  notes: string;
  timeline: OrderTimelineEvent[];
  cancelled_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  dish_id: string;
  dish_name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface ToolTraceEntry {
  id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  result_summary: string;
  result?: unknown;
  ok: boolean;
  duration_ms: number;
  timestamp: string;
}

export interface ChatRestaurantCard {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  min_dish_price: number;
  max_dish_price: number;
  min_eta_minutes: number;
  avg_eta_minutes: number;
  is_open: boolean;
  open_hours: string;
  safe_dish_count?: number;
  unverified_dish_count?: number;
  missing_data_dish_count?: number;
  ingredient_data_completeness?: number;
  allergen_status?:
    | 'confirmed_conflict'
    | 'unverified_none_listed'
    | 'cross_contact_risk'
    | 'missing_ingredient_data';
  cross_contact_risk?: boolean;
  cross_contact_status?: 'none_excluded' | 'risk_detected' | 'unverified';
  cross_contact_warning?: string | null;
  recommendation_score?: number;
  recommendation_reason?: string;
  matched_constraints?: string[];
  unverified_disclaimer?: string | null;
  top_recommended_dish?: {
    id: string;
    name: string;
    price: number;
    estimated_total: number;
    spice_level: number;
    veg_type: 'veg' | 'egg' | 'nonveg';
    eta_minutes: number;
    allergens?: string[];
    allergen_status:
      | 'confirmed_conflict'
      | 'unverified_none_listed'
      | 'cross_contact_risk'
      | 'missing_ingredient_data';
    explanation: string;
  } | null;
  injection_flagged?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  tool_trace?: ToolTraceEntry[];
  preview_card?: OrderPreviewPayload | null;
  restaurants?: ChatRestaurantCard[];
  other_recommendations?: ChatRestaurantCard[];
  total_restaurant_matches?: number;
  constraint_conflicts?: Array<{
    type: string;
    message: string;
    severity: 'blocking' | 'warning' | 'info';
  }>;
  created_at: string;
}

export interface ChatSession {
  id: string;
  user_id: string;
  last_interaction_id: string | null;
  messages: ChatMessage[];
  created_at: string;
  updated_at: string;
}

export interface OrderPreviewPayload {
  confirmation_id: string;
  expires_at: string;
  server_now?: string;
  expires_in_seconds?: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  };
  items: Array<{
    dish_id: string;
    name: string;
    veg_type: string;
    jain_friendly: boolean;
    allergens: string[];
    allergen_status?: AllergenVerificationStatus;
    allergen_note?: string | null;
    possible_cross_contact?: boolean;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  pricing: OrderPricing;
  delivery_address: string;
  diet_checked: DietType;
  allergens_checked: string[];
  allergen_verification_warning?: string | null;
  cross_contact_status?: 'none_excluded' | 'risk_detected' | 'unverified';
  cross_contact_warning?: string | null;
  user_budget?: number | null;
  within_budget?: boolean | null;
  budget_delta?: number | null;
  budget_status?: BudgetStatus;
  budget_label?: string;
  budget_difference_inr?: number | null;
  cheaper_alternatives?: BudgetAlternative[];
  requires_high_value_confirm: boolean;
  high_value_reason: string | null;
  requires_budget_confirm: boolean;
  budget_warning: string | null;
  prompt_injection_blocked: boolean;
  idempotent_reuse?: boolean;
}

export interface DatabaseState {
  version: number;
  seeded_at: string | null;
  users: User[];
  user_profiles: UserProfile[];
  restaurants: Restaurant[];
  dishes: Dish[];
  carts: Cart[];
  cart_items: CartItem[];
  orders: Order[];
  order_items: OrderItem[];
  order_confirmations: OrderConfirmation[];
  chat_sessions: ChatSession[];
  revoked_tokens: string[];
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  is_eval_user: boolean;
  is_admin: boolean;
  created_at: string;
  profile: UserProfile;
}
