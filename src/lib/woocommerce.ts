/**
 * WooCommerce REST adapter.
 *
 * Maps `/wp-json/wc/v3/products` payloads onto the normalised `Product` shape.
 * Only used when WP_URL + consumer key/secret are present, otherwise the demo
 * catalog is served. Runs at build time only, so the storefront stays static.
 */
import type { Category, ColorOption, Product, ProductImage, SizeOption } from './types';
import { demoCategories } from './catalog';

const WP_URL = String(import.meta.env.WP_URL || '').replace(/\/+$/, '');
const WC_KEY = String(import.meta.env.WC_CONSUMER_KEY || '');
const WC_SECRET = String(import.meta.env.WC_CONSUMER_SECRET || '');
const WC_CURRENCY = String(import.meta.env.WC_CURRENCY || 'USD');
const TIMEOUT_MS = 20_000;

if (String(import.meta.env.WP_INSECURE_TLS || '').toLowerCase() === 'true') {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  console.warn('[woo] WP_INSECURE_TLS=true. TLS verification is off for this build.');
}

export const isLiveStore = Boolean(WP_URL && WC_KEY && WC_SECRET);

/* -------------------------------------------------------------------------- */
/* Raw WooCommerce payloads (only the fields we consume)                      */
/* -------------------------------------------------------------------------- */

interface WooImage {
  id: number;
  src: string;
  alt?: string;
  name?: string;
}

interface WooAttribute {
  id: number;
  name: string;
  position: number;
  visible: boolean;
  variation: boolean;
  options: string[];
}

interface WooTerm {
  id: number;
  name: string;
  slug: string;
}

interface WooProduct {
  id: number;
  name: string;
  slug: string;
  permalink: string;
  price: string;
  regular_price: string;
  sale_price: string;
  average_rating: string;
  rating_count: number;
  description: string;
  short_description: string;
  stock_quantity: number | null;
  stock_status: 'instock' | 'outofstock' | 'onbackorder';
  images: WooImage[];
  categories: WooTerm[];
  tags: WooTerm[];
  attributes: WooAttribute[];
  meta_data?: Array<{ key: string; value: unknown }>;
  featured?: boolean;
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
  hellip: '...',
  bull: '•',
  copy: '(c)',
  reg: '(R)',
  trade: '(TM)',
};

export function decodeHtml(input: string | undefined | null): string {
  if (!input) return '';
  return input
    .replace(/&#(\d+);/g, (_m, code: string) => safeChar(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => safeChar(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function safeChar(code: number): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function stripHtml(input: string | undefined | null): string {
  if (!input) return '';
  return decodeHtml(input.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** WooCommerce sends prices as decimal strings; we store minor units. */
function toMinor(amount: string | number | undefined): number {
  const value = typeof amount === 'string' ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(value ?? NaN)) return 0;
  return Math.round((value as number) * 100);
}

function attrValue(product: WooProduct, matcher: RegExp): string | undefined {
  const hit = product.attributes.find((attr) => matcher.test(attr.name));
  return hit?.options?.[0];
}

function colourFromValue(value: string): ColorOption {
  const named: Record<string, string> = {
    black: '#23262B',
    ink: '#41444B',
    white: '#FCF8F8',
    paper: '#FCF8F8',
    cream: '#F3EDE4',
    stone: '#D9D2D3',
    grey: '#B9BBBF',
    gray: '#B9BBBF',
    green: '#2F4A3F',
    forest: '#2F4A3F',
    navy: '#232B3A',
    blue: '#2B4C7E',
    sand: '#C9BBAE',
    tan: '#C2A98F',
    brown: '#6B5644',
    red: '#7C3A3A',
  };
  const key = value.trim().toLowerCase();
  return {
    name: value.trim(),
    hex: named[key] ?? '#B9BBBF',
  };
}

function imagesFrom(product: WooProduct, fallbackAlt: string): ProductImage[] {
  if (!product.images.length) {
    return [{ src: '/assets/images/products/tee-heritage.jpg', alt: fallbackAlt }];
  }
  return product.images.map((image) => ({
    src: image.src,
    alt: image.alt?.trim() || image.name?.trim() || fallbackAlt,
  }));
}

function mapProduct(product: WooProduct): Product {
  const name = decodeHtml(product.name);
  const category = product.categories[0];
  const audienceRaw = (attrValue(product, /gender|audience/i) ?? 'unisex').toLowerCase();
  const audience: Product['audience'] =
    audienceRaw.includes('women') || audienceRaw.includes('female')
      ? 'women'
      : audienceRaw.includes('kid') || audienceRaw.includes('child')
        ? 'kids'
        : audienceRaw.includes('men') || audienceRaw.includes('male')
          ? 'men'
          : 'unisex';

  const sizeAttr = product.attributes.find((attr) => /size/i.test(attr.name));
  const sizes: SizeOption[] =
    sizeAttr?.options.map((label) => ({ label, inStock: product.stock_status !== 'outofstock' })) ?? [
      { label: 'One size', inStock: product.stock_status !== 'outofstock' },
    ];

  const colourAttr = product.attributes.find((attr) => /colou?r/i.test(attr.name));
  const colors = colourAttr?.options.map(colourFromValue) ?? [{ name: 'Natural', hex: '#D9D2D3' }];

  const shortDescription = stripHtml(product.short_description);
  const description = stripHtml(product.description);

  const details = description
    .split(/(?<=\.)\s+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 12 && line.length < 90)
    .slice(0, 4);

  const isSale = Boolean(product.sale_price) && toMinor(product.sale_price) < toMinor(product.regular_price);
  const stock = product.stock_quantity ?? (product.stock_status === 'instock' ? 25 : 0);

  return {
    id: product.id,
    remoteId: product.id,
    slug: product.slug,
    name,
    tagline: shortDescription || `${decodeHtml(category?.name ?? 'Kaze')} from the studio`,
    description: description || shortDescription,
    price: { amount: toMinor(product.price), currency: WC_CURRENCY },
    compareAtPrice: isSale ? { amount: toMinor(product.regular_price), currency: WC_CURRENCY } : undefined,
    rating: Number.parseFloat(product.average_rating) || 0,
    reviewCount: product.rating_count ?? 0,
    category: decodeHtml(category?.name ?? 'Studio'),
    categorySlug: category?.slug ?? 'studio',
    audience,
    badge: product.featured ? 'bestseller' : isSale ? 'sale' : undefined,
    colors,
    sizes,
    images: imagesFrom(product, name),
    details: details.length ? details : ['Made in small runs', 'Ships in 2 business days'],
    materials: attrValue(product, /material|fabric/i) ?? 'See product label for full composition.',
    care: 'Machine wash cold. Line dry. Warm iron on the reverse.',
    stock,
  };
}

/* -------------------------------------------------------------------------- */
/* Request                                                                    */
/* -------------------------------------------------------------------------- */

function endpoint(path: string, params: Record<string, string | number> = {}): string {
  const url = new URL(`${WP_URL}/wp-json/wc/v3/${path}`);
  url.searchParams.set('consumer_key', WC_KEY);
  url.searchParams.set('consumer_secret', WC_SECRET);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

async function wooGet<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(endpoint(path, params), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`[woo] ${path} failed (${response.status}): ${body.slice(0, 240)}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Reads a public JSON endpoint on the WordPress host, without consumer keys. */
async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`${url} failed (${response.status})`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

export async function fetchProducts(): Promise<Product[]> {
  const raw = await wooGet<WooProduct[]>('products', {
    per_page: 100,
    status: 'publish',
    orderby: 'date',
    order: 'desc',
  });
  const products = raw.map(mapProduct);
  await applyDisplayedRatings(products);
  return products;
}

export async function fetchProduct(slug: string): Promise<Product | null> {
  const raw = await wooGet<WooProduct[]>('products', { slug, per_page: 1 });
  if (!raw.length) return null;
  const product = mapProduct(raw[0]);
  await applyDisplayedRatings([product]);
  return product;
}

/**
 * Overrides each product's rating with the figures the review section shows.
 *
 * `wc/v3` reports `average_rating` and `rating_count` across every approved
 * review, but the storefront only displays reviews backed by a completed order.
 * Using the raw totals would let the header claim a rating that the list below
 * does not contain, and would put the same inflated number into the structured
 * data. The ratings route computes both from the same filtered list, so this
 * keeps the page internally consistent.
 *
 * A failure here is not fatal: the catalog still renders, and the ratings fall
 * back to WooCommerce's totals.
 */
async function applyDisplayedRatings(products: Product[]): Promise<void> {
  if (!products.length) return;

  let ratings: Record<string, { average?: number; count?: number }>;
  try {
    const data = await fetchJson<{ ratings?: Record<string, { average?: number; count?: number }> }>(
      `${WP_URL}/wp-json/kaze/v1/product-ratings`,
    );
    ratings = data.ratings ?? {};
  } catch (error) {
    console.warn(`[woo] Displayed ratings unavailable, using WooCommerce totals. ${(error as Error).message}`);
    return;
  }

  for (const product of products) {
    const entry = ratings[String(product.remoteId ?? product.id)];
    if (!entry) continue;
    product.rating = Number(entry.average ?? 0) || 0;
    product.reviewCount = Number(entry.count ?? 0) || 0;
  }
}

export async function fetchCategories(): Promise<Category[]> {
  const raw = await wooGet<Array<WooTerm & { description?: string; count?: number; image?: { src?: string } }>>(
    'products/categories',
    { per_page: 100, hide_empty: 'true' },
  );
  return raw.map((term) => ({
    slug: term.slug,
    name: decodeHtml(term.name),
    blurb: stripHtml(term.description) || `Shop ${decodeHtml(term.name).toLowerCase()}`,
    image: term.image?.src ?? demoCategories.find((c) => c.slug === term.slug)?.image,
    count: term.count ?? 0,
  }));
}

export async function fetchSiteInfo(): Promise<{ name: string; description: string } | null> {
  if (!WP_URL) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const response = await fetch(`${WP_URL}/wp-json`, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return null;
    const data = (await response.json()) as { name?: string; description?: string };
    return {
      name: decodeHtml(data.name) || 'Kaze',
      description: stripHtml(data.description) || '',
    };
  } catch {
    return null;
  }
}
