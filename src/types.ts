export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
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
  | 'profile';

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

export interface Pricing {
  subtotal: number;
  delivery_fee: number;
  packaging_fee: number;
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
  status: OrderStatus;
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
  cross_contact_risk?: boolean;
  cross_contact_status?: CrossContactStatus;
  cross_contact_warning?: string | null;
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
