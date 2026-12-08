/**
 * Normalised storefront types.
 *
 * Both the demo catalog and the WooCommerce adapter map into these shapes so
 * pages/components never touch raw API payloads.
 */

export interface Money {
  /** Price in minor units (cents), keeps maths exact. */
  amount: number;
  /** ISO 4217 code. */
  currency: string;
}

export interface ProductImage {
  src: string;
  alt: string;
  width?: number;
  height?: number;
}

export interface ColorOption {
  /** Display name, e.g. "Ink". */
  name: string;
  /** Hex used for the swatch chip. */
  hex: string;
  /** Optional second hex for two tone swatches. */
  hexAlt?: string;
  /** Optional product image override for this colourway. */
  image?: string;
}

export interface SizeOption {
  label: string;
  /** WooCommerce variation id once wired to a live store. */
  id?: number;
  inStock: boolean;
}

export interface Product {
  id: number;
  slug: string;
  name: string;
  /** Short subtitle shown under the product name. */
  tagline: string;
  description: string;
  price: Money;
  compareAtPrice?: Money;
  rating: number;
  reviewCount: number;
  category: string;
  categorySlug: string;
  audience: 'men' | 'women' | 'kids' | 'unisex';
  badge?: 'new' | 'bestseller' | 'limited' | 'sale';
  colors: ColorOption[];
  sizes: SizeOption[];
  images: ProductImage[];
  /** Editorial details shown on the product page. */
  details: string[];
  materials: string;
  care: string;
  stock: number;
  /** WooCommerce product id, present when the live adapter is used. */
  remoteId?: number;
}

export interface Category {
  slug: string;
  name: string;
  /** Short line shown on category tiles. */
  blurb: string;
  image?: string;
  /** Product count, filled in by the store layer. */
  count?: number;
}

export interface CartLine {
  /** Stable key built from product + size + colour. */
  key: string;
  productId: number;
  slug: string;
  name: string;
  price: number;
  currency: string;
  image: string;
  size: string;
  color: string;
  colorHex: string;
  quantity: number;
}

export interface SiteInfo {
  name: string;
  description: string;
  url: string;
}

/** A signed in customer, shaped from the WordPress user record. */
export interface AuthUser {
  id: number;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  displayName: string;
}

export interface StoreSettings {
  currency: string;
  announcement: string;
}
