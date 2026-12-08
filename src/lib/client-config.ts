/**
 * Configuration for code that runs in the browser.
 *
 * Astro only inlines environment variables prefixed with `PUBLIC_` into the
 * client bundle. The build-time modules (`woocommerce.ts`) read `WP_URL`
 * directly on the server, but anything shipped to the browser has to come from
 * `PUBLIC_WP_URL` instead, or it reads as undefined and auth silently fails.
 *
 * Only put values here that are safe for a visitor to see. The WooCommerce
 * consumer key and secret must never be referenced from this module.
 */

const rawUrl = String(import.meta.env.PUBLIC_WP_URL ?? '');

/** WordPress base URL without a trailing slash, or '' when unset. */
export const WP_URL = rawUrl.replace(/\/+$/, '');
