import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, Search, X } from 'lucide-react';
import { CartWidget } from '../shop/CartWidget';
import { AccountMenu } from './AccountMenu';
import { MobileAccountLink } from './MobileAccountLink';
import { Portal } from '../ui/Portal';
import { useOverlay } from '../ui/useOverlay';

interface NavItem {
  label: string;
  href: string;
}

interface Props {
  items: NavItem[];
  /** Current pathname, used to mark the active nav item. */
  pathname: string;
  /** Real category slugs, so the search suggestions are not invented. */
  searchTerms: string[];
}

/** True when `href` is the current page or an ancestor of it. */
function isActive(href: string, pathname: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Header island: scroll state, mobile menu, search overlay and cart.
 * Sticky, with a hairline that only appears once the page moves.
 */
export function HeaderBar({ items, pathname, searchTerms }: Props) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const menuRef = useOverlay(menuOpen, () => setMenuOpen(false));
  const searchRef = useOverlay(searchOpen, () => setSearchOpen(false));

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const submitSearch = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    // `/shop` reads `q` and filters the grid, so this now lands on results.
    window.location.href = `/shop?q=${encodeURIComponent(value)}`;
  };

  return (
    <header
      className={`sticky top-0 z-[70] bg-paper/90 backdrop-blur-md transition-shadow duration-300 ${
        scrolled ? 'shadow-[0_1px_0_0_rgba(65,68,75,0.10)]' : ''
      }`}
    >
      <div className="shell flex h-[68px] items-center justify-between gap-4 md:h-[76px]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="grid size-10 place-items-center rounded-full text-ink transition-colors hover:bg-mist md:hidden"
            aria-label="Open menu"
            aria-expanded={menuOpen}
          >
            <Menu className="size-5" strokeWidth={1.6} aria-hidden="true" />
          </button>
          <a href="/" className="group flex items-center gap-2.5" aria-label="Kaze home">
            <span className="grid size-8 place-items-center rounded-full border border-ink/70 transition-colors duration-300 group-hover:bg-ink md:size-9">
              <svg
                viewBox="0 0 24 24"
                className="size-3.5 text-ink transition-colors duration-300 group-hover:text-paper md:size-4"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 4v16M8 12.4l7.4-8.4M8 12.4l7.4 7.6"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="font-display text-[16px] font-bold tracking-[-0.03em] text-ink md:text-[17px]">
              Kaze
            </span>
          </a>
        </div>

        <nav className="hidden items-center gap-8 md:flex" aria-label="Primary">
          {items.map((item) => {
            const current = isActive(item.href, pathname);
            return (
              <a
                key={item.href}
                href={item.href}
                aria-current={current ? 'page' : undefined}
                className={`group relative text-[13px] font-medium transition-colors hover:text-ink ${
                  current ? 'text-ink' : 'text-ink-80'
                }`}
              >
                {item.label}
                <span
                  className={`absolute -bottom-1 left-0 h-px bg-ink transition-all duration-300 ${
                    current ? 'w-full' : 'w-0 group-hover:w-full'
                  }`}
                />
              </a>
            );
          })}
        </nav>

        <div className="flex items-center gap-0.5 md:gap-1">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="grid size-10 place-items-center rounded-full text-ink transition-colors hover:bg-mist"
            aria-label="Search products"
          >
            <Search className="size-[18px]" strokeWidth={1.7} aria-hidden="true" />
          </button>
          <CartWidget />
          <AccountMenu />
        </div>
      </div>

      {/* Mobile menu */}
      <Portal>
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            className="fixed inset-0 z-[95] md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
              className="absolute inset-0 bg-ink/35 backdrop-blur-[2px]"
            />
            <motion.nav
              ref={menuRef as React.Ref<HTMLElement>}
              role="dialog"
              aria-modal="true"
              aria-label="Site menu"
              tabIndex={-1}
              className="absolute inset-y-0 left-0 flex w-[86%] max-w-[340px] flex-col bg-paper px-6 py-6 outline-none"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-[16px] font-bold tracking-[-0.03em]">
                  Kaze
                </span>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="grid size-9 place-items-center rounded-full border border-ink/15"
                  aria-label="Close menu"
                >
                  <X className="size-4" strokeWidth={1.7} aria-hidden="true" />
                </button>
              </div>
              <ul className="mt-10 space-y-1">
                {items.map((item, index) => {
                  const current = isActive(item.href, pathname);
                  return (
                    <motion.li
                      key={item.href}
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.08 + index * 0.05, duration: 0.4 }}
                    >
                      <a
                        href={item.href}
                        aria-current={current ? 'page' : undefined}
                        className={`flex items-center justify-between border-b border-ink/10 py-3.5 font-display text-[19px] font-semibold tracking-[-0.02em] ${
                          current ? 'text-ink' : 'text-ink-80'
                        }`}
                      >
                        {item.label}
                        {current && (
                          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-40">
                            Here
                          </span>
                        )}
                      </a>
                    </motion.li>
                  );
                })}
              </ul>
              <div className="mt-auto space-y-3 pt-8">
                <MobileAccountLink />
                <a href="/cart" className="btn btn-dark btn-block">
                  View cart
                </a>
              </div>
            </motion.nav>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Search overlay */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            className="fixed inset-0 z-[95]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
          >
            <button
              type="button"
              aria-label="Close search"
              onClick={() => setSearchOpen(false)}
              className="absolute inset-0 bg-ink/35 backdrop-blur-[3px]"
            />
            <motion.div
              ref={searchRef as React.Ref<HTMLDivElement>}
              role="dialog"
              aria-modal="true"
              aria-label="Search the store"
              className="relative mx-auto mt-24 w-[calc(100%-40px)] max-w-[620px] rounded-[22px] bg-paper p-6 shadow-[0_40px_80px_-40px_rgba(65,68,75,0.55)] md:mt-32 md:p-8"
              initial={{ opacity: 0, y: -18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="flex items-center justify-between">
                <p className="eyebrow">Search the store</p>
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="grid size-8 place-items-center rounded-full border border-ink/15"
                  aria-label="Close search"
                >
                  <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={submitSearch} className="mt-5 flex items-center gap-2 border-b border-ink/20 pb-3">
                <Search className="size-5 shrink-0 text-ink-40" strokeWidth={1.6} aria-hidden="true" />
                <input
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Try heavyweight tee, denim, hoodie"
                  className="w-full bg-transparent text-[16px] outline-none placeholder:text-ink-40"
                  aria-label="Search query"
                />
                <button type="submit" className="btn btn-dark !px-4 !py-2 !text-[12px]">
                  Search
                </button>
              </form>
              {searchTerms.length > 0 && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {searchTerms.map((term) => (
                    <a
                      key={term}
                      href={`/shop?q=${encodeURIComponent(term)}`}
                      className="rounded-full border border-ink/15 px-3.5 py-1.5 text-[12px] text-ink-80 transition-colors hover:border-ink hover:text-ink"
                    >
                      {term}
                    </a>
                  ))}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </Portal>
    </header>
  );
}
