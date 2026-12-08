/**
 * Applied promo codes, kept locally so they survive a reload.
 *
 * WooCommerce holds the authoritative list on the server side cart, but the
 * checkout rebuilds that cart from scratch on every address change (`clearCart`
 * then re-add each line). Rebuilding is what makes WooCommerce re-price the bag,
 * and it is also why the codes need remembering here: the customer should not
 * have to retype a code because they corrected their postcode.
 *
 * This is a cache, not the source of truth. Every code is re-applied against
 * WooCommerce, so a code that has expired or been deleted simply fails to come
 * back and disappears from the list.
 */
const STORAGE_KEY = 'kaze-coupons-v1';

function read(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((code): code is string => typeof code === 'string' && code.length > 0)
      : [];
  } catch {
    return [];
  }
}

function write(codes: string[]) {
  if (typeof window === 'undefined') return;
  try {
    if (codes.length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(codes));
  } catch {
    /* storage blocked; codes last for this page only */
  }
}

export const coupons = {
  list(): string[] {
    return read();
  },

  add(code: string) {
    const normalised = code.trim().toLowerCase();
    if (!normalised) return;
    const current = read();
    if (current.includes(normalised)) return;
    write([...current, normalised]);
  },

  remove(code: string) {
    const normalised = code.trim().toLowerCase();
    write(read().filter((entry) => entry !== normalised));
  },

  clear() {
    write([]);
  },
};
