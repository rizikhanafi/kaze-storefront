import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { cart } from '../../lib/cart-store';
import { money } from '../../lib/utils';
import { Portal } from '../ui/Portal';
import { useOverlay } from '../ui/useOverlay';
import type { CartLine } from '../../lib/types';

/**
 * Header cart trigger plus slide over drawer.
 * One island so the badge and the panel share a single subscription.
 *
 * The drawer deliberately shows no shipping figure or "away from free shipping"
 * bar. WooCommerce on this store has no shipping zone and no tax rate, so any
 * number here would be invented: the real total is only known once an address
 * exists, which is what checkout does. Guessing in the drawer is how the
 * storefront previously displayed a total the store would never charge.
 */
export function CartWidget() {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const panelRef = useOverlay(open, () => setOpen(false));

  useEffect(() => {
    setMounted(true);
    const unsubscribe = cart.subscribe(setLines);
    const onOpen = () => setOpen(true);
    window.addEventListener('kaze:open-cart', onOpen);
    return () => {
      unsubscribe();
      window.removeEventListener('kaze:open-cart', onOpen);
    };
  }, []);

  const count = lines.reduce((total, line) => total + line.quantity, 0);
  const subtotal = lines.reduce((total, line) => total + line.price * line.quantity, 0);
  const currency = lines[0]?.currency ?? 'USD';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative grid size-10 place-items-center rounded-full text-ink transition-colors duration-300 hover:bg-mist"
        aria-label={`Open cart, ${count} item${count === 1 ? '' : 's'}`}
      >
        <ShoppingBag className="size-[19px]" strokeWidth={1.6} aria-hidden="true" />
        {mounted && count > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-ink px-1 text-[10px] font-semibold leading-[18px] text-paper">
            {count}
          </span>
        )}
      </button>

      <Portal>
      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-[90] flex justify-end"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <button
              type="button"
              aria-label="Close cart"
              onClick={() => setOpen(false)}
              className="absolute inset-0 cursor-default bg-ink/35 backdrop-blur-[2px]"
            />
            <motion.aside
              ref={panelRef as React.Ref<HTMLElement>}
              role="dialog"
              aria-modal="true"
              aria-label="Shopping cart"
              tabIndex={-1}
              className="relative flex h-full w-full max-w-[420px] flex-col bg-paper shadow-[-24px_0_60px_-30px_rgba(65,68,75,0.45)] outline-none"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            >
              <header className="flex items-center justify-between border-b border-ink/10 px-6 py-5">
                <div>
                  <p className="eyebrow">Your bag</p>
                  <h2 className="mt-1 font-display text-[22px] font-bold tracking-[-0.03em]">
                    {count === 0 ? 'Nothing yet' : `${count} item${count === 1 ? '' : 's'}`}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="grid size-9 place-items-center rounded-full border border-ink/15 transition-colors hover:border-ink/40"
                  aria-label="Close cart"
                >
                  <X className="size-4" strokeWidth={1.7} aria-hidden="true" />
                </button>
              </header>

              {lines.length > 0 && (
                <div className="border-b border-ink/10 px-6 py-4">
                  <p className="text-[12px] leading-relaxed text-ink-60">
                    Shipping and tax are calculated at checkout for your address.
                  </p>
                </div>
              )}

              <div className="flex-1 overflow-y-auto px-6">
                {lines.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-4 py-16 text-center">
                    <span className="grid size-14 place-items-center rounded-full bg-mist">
                      <ShoppingBag className="size-6 text-ink-40" strokeWidth={1.4} aria-hidden="true" />
                    </span>
                    <p className="max-w-[220px] text-[13px] leading-relaxed text-ink-60">
                      Your bag is empty. Start with a tee and build from there.
                    </p>
                    <a href="/shop" className="btn btn-dark mt-1">
                      Shop all
                    </a>
                  </div>
                ) : (
                  <ul className="divide-y divide-ink/10">
                    {lines.map((line) => (
                      <li key={line.key} className="flex gap-4 py-5">
                        <a href={`/product/${line.slug}`} className="shrink-0">
                          <img
                            src={line.image}
                            alt={line.name}
                            width={84}
                            height={104}
                            loading="lazy"
                            className="h-[104px] w-[84px] rounded-[10px] bg-mist object-cover"
                          />
                        </a>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <div className="flex items-start justify-between gap-3">
                            <a
                              href={`/product/${line.slug}`}
                              className="font-display text-[13.5px] font-semibold leading-snug hover:underline"
                            >
                              {line.name}
                            </a>
                            <span className="shrink-0 text-[13px] font-medium tabular-nums">
                              {money(line.price * line.quantity, line.currency)}
                            </span>
                          </div>
                          <p className="mt-1 text-[11.5px] text-ink-60">
                            {line.size} · {line.color}
                          </p>
                          <div className="mt-auto flex items-center justify-between pt-3">
                            <div className="flex items-center rounded-full border border-ink/15">
                              <button
                                type="button"
                                onClick={() => cart.setQuantity(line.key, line.quantity - 1)}
                                className="grid size-7 place-items-center rounded-full transition-colors hover:bg-mist"
                                aria-label={`Decrease quantity of ${line.name}`}
                              >
                                <Minus className="size-3" strokeWidth={2} aria-hidden="true" />
                              </button>
                              <span className="min-w-6 text-center text-[12px] tabular-nums">{line.quantity}</span>
                              <button
                                type="button"
                                onClick={() => cart.setQuantity(line.key, line.quantity + 1)}
                                className="grid size-7 place-items-center rounded-full transition-colors hover:bg-mist"
                                aria-label={`Increase quantity of ${line.name}`}
                              >
                                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => cart.remove(line.key)}
                              className="grid size-7 place-items-center rounded-full text-ink-40 transition-colors hover:bg-mist hover:text-ink"
                              aria-label={`Remove ${line.name}`}
                            >
                              <Trash2 className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {lines.length > 0 && (
                <footer className="border-t border-ink/10 px-6 pb-6 pt-5">
                  <dl className="space-y-2 text-[12.5px]">
                    <div className="flex justify-between font-display text-[14px] font-semibold">
                      <dt>Subtotal</dt>
                      <dd className="tabular-nums">{money(subtotal, currency)}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-ink-40">
                    Delivery and tax are added at checkout.
                  </p>
                  <a
                    href="/checkout"
                    onClick={() => setOpen(false)}
                    className="btn btn-dark btn-block mt-4"
                  >
                    Checkout
                  </a>
                  <a
                    href="/cart"
                    onClick={() => setOpen(false)}
                    className="mt-2 block text-center text-[11.5px] text-ink-60 underline underline-offset-4 hover:text-ink"
                  >
                    View full cart
                  </a>
                </footer>
              )}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
      </Portal>
    </>
  );
}

/** Imperative helper used by product pages after adding an item. */
export function openCart() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('kaze:open-cart'));
}
