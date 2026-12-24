export const HERO_IMAGE = '/src/assets/images/hero_indian_table_1797870830246.jpg';

const CUISINE_IMAGES: Record<string, string> = {
  Biryani: '/src/assets/images/cuisine_biryani_1797870830153.jpg',
  'South Indian': '/src/assets/images/cuisine_south_indian_1797870831099.jpg',
  'North Indian': '/src/assets/images/cuisine_north_indian_1797870830545.jpg',
  Healthy: '/src/assets/images/cuisine_healthy_dessert_1797870830988.jpg',
  Desserts: '/src/assets/images/cuisine_healthy_dessert_1797870830988.jpg',
  Chinese: '/src/assets/images/cuisine_street_chinese_1797870832240.jpg',
  'Street Food': '/src/assets/images/cuisine_street_chinese_1797870832240.jpg',
  Seafood: '/src/assets/images/cuisine_north_indian_1797870830545.jpg',
};

export function getCuisineImage(cuisine: string): string {
  return CUISINE_IMAGES[cuisine] ?? HERO_IMAGE;
}

export const ALL_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
export const ALL_CUISINES = [
  'Biryani',
  'South Indian',
  'North Indian',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];
export const ALL_ALLERGENS = [
  'dairy',
  'gluten',
  'soy',
  'peanut',
  'tree_nut',
  'egg',
  'shellfish',
];

export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatAllergenLabel(allergen: string): string {
  return allergen.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '');

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  if (!API_BASE_URL) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const finalHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((headers as Record<string, string>) ?? {}),
  };
  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(resolveApiUrl(path), {
    ...rest,
    headers: finalHeaders,
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const obj = (data ?? {}) as { error?: string; code?: string; details?: unknown };
    throw new ApiError(obj.error ?? `Request failed (${res.status})`, res.status, obj.code, obj.details);
  }

  return data as T;
}

export async function streamSse(
  path: string,
  options: {
    method?: string;
    token: string;
    body?: unknown;
    signal?: AbortSignal;
    onEvent: (event: string, data: unknown) => void;
  }
): Promise<void> {
  const res = await fetch(resolveApiUrl(path), {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${options.token}`,
      Accept: 'text/event-stream',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (!res.ok || !res.body) {
    const text = await res.text();
    let message = `Stream failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      if (text) message = text;
    }
    throw new ApiError(message, res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let separatorIndex: number;
    while ((separatorIndex = buffer.indexOf('\n\n')) !== -1) {
      const chunk = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);

      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of chunk.split('\n')) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice('data:'.length).trim());
        }
      }
      if (dataLines.length > 0) {
        const raw = dataLines.join('\n');
        try {
          options.onEvent(eventName, JSON.parse(raw));
        } catch {
          options.onEvent(eventName, raw);
        }
      }
    }
  }
}
