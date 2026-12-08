import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Cookie } from 'lucide-react';

const STORAGE_KEY = 'kaze-cookie-notice-v1';

/**
 * Storage the storefront actually uses, and what it is for.
 *
 * This list is deliberately literal rather than the usual "we and our partners"
 * boilerplate. A notice that does not match what the code does is worse than no
 * notice: it teaches the customer to dismiss it without reading. Every entry
 * here corresponds to a key in `src/lib`.
 */
const STORAGE_ITEMS: Array<{ name: string; purpose: string; needed: boolean }> = [
  {
    name: 'Cart',
    purpose: 'Keeps the pieces you add in your bag, and the server cart WooCommerce prices.',
    needed: true,
  },
  {
    name: 'Sign in',
    purpose: 'Keeps you signed in for thirty days, so you are not asked for a password each visit.',
    needed: true,
  },
  {
    name: 'Notice dismissal',
    purpose: 'Remembers that you have seen this notice, so it does not reappear on every page.',
    needed: true,
  },
];

/**
 * Cookie and storage notice.
 *
 * Two decisions worth explaining:
 *
 * **Why a notice and not a consent gate.** Every key this storefront writes is
 * strictly necessary: the bag, the session, and the record that you dismissed
 * this notice. There is no analytics, advertising or third party tracking to
 * consent to, so a blocking "Accept all" wall would be theatre. The notice tells
 * the customer what is stored and offers a way to clear it. If tracking is ever
 * added, this must become a real consent gate first.
 *
 * **Why clearing signs you out.** "Clear" removes the cart and the session
 * rather than only hiding the banner, because a button labelled "clear" that
 * leaves everything in place would be a lie. The copy says so before it happens.
 */
export function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === 'dismissed') return;
    } catch {
      // Storage blocked. Show the notice; the customer can still dismiss it for
      // this page view.
    }
    // Wait a moment so the notice does not compete with the page's first paint.
    const timer = window.setTimeout(() => setVisible(true), 900);
    return () => window.clearTimeout(timer);
  }, []);

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, 'dismissed');
    } catch {
      /* storage blocked; it will show again next page */
    }
    setVisible(false);
  };

  const clear = () => {
    try {
      const keys: string[] = [];
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        // Only this storefront's own keys. Wiping the whole origin would take
        // out anything else the site stores and is not what the button promises.
        if (key && key.startsWith('kaze-')) keys.push(key);
      }
      keys.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      /* storage blocked; nothing to clear */
    }
    // The session and cart both live in storage, so a reload is the honest way
    // to show the result: signed out, empty bag, notice back.
    window.location.reload();
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="region"
          aria-label="Cookies and stored data"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-3 bottom-3 z-[120] mx-auto max-w-[560px] rounded-[16px] border border-ink/12 bg-paper p-5 shadow-[0_24px_60px_-30px_rgba(65,68,75,0.5)] sm:inset-x-auto sm:left-6 sm:bottom-6 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-mist text-ink">
              <Cookie className="size-4" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[14px] font-bold tracking-[-0.02em]">
                This site stores a few things on your device
              </h2>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-60">
                No analytics, no advertising, no third party tracking. Only what the store needs
                to work:
              </p>

              <ul className="mt-3 space-y-1.5">
                {STORAGE_ITEMS.map((item) => (
                  <li key={item.name} className="text-[11px] leading-relaxed text-ink-60">
                    <span className="font-medium text-ink-80">{item.name}.</span> {item.purpose}
                  </li>
                ))}
              </ul>

              <p className="mt-3 text-[11px] leading-relaxed text-ink-60">
                You stay signed in for thirty days, until you sign out or clear this data. Clearing
                it will empty your bag and sign you out.
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button type="button" onClick={dismiss} className="btn btn-dark !px-5 !py-2.5 !text-[11.5px]">
                  Got it
                </button>
                <button
                  type="button"
                  onClick={clear}
                  className="rounded-full px-3 py-2 text-[11px] text-ink-60 underline underline-offset-4 transition-colors hover:text-ink"
                >
                  Clear stored data
                </button>
                <a
                  href="/info/privacy"
                  className="rounded-full px-3 py-2 text-[11px] text-ink-60 underline underline-offset-4 transition-colors hover:text-ink"
                >
                  Read more
                </a>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
