import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { cart } from '../../lib/cart-store';
import { money } from '../../lib/utils';
import type { CartLine } from '../../lib/types';

/**
 * Cart page: editable line items and a checkout hand off.
 * Reads the same store as the header drawer so both stay in sync.
 *
 * No shipping or tax figure is shown here. WooCommerce on this store has no
 * shipping zone and no tax rate configured, so any number would be invented. The
 * real total is calculated at checkout, once an address exists.
 */
export function CartView() {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return cart.subscribe(setLines);
  }, []);

  const currency = lines[0]?.currency ?? 'USD';
  const subtotal = lines.reduce((total, line) => total + line.price * line.quantity, 0);

  if (!mounted) {
    return (
      <div className="grid gap-10 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="space-y-4">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-[148px] animate-pulse rounded-[14px] bg-mist" />
          ))}
        </div>
        <div className="h-[260px] animate-pulse rounded-[14px] bg-mist" />
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[16px] border border-ink/10 bg-mist/40 px-6 py-20 text-center">
        <span className="grid size-16 place-items-center rounded-full bg-paper">
          <ShoppingBag className="size-7 text-ink-40" strokeWidth={1.4} aria-hidden="true" />
        </span>
        <h2 className="mt-5 font-display text-[22px] font-bold tracking-[-0.03em]">Your cart is empty</h2>
        <p className="mt-2 max-w-[300px] text-[13px] leading-relaxed text-ink-60">
          Nothing in here yet. Start with a heavyweight tee, then build the rest of the wardrobe.
        </p>
        <a href="/shop" className="btn btn-dark mt-7">
          Shop the collection
        </a>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[1.35fr_0.65fr] lg:gap-14">
      <div>
        <ul className="divide-y divide-ink/10 border-y border-ink/10">
          <AnimatePresence initial={false}>
            {lines.map((line) => (
              <motion.li
                key={line.key}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="flex gap-4 py-5 sm:gap-6">
                  <a href={`/product/${line.slug}`} className="shrink-0">
                    <img
                      src={line.image}
                      alt={line.name}
                      width={160}
                      height={200}
                      loading="lazy"
                      className="h-[124px] w-[100px] rounded-[12px] bg-mist object-cover sm:h-[148px] sm:w-[120px]"
                    />
                  </a>

                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <a
                          href={`/product/${line.slug}`}
                          className="font-display text-[15px] font-semibold tracking-[-0.02em] hover:underline underline-offset-4"
                        >
                          {line.name}
                        </a>
                        <p className="mt-1 text-[11.5px] text-ink-60">
                          Size <span className="text-ink-80">{line.size}</span>
                          <span className="mx-1.5 text-ink-20" aria-hidden="true">|</span>
                          Colour <span className="text-ink-80">{line.color}</span>
                        </p>
                      </div>
                      <span className="shrink-0 font-display text-[14px] font-semibold tabular-nums">
                        {money(line.price * line.quantity, line.currency)}
                      </span>
                    </div>

                    <div className="mt-auto flex items-center justify-between pt-4">
                      <div className="flex items-center rounded-full border border-ink/15">
                        <button
                          type="button"
                          onClick={() => cart.setQuantity(line.key, line.quantity - 1)}
                          className="grid size-8 place-items-center rounded-full transition-colors hover:bg-mist"
                          aria-label={`Decrease quantity of ${line.name}`}
                        >
                          <Minus className="size-3" strokeWidth={2} aria-hidden="true" />
                        </button>
                        <span className="min-w-7 text-center text-[12.5px] tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => cart.setQuantity(line.key, line.quantity + 1)}
                          className="grid size-8 place-items-center rounded-full transition-colors hover:bg-mist"
                          aria-label={`Increase quantity of ${line.name}`}
                        >
                          <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => cart.remove(line.key)}
                        className="flex items-center gap-1.5 text-[11.5px] text-ink-40 transition-colors hover:text-ink"
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                        <span className="hidden sm:inline">Remove</span>
                      </button>
                    </div>
                  </div>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <a href="/shop" className="text-[12px] underline underline-offset-4 hover:text-ink">Continue shopping</a>
          <button
            type="button"
            onClick={() => cart.clear()}
            className="text-[11.5px] text-ink-40 underline underline-offset-4 hover:text-ink"
          >
            Clear cart
          </button>
        </div>
      </div>

      <aside className="lg:sticky lg:top-[100px] lg:self-start">
        <div className="rounded-[16px] border border-ink/10 bg-mist/40 p-6">
          <h2 className="font-display text-[18px] font-bold tracking-[-0.03em]">Summary</h2>
          <dl className="mt-5 space-y-3 text-[12.5px]">
            <div className="flex justify-between font-display text-[15px] font-bold">
              <dt>Subtotal</dt>
              <dd className="tabular-nums" data-testid="cart-subtotal">
                {money(subtotal, currency)}
              </dd>
            </div>
          </dl>

          <a href="/checkout" className="btn btn-dark btn-block mt-6">
            Checkout
          </a>

          <div className="mt-4 flex items-center justify-center gap-2 text-[10.5px] text-ink-60">
            <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden="true">
              <path d="M4 7V5.5a4 4 0 0 1 8 0V7M3 7h10v7H3z" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
            Secure checkout, encrypted end to end
          </div>

          <p className="mt-4 text-center text-[10.5px] leading-relaxed text-ink-40">
            Delivery and tax are calculated at checkout for your address.
          </p>
        </div>
      </aside>
    </div>
  );
}
