import { useEffect, useRef } from 'react';

/**
 * Shared behaviour for the header overlays (mobile menu, search, cart).
 *
 * Every overlay needs the same four things, and each one being hand rolled is
 * how the cart drawer ended up with Escape and scroll lock while the mobile menu
 * and search overlay had neither:
 *
 * 1. Escape closes.
 * 2. The page behind cannot scroll.
 * 3. Tab stays inside the panel instead of walking into the header behind it.
 * 4. Focus returns to the control that opened it.
 *
 * Attach the returned ref to the panel element (not the backdrop), and give the
 * panel `role="dialog"` plus `aria-modal="true"`.
 */
export function useOverlay(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLElement | null>(null);

  // Kept in a ref so a caller passing an inline arrow does not re-run the effect
  // on every render, which would steal focus repeatedly while typing.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = 'hidden';

    const focusable = (): HTMLElement[] => {
      const panel = panelRef.current;
      if (!panel) return [];
      const selector =
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      // `getClientRects()` filters out hidden elements, which a plain query
      // cannot do: the closed state of a nested menu is still in the DOM.
      return Array.from(panel.querySelectorAll<HTMLElement>(selector)).filter(
        (element) => element.getClientRects().length > 0,
      );
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = panelRef.current?.contains(active ?? null) ?? false;

      if (event.shiftKey && (!inside || active === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);

    // Move focus into the panel, unless the caller already did it (the search
    // input uses autoFocus, and overriding that would focus the close button).
    const timer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (panel?.contains(document.activeElement)) return;
      const [first] = focusable();
      (first ?? panel)?.focus();
    }, 0);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(timer);
      root.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open]);

  return panelRef;
}
