/**
 * Single entry point for store data used by pages.
 *
 * Live WooCommerce when credentials exist, demo catalog otherwise. Every
 * function returns the same normalised shapes, so switching is a .env change.
 */
import { demoCategories, demoProducts } from './catalog';
import { store } from '../config';
import type { Category, Money, Product, SiteInfo } from './types';
import { fetchCategories, fetchProduct, fetchProducts, fetchSiteInfo, isLiveStore } from './woocommerce';

/**
 * Product list cache.
 *
 * A build reads the catalog many times, so it is cached for the whole build. The
 * dev server is long lived, though, and an eternal cache meant edited products
 * and rating changes never appeared until it was restarted. In development the
 * cache expires, so a refresh picks up changes.
 */
const CACHE_TTL_MS = import.meta.env.DEV ? 5_000 : Number.POSITIVE_INFINITY;

let productsPromise: Promise<Product[]> | null = null;
let productsCachedAt = 0;

export function getProducts(): Promise<Product[]> {
  const stale = Date.now() - productsCachedAt > CACHE_TTL_MS;
  if (!productsPromise || stale) {
    productsCachedAt = Date.now();
    productsPromise = (isLiveStore ? fetchProducts() : Promise.resolve(demoProducts)).catch((error) => {
      console.warn(`[store] Falling back to the demo catalog. ${(error as Error).message}`);
      return demoProducts;
    });
  }
  return productsPromise;
}

export async function getProduct(slug: string): Promise<Product | null> {
  if (isLiveStore) {
    try {
      const live = await fetchProduct(slug);
      if (live) return live;
    } catch (error) {
      console.warn(`[store] Live product lookup failed. ${(error as Error).message}`);
    }
  }
  const all = await getProducts();
  return all.find((product) => product.slug === slug) ?? null;
}

export async function getCategories(): Promise<Category[]> {
  if (isLiveStore) {
    try {
      const live = await fetchCategories();
      if (live.length) return live;
    } catch (error) {
      console.warn(`[store] Live categories failed. ${(error as Error).message}`);
    }
  }
  return demoCategories;
}

export async function getSiteInfo(): Promise<SiteInfo> {
  const live = await fetchSiteInfo();
  return {
    name: live?.name || 'Kaze',
    description:
      live?.description ||
      'Kaze is a small studio label making considered everyday clothing. Heavy cotton tees, honest denim and outerwear built to last.',
    url: String(import.meta.env.SITE_URL || 'https://kaze.example.com'),
  };
}

/* -------------------------------------------------------------------------- */
/* Selectors                                                                  */
/* -------------------------------------------------------------------------- */

export const bySlug = (products: Product[], slug: string) => products.filter((p) => p.categorySlug === slug);

export const byAudience = (products: Product[], audience: string) =>
  products.filter((p) => p.audience === audience || p.audience === 'unisex');

export const featured = (products: Product[], count = 8) => products.slice(0, count);

export const onSale = (products: Product[]) => products.filter((p) => p.compareAtPrice);

export const newest = (products: Product[], count = 4) => products.slice(0, count);

export function related(products: Product[], product: Product, count = 4): Product[] {
  const sameCategory = products.filter(
    (p) => p.id !== product.id && p.categorySlug === product.categorySlug,
  );
  const rest = products.filter((p) => p.id !== product.id && p.categorySlug !== product.categorySlug);
  return [...sameCategory, ...rest].slice(0, count);
}

/* -------------------------------------------------------------------------- */
/* Formatting                                                                 */
/* -------------------------------------------------------------------------- */

export function formatMoney(money: Money, options: { withCents?: boolean } = {}): string {
  const { withCents = false } = options;
  const value = money.amount / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: money.currency,
    minimumFractionDigits: withCents || value % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatAmount(amount: number, currency = store.currency): string {
  return formatMoney({ amount, currency });
}

export const isLive = isLiveStore;
