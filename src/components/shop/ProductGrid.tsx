import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { ProductCard } from './ProductCard';
import type { Product } from '../../lib/types';

interface Filter {
  label: string;
  value: string;
}

interface Props {
  products: Product[];
  filters: Filter[];
  initialFilter?: string;
  columns?: 3 | 4;
  /**
   * Enables the search box. Off by default so a collection page stays a
   * browsing surface; the shop index turns it on because that is where the
   * header's search box lands.
   */
  searchable?: boolean;
}

type SortKey = 'featured' | 'price-asc' | 'price-desc' | 'rating';

const sortLabels: Record<SortKey, string> = {
  featured: 'Featured',
  'price-asc': 'Price, low to high',
  'price-desc': 'Price, high to low',
  rating: 'Top rated',
};

/** Case and accent insensitive, so "tee" matches "Tee" and "cafe" matches "café". */
function normalise(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Scores a product against a query, or returns 0 for no match.
 *
 * Name and tagline outrank category and description, so searching "hoodie"
 * surfaces the hoodies before a tee whose description happens to mention one.
 * Colour names are searchable too, since "ink hoodie" is how a shopper thinks
 * about a product whose colourway is called Ink.
 */
function scoreProduct(product: Product, terms: string[]): number {
  const name = normalise(product.name);
  const tagline = normalise(product.tagline);
  const category = normalise(product.category);
  const description = normalise(product.description);
  const colors = normalise(product.colors.map((color) => color.name).join(' '));

  let score = 0;
  for (const term of terms) {
    let hit = 0;
    if (name.startsWith(term)) hit = 5;
    else if (name.includes(term)) hit = 4;
    else if (tagline.includes(term)) hit = 3;
    else if (category.includes(term)) hit = 2;
    else if (colors.includes(term)) hit = 2;
    else if (description.includes(term)) hit = 1;
    // Every term must match something, so "black hoodie" does not return all
    // hoodies plus everything black.
    if (hit === 0) return 0;
    score += hit;
  }
  return score;
}

/**
 * Collection grid: animated filter pills, sort control and staggered results.
 * Filtering happens client side so the page stays fully static.
 */
export function ProductGrid({
  products,
  filters,
  initialFilter = 'all',
  columns = 4,
  searchable = false,
}: Props) {
  const [active, setActive] = useState(initialFilter);
  const [sort, setSort] = useState<SortKey>('featured');
  const [sortOpen, setSortOpen] = useState(false);
  const [query, setQuery] = useState('');

  /**
   * The header's search box submits to `/shop?q=...`, so the query has to be
   * read from the URL. It lives in an effect rather than in the initial state
   * because this component is an island: reading `window` during render would
   * produce different HTML on the server and on the client.
   */
  useEffect(() => {
    if (!searchable) return;
    const params = new URLSearchParams(window.location.search);
    setQuery(params.get('q') ?? '');
  }, [searchable]);

  // Mirror the query into the URL so a search is shareable and survives reload.
  useEffect(() => {
    if (!searchable) return;
    const trimmed = query.trim();
    const url = new URL(window.location.href);
    if (trimmed) url.searchParams.set('q', trimmed);
    else url.searchParams.delete('q');
    window.history.replaceState(null, '', url.toString());
  }, [query, searchable]);

  const terms = useMemo(
    () => normalise(query).split(/\s+/).filter(Boolean),
    [query],
  );

  const visible = useMemo(() => {
    const byCategory =
      active === 'all' ? products : products.filter((product) => product.categorySlug === active);

    // Search applies on top of the category pills, so a shopper can search
    // within a category rather than having the two controls fight each other.
    const filtered =
      terms.length === 0
        ? byCategory
        : byCategory
            .map((product) => ({ product, score: scoreProduct(product, terms) }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score)
            .map((entry) => entry.product);

    const sorted = [...filtered];
    switch (sort) {
      case 'price-asc':
        sorted.sort((a, b) => a.price.amount - b.price.amount);
        break;
      case 'price-desc':
        sorted.sort((a, b) => b.price.amount - a.price.amount);
        break;
      case 'rating':
        sorted.sort((a, b) => b.rating - a.rating);
        break;
      default:
        break;
    }
    return sorted;
  }, [products, active, sort, terms]);

  const gridClass =
    columns === 3
      ? 'grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 lg:grid-cols-3'
      : 'grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 lg:grid-cols-3 xl:grid-cols-4';

  return (
    <div>
      {searchable && (
        <div className="mb-5">
          <label htmlFor="product-search" className="sr-only">
            Search products
          </label>
          <div className="flex items-center gap-3 rounded-full border border-ink/15 bg-paper px-4 py-3 transition-colors focus-within:border-ink/40">
            <Search className="size-4 shrink-0 text-ink-40" strokeWidth={1.7} aria-hidden="true" />
            <input
              id="product-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search the collection"
              className="w-full bg-transparent text-[13px] outline-none placeholder:text-ink-40"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="grid size-6 shrink-0 place-items-center rounded-full text-ink-40 transition-colors hover:bg-mist hover:text-ink"
                aria-label="Clear search"
              >
                <X className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4 border-b border-ink/10 pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 py-1">
          <button
            type="button"
            onClick={() => setActive('all')}
            className={`relative shrink-0 rounded-full px-4 py-2 text-[12.5px] font-medium transition-colors duration-300 ${
              active === 'all' ? 'text-paper' : 'text-ink-80 hover:text-ink'
            }`}
          >
            {active === 'all' && (
              <motion.span
                layoutId="filter-pill"
                className="absolute inset-0 rounded-full bg-ink"
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              />
            )}
            <span className="relative">All</span>
          </button>
          {filters.map((filter) => {
            const isActive = active === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                onClick={() => setActive(filter.value)}
                className={`relative shrink-0 rounded-full border px-4 py-2 text-[12.5px] font-medium transition-colors duration-300 ${
                  isActive
                    ? 'border-ink text-paper'
                    : 'border-ink/15 text-ink-80 hover:border-ink/40 hover:text-ink'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="filter-pill"
                    className="absolute inset-0 rounded-full bg-ink"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  />
                )}
                <span className="relative">{filter.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 lg:justify-end">
          <p className="text-[11.5px] text-ink-60">
            <span className="tabular-nums">{visible.length}</span>{' '}
            {terms.length > 0 ? (visible.length === 1 ? 'result' : 'results') : 'items'}
          </p>
          <div className="relative">
            <button
              type="button"
              onClick={() => setSortOpen((open) => !open)}
              className="flex items-center gap-2 rounded-full border border-ink/15 px-4 py-2 text-[12px] font-medium transition-colors hover:border-ink/40"
              aria-expanded={sortOpen}
              aria-haspopup="listbox"
            >
              <SlidersHorizontal className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              <span className="hidden sm:inline">{sortLabels[sort]}</span>
              <span className="sm:hidden">Sort</span>
            </button>
            {sortOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close sort menu"
                  className="fixed inset-0 z-10 cursor-default"
                  onClick={() => setSortOpen(false)}
                />
                <motion.ul
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  role="listbox"
                  aria-label="Sort products"
                  className="absolute right-0 z-20 mt-2 w-[210px] overflow-hidden rounded-[12px] border border-ink/10 bg-paper p-1 shadow-[0_24px_50px_-30px_rgba(65,68,75,0.5)]"
                >
                  {(Object.keys(sortLabels) as SortKey[]).map((key) => (
                    <li key={key}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={sort === key}
                        onClick={() => {
                          setSort(key);
                          setSortOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-[12px] transition-colors ${
                          sort === key ? 'bg-mist font-semibold text-ink' : 'text-ink-80 hover:bg-mist'
                        }`}
                      >
                        {sortLabels[key]}
                        {sort === key && <X className="size-3 rotate-45 text-ink-40" aria-hidden="true" />}
                      </button>
                    </li>
                  ))}
                </motion.ul>
              </>
            )}
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="py-20 text-center">
          {terms.length > 0 ? (
            <>
              <p className="font-display text-[18px] font-semibold">
                No results for "{query.trim()}"
              </p>
              <p className="mt-2 text-[13px] text-ink-60">
                Check the spelling, try a broader word, or clear the search to see everything.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                <button type="button" onClick={() => setQuery('')} className="btn btn-dark">
                  Clear search
                </button>
                {active !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setActive('all')}
                    className="btn btn-light"
                  >
                    Search all categories
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="font-display text-[18px] font-semibold">Nothing in this edit yet.</p>
              <p className="mt-2 text-[13px] text-ink-60">
                Try another filter or browse the full collection.
              </p>
              <button type="button" onClick={() => setActive('all')} className="btn btn-dark mt-6">
                Show all
              </button>
            </>
          )}
        </div>
      ) : (
        <motion.div layout className={`${gridClass} mt-8`}>
          {visible.map((product, index) => (
            <motion.div
              key={product.id}
              layout
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: Math.min(index * 0.03, 0.24), ease: [0.22, 1, 0.36, 1] }}
            >
              <ProductCard product={product} priority={index < 4} index={index} />
            </motion.div>
          ))}
        </motion.div>
      )}
    </div>
  );
}
