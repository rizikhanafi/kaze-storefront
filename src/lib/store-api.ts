/**
 * WooCommerce Store API client, used for real checkout from the browser.
 *
 * The Store API (`/wp-json/wc/store/v1`) is the headless checkout surface
 * WooCommerce ships for exactly this: it keeps a server side cart, applies real
 * shipping and tax rules, and creates a genuine order. It authenticates with a
 * `Nonce` plus a `Cart-Token` header rather than cookies, so it works from a
 * static storefront on a different origin.
 *
 * Note this is deliberately *not* `wc/v3`. That namespace needs consumer
 * key/secret credentials and refuses customer-level tokens, so it can never be
 * used from a browser.
 */
import { WP_URL } from './client-config';

const NONCE_KEY = 'kaze-store-nonce';
const CART_TOKEN_KEY = 'kaze-store-cart-token';

export class StoreError extends Error {
  constructor(
    message: string,
    readonly code = 'store_error',
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'StoreError';
  }
}

/** The Store API rotates these headers on every response; keep the latest. */
function rememberSession(headers: Headers) {
  const nonce = headers.get('Nonce');
  const cartToken = headers.get('Cart-Token');
  if (typeof window === 'undefined') return;
  try {
    if (nonce) window.localStorage.setItem(NONCE_KEY, nonce);
    if (cartToken) window.localStorage.setItem(CART_TOKEN_KEY, cartToken);
  } catch {
    /* storage blocked; the request still succeeded */
  }
}

function sessionHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const nonce = window.localStorage.getItem(NONCE_KEY);
    const cartToken = window.localStorage.getItem(CART_TOKEN_KEY);
    const headers: Record<string, string> = {};
    if (nonce) headers.Nonce = nonce;
    if (cartToken) headers['Cart-Token'] = cartToken;
    return headers;
  } catch {
    return {};
  }
}

/**
 * Turns a Store API error message into something readable.
 *
 * WooCommerce escapes coupon codes in error messages, so a rejected code comes
 * back as `Coupon &quot;nope123&quot; cannot be applied...`. Rendering that
 * verbatim would show the entity, and the tags around it (WooCommerce wraps
 * messages in `<p>`) would show as literal text too.
 */
export function cleanStoreMessage(message: string): string {
  return message
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  if (!WP_URL) throw new StoreError('WordPress is not configured.', 'not_configured');

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...sessionHeaders(),
  };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.token) headers.Authorization = `Bearer ${init.token}`;

  let response: Response;
  try {
    response = await fetch(`${WP_URL}/wp-json/wc/store/v1/${path.replace(/^\//, '')}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new StoreError('Cannot reach the store. Check your connection.', 'network');
  }

  rememberSession(response.headers);

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* non JSON error page */
  }

  if (!response.ok) {
    const error = payload as { message?: string; code?: string; data?: Record<string, unknown> } | null;
    throw new StoreError(
      cleanStoreMessage(error?.message ?? 'The store rejected the request.'),
      error?.code ?? `http_${response.status}`,
      error?.data,
    );
  }

  return payload as T;
}

/**
 * Converts a Store API money string into the storefront's internal minor units.
 *
 * WooCommerce returns amounts already scaled to `currency_minor_unit` decimals,
 * and that unit is not always 2: this store reports `currency_minor_unit: 0`, so
 * `"60"` means sixty dollars, not sixty cents. The rest of the UI works in
 * cents (`money()` divides by 100), so scale from the store's unit to 2.
 */
export function storeAmountToCents(
  amount: string | number | null | undefined,
  minorUnit: number,
): number {
  if (amount === null || amount === undefined || amount === '') return 0;
  const value = typeof amount === 'string' ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10 ** (2 - minorUnit));
}

export interface StoreCartItem {
  key: string;
  id: number;
  quantity: number;
  name: string;
  variation: Array<{ attribute: string; value: string }>;
  totals: {
    /** Line total before discounts, scaled to `currency_minor_unit`. */
    line_subtotal: string;
    line_subtotal_tax: string;
    /** Line total after discounts, scaled to `currency_minor_unit`. */
    line_total: string;
    line_total_tax: string;
    currency_code: string;
    currency_minor_unit: number;
  };
  images?: Array<{ src: string; alt: string }>;
}

export interface StoreCartTotals {
  total_items: string;
  total_items_tax: string;
  total_shipping: string | null;
  total_shipping_tax: string | null;
  total_tax: string;
  total_price: string;
  total_discount: string;
  currency_code: string;
  currency_minor_unit: number;
}

export interface StoreCartCoupon {
  code: string;
  discount_type?: string;
  totals: {
    total_discount: string;
    total_discount_tax: string;
    currency_code: string;
    currency_minor_unit: number;
  };
}

export interface StoreCart {
  items: StoreCartItem[];
  items_count: number;
  needs_shipping: boolean;
  has_calculated_shipping: boolean;
  coupons: StoreCartCoupon[];
  totals: StoreCartTotals;
  payment_methods?: string[];
}

export interface PaymentMethod {
  id: string;
  title: string;
  description: string;
}

/** Bootstraps a cart session so the nonce and cart token exist. */
export async function initCart(): Promise<StoreCart> {
  return request<StoreCart>('cart');
}

export async function addItem(id: number, quantity: number): Promise<StoreCart> {
  return request<StoreCart>('cart/add-item', { method: 'POST', body: { id, quantity } });
}

/** Address as the Store API expects it. Mirrors `CheckoutAddress` without `email` on shipping. */
export interface StoreCartAddress {
  first_name: string;
  last_name: string;
  address_1: string;
  city: string;
  state: string;
  postcode: string;
  country: string;
  email?: string;
}

/**
 * Pushes the customer's address onto the server side cart.
 *
 * This is what makes the summary real: WooCommerce recalculates shipping and tax
 * for the destination and returns them in `totals`, so the figures the customer
 * reads come from the same engine that prices the order. Without it the cart has
 * no destination and `total_shipping` stays `null`.
 */
export async function updateCartCustomer(input: {
  billing: StoreCartAddress;
  shipping: StoreCartAddress;
}): Promise<StoreCart> {
  return request<StoreCart>('cart/update-customer', {
    method: 'POST',
    body: { billing_address: input.billing, shipping_address: input.shipping },
  });
}

/**
 * Empties the server side cart.
 *
 * The Store API has no "empty cart" route, so each line is removed by its key.
 * A fresh session (the common case) returns an empty list and this is a no-op.
 */
export async function clearCart(): Promise<StoreCart> {
  const current = await request<StoreCart>('cart');
  let latest = current;

  for (const item of current.items) {
    latest = await request<StoreCart>('cart/remove-item', {
      method: 'POST',
      body: { key: item.key },
    });
  }

  return latest;
}

/**
 * Applies a coupon to the server side cart.
 *
 * WooCommerce validates the code and recalculates the totals, so the response
 * carries both the applied coupon and the discounted figures. A rejected code
 * throws a `StoreError` whose message is already customer readable (for example
 * "Coupon "summer" cannot be applied because it does not exist."), so the caller
 * can show it directly rather than inventing its own wording.
 */
export async function applyCoupon(code: string): Promise<StoreCart> {
  return request<StoreCart>('cart/apply-coupon', {
    method: 'POST',
    body: { code },
  });
}

/** Removes a coupon from the server side cart and returns the new totals. */
export async function removeCoupon(code: string): Promise<StoreCart> {
  return request<StoreCart>('cart/remove-coupon', {
    method: 'POST',
    body: { code },
  });
}

export interface CheckoutAddress {
  first_name: string;
  last_name: string;
  address_1: string;
  city: string;
  /** State/county code. Must be sent even when empty; see `checkout`. */
  state: string;
  postcode: string;
  country: string;
  email?: string;
  phone?: string;
}

export interface CheckoutInput {
  billing: CheckoutAddress;
  shipping: CheckoutAddress;
  paymentMethod: string;
  customerNote?: string;
  token?: string | null;
  /**
   * The cart total the customer saw, in the Store API's own minor unit (the
   * digits of `totals.total_price`). WooCommerce rejects the order with HTTP 409
   * when the recalculated total is higher, so nobody is charged more than the
   * figure on screen. Omit it only when no total was ever displayed.
   */
  expectedTotal?: string;
}

export interface CheckoutResult {
  order_id: number;
  order_number: string;
  status: string;
  order_key: string;
  payment_result?: { payment_status?: string; redirect_url?: string };
}

/**
 * Places the order.
 *
 * `token` is the customer's JWT, so WooCommerce records the order against the
 * signed in account instead of leaving it as a guest order.
 *
 * Every address field is sent explicitly, including `state` as an empty string
 * for countries that have none. WooCommerce merges the posted address over the
 * customer's *stored* address (`wp_parse_args` in Checkout::get_validated_address),
 * so an omitted field silently inherits the old value: leave out `state` and a
 * customer whose account holds `US/NY` gets `NY` combined with whatever country
 * they just picked, which fails validation with a confusing
 * "Invalid parameter(s): billing_address".
 */
export async function checkout(input: CheckoutInput): Promise<CheckoutResult> {
  return request<CheckoutResult>('checkout', {
    method: 'POST',
    token: input.token,
    body: {
      billing_address: input.billing,
      shipping_address: input.shipping,
      payment_method: input.paymentMethod,
      customer_note: input.customerNote ?? '',
      ...(input.expectedTotal ? { expected_total: input.expectedTotal } : {}),
    },
  });
}

/** Reads the enabled gateways from the Kaze endpoint, with a safe fallback. */
export async function fetchPaymentMethods(): Promise<PaymentMethod[]> {
  if (!WP_URL) return [];
  try {
    const response = await fetch(`${WP_URL}/wp-json/kaze/v1/payment-methods`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return [];
    const data = (await response.json()) as { methods?: PaymentMethod[] };
    return data.methods ?? [];
  } catch {
    return [];
  }
}

export interface CountryState {
  code: string;
  name: string;
}

export interface Country {
  code: string;
  name: string;
  /** Empty for countries WooCommerce treats as having no subdivisions. */
  states: CountryState[];
}

export interface CountryOptions {
  countries: Country[];
  defaultCountry: string;
  defaultState: string;
}

/**
 * Reads the countries and states WooCommerce validates addresses against.
 *
 * Falling back to a single hardcoded country is what made non-US orders fail,
 * so an empty list is surfaced to the caller instead of a guess.
 */
export async function fetchCountries(): Promise<CountryOptions> {
  const empty: CountryOptions = { countries: [], defaultCountry: '', defaultState: '' };
  if (!WP_URL) return empty;

  try {
    const response = await fetch(`${WP_URL}/wp-json/kaze/v1/countries`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return empty;

    const data = (await response.json()) as {
      countries?: Array<{ code?: string; name?: string; states?: Array<{ code?: string; name?: string }> }>;
      default_country?: string;
      default_state?: string;
    };

    const countries = (data.countries ?? [])
      .filter((country) => country.code && country.name)
      .map((country) => ({
        code: String(country.code),
        name: String(country.name),
        states: (country.states ?? [])
          .filter((state) => state.code && state.name)
          .map((state) => ({ code: String(state.code), name: String(state.name) })),
      }));

    return {
      countries,
      defaultCountry: data.default_country ?? '',
      defaultState: data.default_state ?? '',
    };
  } catch {
    return empty;
  }
}