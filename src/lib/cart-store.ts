import type { CartLine, Product } from './types';

/**
 * Tiny framework agnostic cart store.
 *
 * Persists to localStorage and broadcasts changes through a window event so
 * every island (header badge, drawer, cart page, checkout) stays in sync
 * without shipping a global state library.
 */

const STORAGE_KEY = 'kaze-cart-v1';
const EVENT = 'kaze:cart';

let lines: CartLine[] = [];
let hydrated = false;
const listeners = new Set<(next: CartLine[]) => void>();

function read(): CartLine[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((line): line is CartLine => {
      if (!line || typeof line !== 'object') return false;
      const candidate = line as Partial<CartLine>;
      return (
        typeof candidate.key === 'string' &&
        typeof candidate.productId === 'number' &&
        typeof candidate.price === 'number' &&
        typeof candidate.quantity === 'number'
      );
    });
  } catch {
    return [];
  }
}

function persist() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
  } catch {
    /* storage full or blocked, cart stays in memory for this session */
  }
}

function emit() {
  listeners.forEach((listener) => listener(lines));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: lines }));
  }
}

function hydrate() {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  lines = read();
  emit();
}

if (typeof window !== 'undefined') {
  hydrate();
  // Keep tabs in sync.
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      lines = read();
      emit();
    }
  });
}

function commit(next: CartLine[]) {
  lines = next;
  persist();
  emit();
}

export const cart = {
  get lines(): CartLine[] {
    if (typeof window !== 'undefined') hydrate();
    return lines;
  },

  subscribe(listener: (next: CartLine[]) => void): () => void {
    if (typeof window !== 'undefined') hydrate();
    listeners.add(listener);
    listener(lines);
    return () => listeners.delete(listener);
  },

  add(product: Product, options: { size: string; color: string; colorHex: string; quantity?: number }) {
    const quantity = Math.max(1, Math.min(options.quantity ?? 1, 10));
    const key = `${product.id}::${options.size}::${options.color}`;
    const existing = lines.find((line) => line.key === key);
    if (existing) {
      commit(
        lines.map((line) =>
          line.key === key ? { ...line, quantity: Math.min(line.quantity + quantity, 10) } : line,
        ),
      );
      return;
    }
    commit([
      ...lines,
      {
        key,
        productId: product.id,
        slug: product.slug,
        name: product.name,
        price: product.price.amount,
        currency: product.price.currency,
        image: product.images[0]?.src ?? '',
        size: options.size,
        color: options.color,
        colorHex: options.colorHex,
        quantity,
      },
    ]);
  },

  setQuantity(key: string, quantity: number) {
    if (quantity <= 0) {
      cart.remove(key);
      return;
    }
    commit(
      lines.map((line) => (line.key === key ? { ...line, quantity: Math.min(quantity, 10) } : line)),
    );
  },

  remove(key: string) {
    commit(lines.filter((line) => line.key !== key));
  },

  clear() {
    commit([]);
  },

  count(): number {
    return cart.lines.reduce((total, line) => total + line.quantity, 0);
  },

  subtotal(): number {
    return cart.lines.reduce((total, line) => total + line.price * line.quantity, 0);
  },
};

export const CART_EVENT = EVENT;
