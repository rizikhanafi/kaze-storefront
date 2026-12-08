import { useEffect, useState } from 'react';
import { Check, Loader2, Star } from 'lucide-react';
import { fetchReviews, type ReviewSummary } from '../../lib/reviews';
import { session } from '../../lib/auth-store';
import { ReviewForm, ReviewNotice } from './ReviewForm';

interface Props {
  /** WooCommerce product ID. */
  productId: number;
  /** Slug used to return here after signing in. */
  slug: string;
}

function Stars({ value, size = 13 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((index) => (
        <Star
          key={index}
          width={size}
          height={size}
          className={index <= Math.round(value) ? 'fill-ink text-ink' : 'text-ink/25'}
          strokeWidth={1.5}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/**
 * Customer reviews for a product.
 *
 * The summary, the verified flags and whether the customer may write at all are
 * server-driven, so the UI never guesses. Writing is limited to signed in
 * customers who have a completed order for this product, and to one review per
 * product; everyone else sees the published reviews plus an explanation.
 */
export function ProductReviews({ productId, slug }: Props) {
  const [data, setData] = useState<ReviewSummary>({
    reviews: [],
    average: 0,
    count: 0,
    canReview: false,
    hasReviewed: false,
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [loaded, setLoaded] = useState(false);
  /** True only for the session that just posted, so the confirmation shows. */
  const [justPosted, setJustPosted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = session.subscribe((state) => {
      setSignedIn(Boolean(state.user));
      const token = state.token;
      if (cancelled || !productId) return;

      void fetchReviews(productId, token)
        .then((result) => {
          if (!cancelled) setData(result);
        })
        .catch(() => {
          if (!cancelled) setError('Could not load reviews.');
        })
        .finally(() => {
          if (!cancelled) setLoaded(true);
        });
    });

    if (!productId) setLoaded(true);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [productId]);

  // Reset the form after signing in or out so stale text is not submitted.
  useEffect(() => {
    setError(null);
    setSuccess(null);
    setJustPosted(false);
  }, [signedIn]);

  const loginHref = `/login?next=${encodeURIComponent(`/product/${slug}#reviews`)}`;

  return (
    <section id="reviews" aria-labelledby="reviews-title" className="scroll-mt-24 border-t border-ink/10 pt-12">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow">From the community</p>
          <h2 id="reviews-title" className="mt-3 font-display text-[26px] font-extrabold leading-none tracking-[-0.04em] md:text-[30px]">
            Reviews
          </h2>
        </div>

        {loaded && data.count > 0 && (
          <div className="flex items-center gap-2.5">
            <Stars value={data.average} size={15} />
            <span className="text-[12px] font-semibold">{data.average.toFixed(1)}</span>
            <span className="text-[11px] text-ink-60">
              {data.count} review{data.count === 1 ? '' : 's'}
            </span>
          </div>
        )}
      </div>

      <div className="mt-7 grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14">
        <div>
          <h3 className="font-display text-[14px] font-bold">Write a review</h3>

          {!signedIn ? (
            <p className="mt-3 rounded-[12px] border border-ink/12 bg-mist/40 px-4 py-4 text-[12px] leading-relaxed text-ink-60">
              Log in to share your thoughts.{' '}
              <a href={loginHref} className="font-medium text-ink underline underline-offset-4">
                Log in or create an account
              </a>
            </p>
          ) : !loaded ? (
            <p className="mt-3 text-[12px] text-ink-60">Checking your orders…</p>
          ) : justPosted ? (
            <div className="mt-3 rounded-[12px] border border-ink/12 bg-mist/40 px-4 py-4 text-[12px] leading-relaxed">
              <ReviewNotice message={success ?? 'You have already reviewed this product.'} />
              <p className="mt-2 text-ink-60">
                Each customer can review a product once. Thank you for the feedback.
              </p>
            </div>
          ) : data.hasReviewed ? (
            <p className="mt-3 rounded-[12px] border border-ink/12 bg-mist/40 px-4 py-4 text-[12px] leading-relaxed text-ink-60">
              You have already reviewed this product. Thank you for the feedback.
            </p>
          ) : !data.canReview ? (
            <p className="mt-3 rounded-[12px] border border-ink/12 bg-mist/40 px-4 py-4 text-[12px] leading-relaxed text-ink-60">
              You can write a review once your order for this product is completed and received.
            </p>
          ) : (
            <ReviewForm
              productId={productId}
              onAlreadyReviewed={() => setJustPosted(true)}
              onPosted={(message) => {
                setSuccess(message);
                setJustPosted(true);
                // Re-read so the new review and the aggregates come from the server.
                void fetchReviews(productId, session.token).then(setData).catch(() => {});
              }}
            />
          )}
        </div>

        <div>
          {!loaded && (
            <p className="flex items-center gap-2 text-[12px] text-ink-60">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading reviews…
            </p>
          )}

          {loaded && error && (
            <p className="rounded-[10px] border border-red-300/60 bg-red-50 px-3 py-2.5 text-[11.5px] text-red-800" role="alert">
              {error}
            </p>
          )}

          {loaded && !error && data.reviews.length === 0 && (
            <p className="rounded-[12px] border border-ink/10 bg-mist/40 px-4 py-8 text-center text-[12px] text-ink-60">
              No reviews yet. Be the first to share your thoughts.
            </p>
          )}

          {loaded && data.reviews.length > 0 && (
            <ul className="divide-y divide-ink/10 border-y border-ink/10">
              {data.reviews.map((review) => (
                <li key={review.id} className="py-5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <Stars value={review.rating} />
                    <span className="text-[12px] font-semibold">{review.author}</span>
                    {review.verified && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-ink/8 px-2 py-0.5 text-[9.5px] font-medium text-ink">
                        <Check className="size-2.5" strokeWidth={2.6} aria-hidden="true" />
                        Verified purchase
                      </span>
                    )}
                    <span className="ml-auto text-[10.5px] text-ink-40">
                      {review.date.slice(0, 10)}
                    </span>
                  </div>
                  <p className="mt-2.5 text-[12px] leading-relaxed text-ink-80">{review.content}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
