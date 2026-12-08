import { Star } from 'lucide-react';
import { money } from '../../lib/utils';
import type { Product } from '../../lib/types';

interface Props {
  product: Product;
  priority?: boolean;
  index?: number;
}

const badgeCopy: Record<string, string> = {
  new: 'New in',
  bestseller: 'Bestseller',
  limited: 'Limited run',
  sale: 'On sale',
};

/**
 * Product card: image swap on hover, quick add, quiet metadata.
 */
export function ProductCard({ product, priority = false, index = 0 }: Props) {
  const primary = product.images[0];
  const secondary = product.images[1] ?? product.images[0];
  const onSale = Boolean(product.compareAtPrice);

  return (
    <article
      className="group relative flex flex-col"
      data-product-card
      style={{ ['--i' as string]: index }}
    >
      <a
        href={`/product/${product.slug}`}
        className="relative block overflow-hidden rounded-[14px] bg-mist"
        aria-label={`${product.name}, ${money(product.price.amount, product.price.currency)}`}
      >
        <div className="aspect-[4/5] w-full overflow-hidden">
          <img
            src={primary.src}
            alt={primary.alt}
            width={720}
            height={900}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={priority ? 'high' : 'auto'}
            className="img-cover transition-transform duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.035]"
          />
          <img
            src={secondary.src}
            alt=""
            aria-hidden="true"
            width={720}
            height={900}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100"
          />
        </div>

        {product.badge && (
          <span className="absolute left-3 top-3 rounded-full bg-paper/90 px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.12em] text-ink backdrop-blur-sm">
            {badgeCopy[product.badge]}
          </span>
        )}

        {product.stock <= 10 && (
          <span className="absolute right-3 top-3 rounded-full bg-ink/85 px-2.5 py-1 text-[10px] font-medium text-paper backdrop-blur-sm">
            {product.stock} left
          </span>
        )}

        <span className="pointer-events-none absolute inset-x-3 bottom-3 flex translate-y-3 items-center justify-center rounded-full bg-ink/90 py-2.5 font-display text-[11.5px] font-semibold text-paper opacity-0 backdrop-blur-sm transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-y-0 group-hover:opacity-100">
          View product
        </span>
      </a>

      <div className="mt-3.5 flex items-start justify-between gap-3">
        <h3 className="font-display text-[13.5px] font-semibold leading-snug tracking-[-0.015em]">
          <a href={`/product/${product.slug}`} className="hover:underline underline-offset-4">
            {product.name}
          </a>
        </h3>
        <span className="mt-0.5 flex shrink-0 items-center gap-1 text-[11px] text-ink-60">
          <Star className="size-3 fill-ink text-ink" strokeWidth={1.2} aria-hidden="true" />
          <span className="tabular-nums">{product.rating.toFixed(1)}</span>
        </span>
      </div>

      <p className="mt-1 text-[11.5px] leading-relaxed text-ink-60">{product.tagline}</p>

      <div className="mt-2 flex items-center gap-2">
        <span className="text-[13px] font-medium tabular-nums">
          {money(product.price.amount, product.price.currency)}
        </span>
        {onSale && product.compareAtPrice && (
          <span className="text-[11.5px] text-ink-40 line-through tabular-nums">
            {money(product.compareAtPrice.amount, product.compareAtPrice.currency)}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex items-center gap-1.5" aria-hidden="true">
        {product.colors.slice(0, 4).map((color) => (
          <span
            key={color.name}
            className="size-3 rounded-full ring-1 ring-ink/15 ring-offset-1 ring-offset-paper"
            style={{ backgroundColor: color.hex }}
            title={color.name}
          />
        ))}
        {product.colors.length > 4 && (
          <span className="text-[10px] text-ink-40">+{product.colors.length - 4}</span>
        )}
      </div>
    </article>
  );
}
