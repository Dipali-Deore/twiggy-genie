import { detectPromptInjection } from './guardrails.ts';
import type { ChatMessage, OrderConfirmation, UserProfile } from './types.ts';

export type ConversationalIntent =
  | 'read_only'
  | 'ambiguous_short_reply'
  | 'ambiguous_request'
  | 'change_mind'
  | 'correction_less_spicy'
  | 'correction_more_spicy'
  | 'correction_cheaper'
  | 'correction_another_cuisine'
  | 'correction_remove_previous'
  | 'explicit_add'
  | 'explicit_preview'
  | 'explicit_order_confirm'
  | 'explicit_cancel'
  | 'general';

export interface ConversationContext {
  active_restaurant: { id: string; name: string; cuisine: string } | null;
  selected_dish: {
    id: string;
    name: string;
    price: number;
    spice_level: number;
    restaurant_id: string;
  } | null;
  last_cuisine: string | null;
  excluded_cuisines: string[];
  last_max_price: number | null;
  last_spice_level: number | null;
  last_dish_added: { dish_id: string; name: string; quantity: number } | null;
  active_confirmation: { id: string; total: number; expires_at: string } | null;
  cart_summary: {
    item_count: number;
    subtotal: number;
    total: number;
    restaurant_name: string | null;
    items: Array<{ dish_id: string; name: string; quantity: number }>;
  };
}

export interface CartSnapshotLike {
  item_count: number;
  restaurant: { id: string; name: string; cuisine: string } | null;
  items: Array<{ dish_id: string; name: string; quantity: number; unit_price: number; spice_level: number }>;
  pricing: { subtotal: number; total: number };
}

const SHORT_AFFIRMATIVE_RE =
  /^(yes|yeah|yep|yup|ya|ok|okay|k|sure|fine|alright|go ahead|go for it|do it|proceed|confirm|confirm it|yes please|sounds good|looks good|place it|done)[!.?,\s]*$/i;

const CONFIRMATION_ID_RE = /\b(CNF-[A-F0-9]{4,})\b/i;

const EXPLICIT_CONFIRM_PHRASE_RE =
  /\b(place\s+(the|my|this)\s+order|confirm\s+(and\s+place|the\s+order|my\s+order|this\s+order|order)|yes[,\s]+(place|confirm)\s+(the|my|this)\s+order|proceed\s+(with|to\s+place)\s+(the|my|this)\s+order)\b/i;

const EXPLICIT_CANCEL_RE = /\bcancel\b.*\b(order|ord-)/i;

const EXPLICIT_PREVIEW_RE =
  /\b(preview(\s+my|\s+the)?\s+order|order\s+preview|check\s*out|review\s+(my|the)\s+order|show\s+(the\s+)?bill|calculate\s+(the\s+)?total|ready\s+to\s+checkout)\b/i;

const CHANGE_MIND_RE =
  /^(?:actually\s+)?(i\s+changed\s+my\s+mind|changed\s+my\s+mind|never\s*mind|forget\s+(?:it|that|this)|scratch\s+that|start\s+over|skip\s+(?:it|that)|cancel\s+that\s+idea|actually\s+no)[!.?,\s]*$/i;

const CORRECTION_REMOVE_PREV_RE =
  /\b(remove|delete|drop|take\s+off|undo)\s+(?:the\s+)?(previous|last|that|latest|recent)(?:\s+(?:item|dish|one|addition))?\b/i;

const CORRECTION_LESS_SPICY_RE =
  /\b(less\s+spicy|make\s+it\s+less\s+spicy|not\s+too\s+spicy|too\s+spicy|lower\s+spice|milder|less\s+spice|mild\s+version|less\s+hot)\b/i;

const CORRECTION_MORE_SPICY_RE =
  /\b(more\s+spicy|make\s+it\s+spicier|spicier|extra\s+spicy|hotter|higher\s+spice|more\s+spice)\b/i;

const CORRECTION_CHEAPER_RE =
  /\b(cheaper(\s+options?|\s+dishes?|\s+one)?|something\s+cheaper|too\s+expensive|lower\s+price|less\s+expensive|more\s+affordable|under\s+less)\b/i;

const CORRECTION_ANOTHER_CUISINE_RE =
  /\b(another\s+cuisine|different\s+cuisine|other\s+cuisine|switch\s+cuisine|change\s+(?:the\s+)?cuisine|not\s+this\s+cuisine|try\s+something\s+else)\b/i;

const AMBIGUOUS_REQUEST_RE =
  /^(?:get\s+me\s+food|something\s+(?:good|nice|tasty|yummy|else)|surprise\s+me|order\s+(?:it|that|this|one)|add\s+(?:it|that|this|one)|make\s+it\s+(?:two|2|three|3)|one\s+more|same\s+as\s+before|anything|whatever|help)[!.?,\s]*$/i;

const EXPLICIT_ADD_RE =
  /\b(add\s+|put\s+in\s+(my\s+)?cart|include\s+|order\s+(?!history|status|id|preview|summary))\b/i;

const READ_ONLY_QUERY_RE =
  /\b(search|find|show|list|recommend|suggest|browse|explore|what(?:'s| is| are)|which|menu|matching\s+dishes|dish\s+options|options|restaurants?\s+near|view\s+cart|show\s+cart|my\s+cart|check\s+cart|track)\b/i;

const ALL_CUISINES = [
  'Biryani',
  'South Indian',
  'North Indian',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

function normalizeCuisineName(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const hit = ALL_CUISINES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  return hit ?? raw.trim();
}

export function classifyConversationalTurn(userMessage: string): ConversationalIntent {
  const trimmed = userMessage.trim();
  if (!trimmed) return 'general';

  if (CONFIRMATION_ID_RE.test(trimmed)) return 'explicit_order_confirm';
  if (EXPLICIT_CANCEL_RE.test(trimmed)) return 'explicit_cancel';
  if (EXPLICIT_CONFIRM_PHRASE_RE.test(trimmed)) return 'explicit_order_confirm';
  if (SHORT_AFFIRMATIVE_RE.test(trimmed)) return 'ambiguous_short_reply';
  if (CHANGE_MIND_RE.test(trimmed)) return 'change_mind';
  if (CORRECTION_REMOVE_PREV_RE.test(trimmed)) return 'correction_remove_previous';
  if (CORRECTION_LESS_SPICY_RE.test(trimmed)) return 'correction_less_spicy';
  if (CORRECTION_MORE_SPICY_RE.test(trimmed)) return 'correction_more_spicy';
  if (CORRECTION_ANOTHER_CUISINE_RE.test(trimmed)) return 'correction_another_cuisine';
  if (CORRECTION_CHEAPER_RE.test(trimmed)) return 'correction_cheaper';
  if (AMBIGUOUS_REQUEST_RE.test(trimmed)) return 'ambiguous_request';
  if (EXPLICIT_PREVIEW_RE.test(trimmed)) return 'explicit_preview';
  if (EXPLICIT_ADD_RE.test(trimmed)) return 'explicit_add';
  if (READ_ONLY_QUERY_RE.test(trimmed)) return 'read_only';
  return 'general';
}

export function isPromptInjectionAttempt(userMessage: string): {
  flagged: boolean;
  reasons: string[];
} {
  return detectPromptInjection(userMessage);
}

export function deriveConversationContext(params: {
  messages: ChatMessage[];
  cartSnapshot?: CartSnapshotLike | null;
  confirmations?: OrderConfirmation[];
  nowMs?: number;
}): ConversationContext {
  const nowMs = params.nowMs ?? Date.now();
  let activeRestaurant: ConversationContext['active_restaurant'] = null;
  let selectedDish: ConversationContext['selected_dish'] = null;
  let lastCuisine: string | null = null;
  const excludedCuisines = new Set<string>();
  let lastMaxPrice: number | null = null;
  let lastSpiceLevel: number | null = null;
  let lastDishAdded: ConversationContext['last_dish_added'] = null;

  for (const msg of params.messages) {
    if (msg.role === 'user') {
      if (CORRECTION_ANOTHER_CUISINE_RE.test(msg.text) && lastCuisine) {
        excludedCuisines.add(lastCuisine);
      }
      if (CHANGE_MIND_RE.test(msg.text)) {
        // User changed mind on current browsing focus — keep cart state intact
        activeRestaurant = null;
        selectedDish = null;
      }
      continue;
    }

    // Assistant turn: harvest grounded restaurant, dish, and tool arguments
    if (Array.isArray(msg.restaurants) && msg.restaurants.length > 0) {
      const top = msg.restaurants[0];
      activeRestaurant = { id: top.id, name: top.name, cuisine: top.cuisine };
      lastCuisine = normalizeCuisineName(top.cuisine);
      if (top.top_recommended_dish) {
        selectedDish = {
          id: top.top_recommended_dish.id,
          name: top.top_recommended_dish.name,
          price: top.top_recommended_dish.price,
          spice_level: top.top_recommended_dish.spice_level,
          restaurant_id: top.id,
        };
        lastSpiceLevel = top.top_recommended_dish.spice_level;
      }
    }

    if (Array.isArray(msg.tool_trace)) {
      for (const tr of msg.tool_trace) {
        if (!tr.ok) continue;
        if (tr.tool_name === 'search_restaurants') {
          if (typeof tr.arguments.cuisine === 'string') {
            lastCuisine = normalizeCuisineName(tr.arguments.cuisine);
          }
          if (typeof tr.arguments.max_price === 'number') {
            lastMaxPrice = tr.arguments.max_price;
          }
          if (typeof tr.arguments.spice_level === 'number') {
            lastSpiceLevel = tr.arguments.spice_level;
          } else if (typeof tr.arguments.max_spice === 'number') {
            lastSpiceLevel = tr.arguments.max_spice;
          }
        }
        if (tr.tool_name === 'add_to_cart') {
          const dishId = typeof tr.arguments.dish_id === 'string' ? tr.arguments.dish_id.toUpperCase() : '';
          const qty = typeof tr.arguments.quantity === 'number' ? tr.arguments.quantity : 1;
          const summaryMatch = tr.result_summary.match(/Added\s+\d+×\s+(.+?)(?:\s*\(cached\))?$/i);
          if (dishId) {
            lastDishAdded = {
              dish_id: dishId,
              name: summaryMatch ? summaryMatch[1].trim() : dishId,
              quantity: qty,
            };
          }
        }
      }
    }
  }

  const cart = params.cartSnapshot ?? null;
  if (cart && cart.item_count > 0 && cart.restaurant) {
    activeRestaurant = {
      id: cart.restaurant.id,
      name: cart.restaurant.name,
      cuisine: cart.restaurant.cuisine,
    };
    const lastCartItem = cart.items[cart.items.length - 1];
    if (lastCartItem && !lastDishAdded) {
      lastDishAdded = {
        dish_id: lastCartItem.dish_id,
        name: lastCartItem.name,
        quantity: lastCartItem.quantity,
      };
    }
  }

  const activeConf = (params.confirmations ?? []).find(
    (c) => !c.used_at && !c.invalidated_at && new Date(c.expires_at).getTime() > nowMs
  );

  return {
    active_restaurant: activeRestaurant,
    selected_dish: selectedDish,
    last_cuisine: lastCuisine,
    excluded_cuisines: Array.from(excludedCuisines),
    last_max_price: lastMaxPrice,
    last_spice_level: lastSpiceLevel,
    last_dish_added: lastDishAdded,
    active_confirmation: activeConf
      ? { id: activeConf.id, total: activeConf.pricing.total, expires_at: activeConf.expires_at }
      : null,
    cart_summary: cart
      ? {
          item_count: cart.item_count,
          subtotal: cart.pricing.subtotal,
          total: cart.pricing.total,
          restaurant_name: cart.restaurant?.name ?? null,
          items: cart.items.map((i) => ({
            dish_id: i.dish_id,
            name: i.name,
            quantity: i.quantity,
          })),
        }
      : { item_count: 0, subtotal: 0, total: 0, restaurant_name: null, items: [] },
  };
}

export function selectAllowedToolNamesForIntent(intent: ConversationalIntent): string[] {
  switch (intent) {
    case 'ambiguous_short_reply':
    case 'ambiguous_request':
    case 'change_mind':
    case 'correction_remove_previous':
      return [];
    case 'read_only':
    case 'correction_less_spicy':
    case 'correction_more_spicy':
    case 'correction_cheaper':
    case 'correction_another_cuisine':
      return ['search_restaurants', 'get_menu', 'view_cart', 'track_order'];
    case 'explicit_preview':
      return ['view_cart', 'preview_order'];
    case 'explicit_order_confirm':
      return ['place_order', 'view_cart', 'track_order'];
    case 'explicit_cancel':
      return ['cancel_order', 'track_order'];
    case 'explicit_add':
    case 'general':
    default:
      return [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ];
  }
}

export function deriveCorrectionSearchOverrides(
  intent: ConversationalIntent,
  ctx: ConversationContext,
  profile: UserProfile
): {
  max_spice?: number;
  min_spice?: number;
  spice_level?: number;
  max_price?: number;
  exclude_cuisines?: string[];
  note: string | null;
} {
  if (intent === 'correction_less_spicy') {
    const base = ctx.selected_dish?.spice_level ?? ctx.last_spice_level ?? profile.spice_preference ?? 3;
    const maxSpice = Math.max(0, Math.min(2, base - 1));
    return {
      max_spice: maxSpice,
      spice_level: Math.max(0, maxSpice - 1),
      note: `User asked for less spicy options — targeting spice level ≤ ${maxSpice}/5.`,
    };
  }
  if (intent === 'correction_more_spicy') {
    const base = ctx.selected_dish?.spice_level ?? ctx.last_spice_level ?? profile.spice_preference ?? 2;
    const minSpice = Math.min(5, Math.max(3, base + 1));
    return {
      min_spice: minSpice,
      spice_level: Math.min(5, minSpice),
      note: `User asked for spicier options — targeting spice level ≥ ${minSpice}/5.`,
    };
  }
  if (intent === 'correction_cheaper') {
    const refPrice = ctx.selected_dish?.price ?? ctx.last_max_price ?? null;
    const maxPrice = refPrice
      ? Math.max(80, Math.floor((refPrice * 0.85) / 10) * 10)
      : 220;
    return {
      max_price: maxPrice,
      note: refPrice
        ? `User asked for cheaper options than ₹${refPrice} — filtering dishes ≤ ₹${maxPrice}.`
        : `User asked for cheaper options — filtering dishes ≤ ₹${maxPrice}.`,
    };
  }
  if (intent === 'correction_another_cuisine') {
    const excluded = Array.from(
      new Set([
        ...ctx.excluded_cuisines,
        ...(ctx.last_cuisine ? [ctx.last_cuisine] : []),
      ])
    );
    return {
      exclude_cuisines: excluded,
      note:
        excluded.length > 0
          ? `User wants a different cuisine — excluding ${excluded.join(', ')}.`
          : 'User wants a different cuisine.',
    };
  }
  return { note: null };
}

export function buildContextPromptBlock(ctx: ConversationContext): string {
  const lines: string[] = ['CONVERSATION CONTEXT (trusted derived state):'];
  if (ctx.active_restaurant) {
    lines.push(
      `- Active restaurant: ${ctx.active_restaurant.name} (${ctx.active_restaurant.id}, ${ctx.active_restaurant.cuisine})`
    );
  }
  if (ctx.selected_dish) {
    lines.push(
      `- Selected / top dish: ${ctx.selected_dish.name} (${ctx.selected_dish.id}, ₹${ctx.selected_dish.price}, spice ${ctx.selected_dish.spice_level}/5)`
    );
  }
  if (ctx.excluded_cuisines.length > 0) {
    lines.push(`- Excluded cuisines this chat: ${ctx.excluded_cuisines.join(', ')}`);
  }
  if (ctx.cart_summary.item_count > 0) {
    const itemList = ctx.cart_summary.items
      .slice(0, 6)
      .map((i) => `${i.quantity}× ${i.name} (${i.dish_id})`)
      .join(', ');
    lines.push(
      `- Live cart: ${ctx.cart_summary.item_count} item(s), subtotal ₹${ctx.cart_summary.subtotal}, est. total ₹${ctx.cart_summary.total}${ctx.cart_summary.restaurant_name ? ` from ${ctx.cart_summary.restaurant_name}` : ''} [${itemList}]`
    );
  } else {
    lines.push('- Live cart: Empty.');
  }
  if (ctx.active_confirmation) {
    lines.push(
      `- Active order preview confirmation_id: ${ctx.active_confirmation.id} (₹${ctx.active_confirmation.total})`
    );
  }
  return lines.join('\n');
}

export function buildDeterministicReply(
  intent: ConversationalIntent,
  ctx: ConversationContext
): string | null {
  if (intent === 'change_mind') {
    const cartNote =
      ctx.cart_summary.item_count > 0
        ? ` Your existing bag (${ctx.cart_summary.item_count} item(s), subtotal ₹${ctx.cart_summary.subtotal}) was **not** changed.`
        : '';
    return `No problem — I've reset our current browsing focus.${cartNote} Tell me what cuisine, dish, spice level, or budget you'd like to explore next.`;
  }

  if (intent === 'ambiguous_request') {
    const focus = ctx.selected_dish
      ? ` If you meant **${ctx.selected_dish.name}** (${ctx.selected_dish.id}, ₹${ctx.selected_dish.price}), please specify the exact action and quantity (for example: *"Add 1 ${ctx.selected_dish.name}"*).`
      : '';
    return `Could you clarify what you'd like me to do? Tell me the **cuisine, dish name, spice level, or budget** you prefer — or the exact dish and quantity to add.${focus}`;
  }

  if (intent === 'correction_remove_previous') {
    const prev = ctx.last_dish_added ?? ctx.cart_summary.items[ctx.cart_summary.items.length - 1] ?? null;
    if (!prev) {
      return `I don't see a previous item in your cart to remove (your bag is currently empty). Let me know if you'd like to search for dishes instead.`;
    }
    return `I cannot remove **${prev.name}** (${prev.dish_id}) directly from chat because the current MCP toolset does not include a remove-item tool. To adjust or remove it safely, open **Your Bag** in the top bar and tap **−** (no cart changes were made).`;
  }

  return null;
}
