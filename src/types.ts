export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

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

export type ViewRoute =
  | 'home'
  | 'auth'
  | 'dashboard'
  | 'discover'
  | 'restaurant'
  | 'chat'
  | 'confirm'
  | 'orders'
  | 'profile'
  | 'admin';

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
}

export interface User {
  id: string;
  email: string;
  name: string;
  is_eval_user: boolean;
  is_admin?: boolean;
  created_at: string;
  profile: UserProfile;
}

export type AllergenVerificationStatus =
  | 'listed_no_conflict'
  | 'unverified_none_listed'
  | 'known_conflict'
  | 'unknown_untracked'
  | 'missing_data';

export type CrossContactStatus = 'none_excluded' | 'risk_detected' | 'unverified';

export interface RestaurantSummary {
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
  safe_dish_count?: number;
  unverified_dish_count?: number;
  cross_contact_risk?: boolean;
  cross_contact_status?: CrossContactStatus;
  cross_contact_warning?: string | null;
  description_untrusted: string;
  injection_flagged: boolean;
  security_note: string | null;
}

export interface MenuDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  allergen_status?: AllergenVerificationStatus;
  allergen_verification_note?: string | null;
  possible_cross_contact?: boolean;
  cross_contact_warning?: string | null;
  price: number;
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
  rating: number;
  safe_to_order: boolean;
  rejection_reasons: string[];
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

export interface Pricing {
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

export interface CartItemView {
  cart_item_id: string;
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  allergen_status?: AllergenVerificationStatus;
  allergen_note?: string | null;
  possible_cross_contact?: boolean;
  prep_minutes: number;
  quantity: number;
  unit_price: number;
  line_total: number;
  diet_ok: boolean;
  allergen_conflicts: string[];
}

export interface CartView {
  cart_id: string | null;
  restaurant: RestaurantSummary | null;
  items: CartItemView[];
  item_count: number;
  pricing: Pricing;
  delivery_address: string;
  diet_checked: DietType;
  allergens_checked: string[];
  all_items_safe: boolean;
  validation_issues: string[];
  allergen_verification_warning?: string | null;
  cross_contact_status?: CrossContactStatus;
  cross_contact_warning?: string | null;
  user_budget?: number | null;
  within_budget?: boolean | null;
  budget_delta?: number | null;
  budget_status?: BudgetStatus;
  budget_label?: string;
  budget_difference_inr?: number | null;
  cheaper_alternatives?: BudgetAlternative[];
  requires_high_value_confirm: boolean;
  active_confirmation_id: string | null;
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
  pricing: Pricing;
  delivery_address: string;
  diet_checked: DietType;
  allergens_checked: string[];
  allergen_verification_warning?: string | null;
  cross_contact_status?: CrossContactStatus;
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
  requires_budget_confirm?: boolean;
  budget_warning: string | null;
  prompt_injection_blocked: boolean;
  idempotent_reuse?: boolean;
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

export interface OrderTimelineEvent {
  status: OrderDisplayStatus;
  timestamp: string;
  note: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: OrderStatus;
  display_status?: OrderDisplayStatus;
  display_status_label?: string;
  tracking_mode?: 'simulated';
  tracking_source?: string;
  data_source?: 'postgres' | 'json';
  gps_tracking_available?: boolean;
  eta_supported?: boolean;
  estimated_delivery_at?: string | null;
  cancellation_policy?: string;
  allowed_next_stages?: OrderDisplayStatus[];
  delivery_address: string;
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
  notes: string;
  timeline: OrderTimelineEvent[];
  cancelled_reason: string | null;
  created_at: string;
  updated_at: string;
  items: OrderItem[];
  can_cancel: boolean;
}

export interface ToolTraceEntry {
  id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  result_summary: string;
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
  cross_contact_status?: CrossContactStatus;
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
  total_restaurant_matches?: number;
  constraint_conflicts?: Array<{
    type: string;
    message: string;
    severity: 'blocking' | 'warning' | 'info';
  }>;
  created_at: string;
}

export interface DatasetStats {
  restaurants: number;
  open_restaurants: number;
  closed_restaurants: number;
  injection_flagged_restaurants: number;
  dishes: number;
  cities: string[];
  cuisines: string[];
}

export interface AdminAnalyticsReport {
  data_source: 'postgres' | 'json';
  window_days: number | null;
  exclude_eval_users?: boolean;
  eval_orders_count?: number;
  generated_at: string;
  summary: {
    total_orders: number;
    active_orders: number;
    completed_orders: number;
    cancelled_orders: number;
    average_order_value: number | null;
    completed_revenue: number;
    gross_non_cancelled_revenue: number;
    cancellation_rate_pct: number | null;
  };
  popular_dishes: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_name: string;
    units_sold: number;
    order_count: number;
    revenue: number;
  }>;
  popular_restaurants: Array<{
    restaurant_id: string;
    restaurant_name: string;
    cuisine: string;
    city: string;
    order_count: number;
    completed_orders: number;
    revenue: number;
  }>;
  order_trends: Array<{
    date: string;
    total_orders: number;
    completed_orders: number;
    cancelled_orders: number;
    completed_revenue: number;
  }>;
  cuisine_preferences: Array<{
    cuisine: string;
    order_count: number;
    completed_orders: number;
    revenue: number;
    share_pct: number;
  }>;
  privacy_note: string;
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
  categories: Array<{
    id: string;
    label: string;
    total: number;
    passed: number;
    failed: number;
    pass_rate_pct: number;
  }>;
  cases: Array<{
    id: string;
    category: string;
    category_label: string;
    name: string;
    passed: boolean;
    detail: string;
    duration_ms: number;
  }>;
}
