import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Heart, Minus, Plus, Ruler, ShieldCheck, Star, Truck } from 'lucide-react';
import { cart } from '../../lib/cart-store';
import { money } from '../../lib/utils';
import type { Product } from '../../lib/types';

interface Props {
  product: Product;
}

/**
 * Product purchase panel: gallery, colourway, size, quantity and add to bag.
 * Prices and options are baked at build time, only interaction is hydrated.
 */
export function ProductDetail({ product }: Props) {
  const [activeImage, setActiveImage] = useState(0);
  const [color, setColor] = useState(product.colors[0]);
  const [size, setSize] = useState(
    product.sizes.find((option) => option.inStock)?.label ?? product.sizes[0]?.label ?? 'One size',
  );
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [wishlisted, setWishlisted] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    setActiveImage(0);
  }, [color]);

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(false), 2200);
    return () => window.clearTimeout(timer);
  }, [added]);

  const handleAdd = () => {
    cart.add(product, { size, color: color.name, colorHex: color.hex, quantity });
    setAdded(true);
    window.dispatchEvent(new Event('kaze:open-cart'));
  };

  const onSale = Boolean(product.compareAtPrice);
  const currency = product.price.currency;

  return (
    <div className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
      {/* Gallery */}
      <div className="lg:sticky lg:top-[100px] lg:self-start">
        <div className="relative overflow-hidden rounded-[16px] bg-mist">
          <div className="aspect-[4/5] w-full">
            <motion.img
              key={activeImage}
              src={product.images[activeImage]?.src}
              alt={product.images[activeImage]?.alt ?? product.name}
              width={900}
              height={1125}
              initial={{ opacity: 0, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="img-cover"
            />
          </div>
          {product.badge && (
            <span className="absolute left-4 top-4 rounded-full bg-paper/90 px-3 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.12em] backdrop-blur-sm">
              {product.badge === 'new' ? 'New in' : product.badge}
            </span>
          )}
        </div>

        {product.images.length > 1 && (
          <div className="mt-3 grid grid-cols-3 gap-3">
            {product.images.map((image, index) => (
              <button
                key={`${image.src}-${index}`}
                type="button"
                onClick={() => setActiveImage(index)}
                className={`overflow-hidden rounded-[10px] bg-mist ring-1 transition-all duration-300 ${
                  activeImage === index ? 'ring-ink' : 'ring-ink/10 hover:ring-ink/40'
                }`}
                aria-label={`Show image ${index + 1}`}
                aria-current={activeImage === index}
              >
                <div className="aspect-square w-full">
                  <img src={image.src} alt="" width={300} height={300} loading="lazy" className="img-cover" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Buy panel */}
      <div>
        <p className="eyebrow">{product.category}</p>
        <h1 className="mt-3 font-display text-[32px] font-extrabold leading-[1.02] tracking-[-0.045em] md:text-[42px]">
          {product.name}
        </h1>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5 text-[12px] text-ink-60">
            <span className="flex items-center gap-0.5" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((index) => (
                <Star
                  key={index}
                  className={`size-3.5 ${index < Math.round(product.rating) ? 'fill-ink text-ink' : 'text-ink-20'}`}
                  strokeWidth={1.2}
                />
              ))}
            </span>
            <span className="tabular-nums">{product.rating.toFixed(1)}</span>
            <span className="text-ink-40">({product.reviewCount})</span>
          </span>
          <span className="h-3 w-px bg-ink/15" aria-hidden="true" />
          <span className="text-[11.5px] text-ink-60">{product.stock > 0 ? 'In stock' : 'Sold out'}</span>
        </div>

        <div className="mt-5 flex items-baseline gap-3">
          <span className="font-display text-[24px] font-bold tracking-[-0.03em] tabular-nums">
            {money(product.price.amount, currency)}
          </span>
          {onSale && product.compareAtPrice && (
            <>
              <span className="text-[14px] text-ink-40 line-through tabular-nums">
                {money(product.compareAtPrice.amount, currency)}
              </span>
              <span className="rounded-full bg-forest-soft px-2 py-0.5 text-[10.5px] font-semibold text-forest">
                Save {Math.round(100 - (product.price.amount / product.compareAtPrice.amount) * 100)}%
              </span>
            </>
          )}
        </div>

        <p className="mt-5 max-w-[440px] text-[13px] leading-relaxed text-ink-60">{product.description}</p>

        {/* Colour */}
        <div className="mt-8">
          <div className="flex items-center justify-between">
            <p className="font-display text-[12px] font-semibold">
              Colour <span className="font-normal text-ink-60">/ {color.name}</span>
            </p>
          </div>
          <div className="mt-3 flex items-center gap-2.5">
            {product.colors.map((option) => (
              <button
                key={option.name}
                type="button"
                onClick={() => setColor(option)}
                className={`grid size-8 place-items-center rounded-full ring-1 ring-offset-2 ring-offset-paper transition-all duration-300 ${
                  color.name === option.name ? 'ring-ink' : 'ring-ink/20 hover:ring-ink/50'
                }`}
                aria-label={`Colour ${option.name}`}
                aria-pressed={color.name === option.name}
              >
                <span
                  className="size-full rounded-full border border-ink/10"
                  style={{ backgroundColor: option.hex }}
                />
              </button>
            ))}
          </div>
        </div>

        {/* Size */}
        <div className="mt-7">
          <div className="flex items-center justify-between">
            <p className="font-display text-[12px] font-semibold">Size</p>
            <button
              type="button"
              onClick={() => setShowGuide((open) => !open)}
              className="flex items-center gap-1.5 text-[11.5px] text-ink-60 underline underline-offset-4 hover:text-ink"
            >
              <Ruler className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              Size guide
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {product.sizes.map((option) => (
              <button
                key={option.label}
                type="button"
                disabled={!option.inStock}
                onClick={() => setSize(option.label)}
                className={`min-w-[52px] rounded-full border px-4 py-2.5 text-[12px] font-medium transition-all duration-300 ${
                  size === option.label
                    ? 'border-ink bg-ink text-paper'
                    : option.inStock
                      ? 'border-ink/15 text-ink-80 hover:border-ink/50'
                      : 'cursor-not-allowed border-ink/10 text-ink-20 line-through'
                }`}
                aria-pressed={size === option.label}
              >
                {option.label}
              </button>
            ))}
          </div>
          {showGuide && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="mt-3 overflow-hidden rounded-[10px] border border-ink/10 bg-mist/60 p-4"
            >
              <table className="w-full text-left text-[11.5px]">
                <thead className="text-ink-60">
                  <tr>
                    <th className="pb-2 font-medium">Size</th>
                    <th className="pb-2 font-medium">Chest</th>
                    <th className="pb-2 font-medium">Length</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {[
                    ['XS', '34"', '26"'],
                    ['S', '36"', '27"'],
                    ['M', '38"', '28"'],
                    ['L', '40"', '29"'],
                    ['XL', '42"', '30"'],
                  ].map(([label, chest, length]) => (
                    <tr key={label} className="border-t border-ink/10">
                      <td className="py-1.5">{label}</td>
                      <td className="py-1.5">{chest}</td>
                      <td className="py-1.5">{length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </motion.div>
          )}
        </div>

        {/* Quantity + actions */}
        <div className="mt-7 flex items-center gap-3">
          <div className="flex items-center rounded-full border border-ink/15">
            <button
              type="button"
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              className="grid size-11 place-items-center rounded-full transition-colors hover:bg-mist"
              aria-label="Decrease quantity"
            >
              <Minus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="min-w-7 text-center text-[13px] tabular-nums" aria-live="polite">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((value) => Math.min(10, value + 1))}
              className="grid size-11 place-items-center rounded-full transition-colors hover:bg-mist"
              aria-label="Increase quantity"
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            disabled={product.stock === 0}
            className="btn btn-dark h-11 flex-1 !py-0"
          >
            {added ? (
              <>
                <Check className="size-4" strokeWidth={2.2} aria-hidden="true" />
                Added to bag
              </>
            ) : product.stock === 0 ? (
              'Sold out'
            ) : (
              <>Add to bag · {money(product.price.amount * quantity, currency)}</>
            )}
          </button>

          <button
            type="button"
            onClick={() => setWishlisted((value) => !value)}
            className={`grid size-11 shrink-0 place-items-center rounded-full border transition-colors ${
              wishlisted ? 'border-ink bg-ink text-paper' : 'border-ink/15 text-ink hover:border-ink/50'
            }`}
            aria-label={wishlisted ? 'Remove from wishlist' : 'Save for later'}
            aria-pressed={wishlisted}
          >
            <Heart className={`size-4 ${wishlisted ? 'fill-paper' : ''}`} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>

        <ul className="mt-6 space-y-2.5 border-t border-ink/10 pt-6">
          {product.details.map((detail) => (
            <li key={detail} className="flex items-start gap-2.5 text-[12px] text-ink-80">
              <Check className="mt-0.5 size-3.5 shrink-0 text-forest" strokeWidth={2} aria-hidden="true" />
              {detail}
            </li>
          ))}
        </ul>

        <div className="mt-6 grid gap-3 rounded-[12px] bg-mist/60 p-4 sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <Truck className="mt-0.5 size-4 shrink-0 text-ink-60" strokeWidth={1.6} aria-hidden="true" />
            <div>
              <p className="text-[11.5px] font-semibold">Delivery calculated at checkout</p>
              <p className="mt-0.5 text-[10.5px] text-ink-60">Ships in 2 business days</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ink-60" strokeWidth={1.6} aria-hidden="true" />
            <div>
              <p className="text-[11.5px] font-semibold">30 day returns</p>
              <p className="mt-0.5 text-[10.5px] text-ink-60">Free repairs for life</p>
            </div>
          </div>
        </div>

        <dl className="mt-8 space-y-4 border-t border-ink/10 pt-6">
          <div>
            <dt className="font-display text-[12px] font-semibold">Materials</dt>
            <dd className="mt-1 text-[12px] leading-relaxed text-ink-60">{product.materials}</dd>
          </div>
          <div>
            <dt className="font-display text-[12px] font-semibold">Care</dt>
            <dd className="mt-1 text-[12px] leading-relaxed text-ink-60">{product.care}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
