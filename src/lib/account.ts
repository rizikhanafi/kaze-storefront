/**
 * Customer account API.
 *
 * These endpoints live in `wordpress/mu-plugins/kaze-auth.php` and authenticate
 * with the same Bearer token as checkout. WooCommerce's own `wc/v3` customer
 * endpoints reject customer tokens, so account data is read and written through
 * this small, customer-scoped layer instead.
 */
import type { AuthUser } from './types';
import { WP_URL } from './client-config';
import { money } from './utils';

export interface OrderLine {
  name: string;
  quantity: number;
  total: string;
  /** Line subtotal before coupons, so a discounted line can show both. */
  subtotal: string;
  /** Per unit price, derived from the subtotal on the server. */
  unitPrice: string;
  image: string;
  /** WooCommerce product ID, used to link to the product page. */
  productId: number;
  /** Product slug, so the storefront can build its own URL. */
  slug: string;
  /** True when this line can still be reviewed (completed order, no review yet). */
  canReview: boolean;
  /** True when this customer has already reviewed the product. */
  hasReviewed: boolean;
}

/**
 * One of an order's addresses, pre-formatted by WooCommerce.
 *
 * `lines` is what to display, already split and decoded, and laid out the way the
 * customer's own country formats addresses. `fields` is there for the rare case
 * where a single part is needed on its own.
 */
export interface OrderAddress {
  lines: string[];
  fields: {
    firstName: string;
    lastName: string;
    company: string;
    address1: string;
    address2: string;
    city: string;
    state: string;
    stateName: string;
    postcode: string;
    country: string;
    countryName: string;
    /** Billing only. */
    email: string;
    /** Billing only. */
    phone: string;
  };
}

export interface OrderShippingMethod {
  name: string;
  cost: string;
}

export interface Order {
  id: number;
  number: string;
  date: string;
  /** Full timestamp, so the detail view can show when it was placed. */
  dateCreated: string;
  /** Empty until payment is confirmed. */
  datePaid: string;
  /** Empty until the order is completed. */
  dateCompleted: string;
  status: string;
  statusLabel: string;
  received: boolean;
  /** Index in the stage progression, or -1 for a terminal/cancelled status. */
  stage: number;
  total: string;
  subtotal: string;
  discountTotal: string;
  shippingTotal: string;
  totalTax: string;
  /** Amount refunded against this order. `total` is not net of it. */
  totalRefunded: string;
  currency: string;
  /** Coupon codes applied to the order. */
  coupons: string[];
  paymentMethod: string;
  paymentMethodTitle: string;
  /** The customer's own note to the store. Internal notes are never sent. */
  customerNote: string;
  shippingMethods: OrderShippingMethod[];
  billing: OrderAddress;
  shipping: OrderAddress;
  /** True when the delivery address matches the billing one. */
  sameAddress: boolean;
  items: OrderLine[];
}

export class AccountError extends Error {
  constructor(
    message: string,
    readonly code = 'account_error',
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

async function request<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  if (!WP_URL) throw new AccountError('WordPress is not configured.', 'not_configured');

  let response: Response;
  try {
    response = await fetch(`${WP_URL}/wp-json/kaze/v1/${path.replace(/^\//, '')}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new AccountError('Cannot reach the store. Check your connection.', 'network');
  }

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* non JSON error page */
  }

  if (!response.ok) {
    const error = payload as { message?: string; code?: string } | null;
    throw new AccountError(
      String(error?.message ?? 'Something went wrong. Try again.').replace(/<[^>]*>/g, ''),
      error?.code ?? `http_${response.status}`,
    );
  }

  return payload as T;
}

/**
 * Formats a WooCommerce money string for display.
 *
 * Order totals are decimal strings in the store's currency unit (`"58"`,
 * `"58.00"`), not minor units, so they are scaled by 100 rather than passed
 * through `storeAmountToCents()`, which expects the Store API's scaled strings.
 * Keeping this in one place stops the row total and the detail panel from
 * disagreeing about how to read the same field.
 */
export function orderMoney(value: string, currency = 'USD'): string {
  const parsed = Number.parseFloat(value);
  return money(Number.isFinite(parsed) ? Math.round(parsed * 100) : 0, currency);
}

/** Reads an address block, tolerating a missing one. */
function toAddress(value: unknown): OrderAddress {
  const raw = (value ?? {}) as Record<string, unknown>;
  const fields = (raw.fields ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(raw.lines) ? raw.lines.map((line) => String(line)) : [];

  return {
    lines,
    fields: {
      firstName: String(fields.first_name ?? ''),
      lastName: String(fields.last_name ?? ''),
      company: String(fields.company ?? ''),
      address1: String(fields.address_1 ?? ''),
      address2: String(fields.address_2 ?? ''),
      city: String(fields.city ?? ''),
      state: String(fields.state ?? ''),
      stateName: String(fields.state_name ?? fields.state ?? ''),
      postcode: String(fields.postcode ?? ''),
      country: String(fields.country ?? ''),
      countryName: String(fields.country_name ?? fields.country ?? ''),
      email: String(fields.email ?? ''),
      phone: String(fields.phone ?? ''),
    },
  };
}

/** Fetches the customer's orders, newest first. */
export async function fetchOrders(token: string): Promise<Order[]> {
  const data = await request<{ orders?: Array<Record<string, unknown>> }>('account/orders', token);
  return (data.orders ?? []).map((order) => ({
    id: Number(order.id ?? 0),
    number: String(order.number ?? order.id ?? ''),
    date: String(order.date ?? ''),
    dateCreated: String(order.date_created ?? ''),
    datePaid: String(order.date_paid ?? ''),
    dateCompleted: String(order.date_completed ?? ''),
    status: String(order.status ?? ''),
    statusLabel: String(order.status_label ?? order.status ?? ''),
    received: Boolean(order.received),
    stage: Number(order.stage ?? -1),
    total: String(order.total ?? '0'),
    subtotal: String(order.subtotal ?? '0'),
    discountTotal: String(order.discount_total ?? '0'),
    shippingTotal: String(order.shipping_total ?? '0'),
    totalTax: String(order.total_tax ?? '0'),
    totalRefunded: String(order.total_refunded ?? '0'),
    currency: String(order.currency ?? 'USD'),
    coupons: Array.isArray(order.coupons) ? order.coupons.map((code) => String(code)) : [],
    paymentMethod: String(order.payment_method ?? ''),
    paymentMethodTitle: String(order.payment_method_title ?? ''),
    customerNote: String(order.customer_note ?? ''),
    shippingMethods: Array.isArray(order.shipping_methods)
      ? (order.shipping_methods as Array<Record<string, unknown>>).map((method) => ({
          name: String(method.name ?? ''),
          cost: String(method.cost ?? '0'),
        }))
      : [],
    billing: toAddress(order.billing),
    shipping: toAddress(order.shipping),
    sameAddress: Boolean(order.same_address),
    items: Array.isArray(order.items)
      ? (order.items as Array<Record<string, unknown>>).map((line) => ({
          name: String(line.name ?? ''),
          quantity: Number(line.quantity ?? 0),
          total: String(line.total ?? '0'),
          subtotal: String(line.subtotal ?? '0'),
          unitPrice: String(line.unit_price ?? '0'),
          image: String(line.image ?? ''),
          productId: Number(line.product_id ?? 0),
          slug: String(line.slug ?? ''),
          canReview: Boolean(line.can_review),
          hasReviewed: Boolean(line.has_reviewed),
        }))
      : [],
  }));
}

/** Fetches the customer's current profile. */
export async function fetchProfile(token: string): Promise<AuthUser> {
  const data = await request<{ user: AuthUser }>('account', token);
  return data.user;
}

export interface ProfileUpdate {
  firstName: string;
  lastName: string;
  email: string;
  /** Blank means "keep the current password". */
  password?: string;
  /**
   * Required whenever `password` is set. A session token is not proof of
   * identity, so the server verifies this before changing the password.
   */
  currentPassword?: string;
}

/** Result of saving the profile. A password change also returns a fresh token. */
export interface ProfileUpdateResult {
  user: AuthUser;
  /**
   * Present only when the password was changed. Every token issued before the
   * change is rejected server side, so the old one is dead and must be replaced
   * or the customer is signed out of the tab they just used.
   */
  token?: string;
}

/** Saves the customer's profile and returns the updated record. */
export async function updateProfile(
  token: string,
  input: ProfileUpdate,
): Promise<ProfileUpdateResult> {
  const data = await request<{ user: AuthUser; token?: string }>('account', token, {
    method: 'PUT',
    body: JSON.stringify({
      first_name: input.firstName.trim(),
      last_name: input.lastName.trim(),
      email: input.email.trim(),
      password: input.password ?? '',
      current_password: input.currentPassword ?? '',
    }),
  });

  return { user: data.user, token: data.token };
}
