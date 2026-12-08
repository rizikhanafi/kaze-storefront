import { useEffect } from 'react';
import { fetchProfile, refreshSession } from '../../lib/auth';
import { session } from '../../lib/auth-store';

/**
 * How often the token may be renewed. The token itself lasts thirty days, so
 * renewing once a day is plenty: it only has to happen more often than the
 * token expires, and each renewal writes to localStorage.
 */
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;
const LAST_RENEWED_KEY = 'kaze-session-renewed-at';

function lastRenewedAt(): number {
  try {
    return Number(window.localStorage.getItem(LAST_RENEWED_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

function markRenewed() {
  try {
    window.localStorage.setItem(LAST_RENEWED_KEY, String(Date.now()));
  } catch {
    /* storage blocked; the session still works for this page */
  }
}

/**
 * Keeps a signed in session alive without any visible UI.
 *
 * Mounted once per page in `Base.astro`. Three things happen here:
 *
 * 1. **Verify.** A stored token may have expired or been revoked while the tab
 *    was closed, so it is checked against WordPress. Only a rejection ends the
 *    session; a network failure leaves it alone, because signing someone out over
 *    a dropped connection is worse than a stale token.
 *
 * 2. **Slide.** A valid token is traded for a fresh one, so the thirty day
 *    window restarts while the customer is active. Without this a shopper who
 *    visits weekly would be signed out after thirty days regardless of how often
 *    they shop.
 *
 * 3. **Repeat.** Renewal is attempted again when the tab regains focus, so a
 *    session left open in a background tab does not silently age out. A
 *    timestamp in localStorage throttles it to once a day, since every renewal
 *    is a network round trip and a new token write.
 *
 * The session only ends when the customer signs out, or when they clear the
 * browser's cookies and site data for this origin.
 */
export function SessionKeeper() {
  useEffect(() => {
    let cancelled = false;

    const run = async (token: string) => {
      try {
        const profile = await fetchProfile(token);
        if (cancelled) return;

        // `null` means WordPress rejected the token: the session is over.
        if (profile === null) {
          session.signOut();
          return;
        }

        // Slide the expiry, but not on every page view.
        if (Date.now() - lastRenewedAt() < RENEW_AFTER_MS) return;

        const renewed = await refreshSession(token);
        if (cancelled) return;

        if (renewed === null) {
          // The store refuses to renew: the session is genuinely over.
          session.signOut();
          return;
        }

        session.refreshToken(renewed.token);
        markRenewed();
      } catch {
        // Store unreachable. Keep the session and try again on the next page
        // view or focus; nothing here should sign anyone out.
      }
    };

    const current = session.current;
    if (current.token) void run(current.token);

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const token = session.token;
      if (token) void run(token);
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return null;
}
