/**
 * Store notice client.
 *
 * The announcement text lives in WooCommerce (Appearance > Customize >
 * WooCommerce > Store Notice) rather than in `src/config.ts`, so it can be
 * changed from wp-admin without a rebuild. WordPress cannot render the notice
 * itself: WooCommerce hooks it to `wp_body_open`, which only fires inside the
 * active theme, and this storefront is a static Astro build that never loads
 * that theme. `/kaze/v1/store-notice` exposes the same option instead.
 */
import { WP_URL } from './client-config';

export interface StoreNotice {
  /** True when WooCommerce has the notice switched on and it has text. */
  enabled: boolean;
  /** Plain text, already stripped of markup and decoded. */
  text: string;
  /**
   * ISO 8601 deadline for the promotion, or `null` when nothing actually expires.
   *
   * Only set when a coupon mentioned in the notice really does expire, so the
   * countdown cannot show a deadline that does not exist.
   */
  endsAt: string | null;
}

/**
 * Deduplicates concurrent calls within a single page load.
 *
 * Deliberately **not** persisted to storage. An earlier version cached the
 * notice in `sessionStorage` for a minute, which meant an editor who changed the
 * text and refreshed still saw the old banner, and turning the notice off left
 * it on screen. A cached banner is worse than a request per page view: the
 * payload is one short string, and being correct the moment you reload is the
 * entire point of moving the text into wp-admin.
 */
let inFlight: Promise<StoreNotice | null> | null = null;

/**
 * Fetches the store notice.
 *
 * Returns `null` when WordPress cannot be reached or answers with something
 * unexpected. The caller keeps its built-in text in that case: a WordPress
 * outage should not leave a blank bar at the top of every page.
 */
export async function fetchStoreNotice(): Promise<StoreNotice | null> {
  if (!WP_URL) return null;
  if (inFlight) return inFlight;

  const request = (async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);

      const response = await fetch(`${WP_URL}/wp-json/kaze/v1/store-notice`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      if (!response.ok) return null;

      const data = (await response.json()) as { enabled?: unknown; text?: unknown; ends_at?: unknown };
      if (typeof data.enabled !== 'boolean' || typeof data.text !== 'string') return null;

      return {
        enabled: data.enabled,
        text: data.text,
        endsAt: typeof data.ends_at === 'string' ? data.ends_at : null,
      };
    } catch {
      return null;
    } finally {
      // Allow a later call on the same page to retry, so a transient failure
      // does not stick for the life of the tab.
      inFlight = null;
    }
  })();

  inFlight = request;
  return request;
}
