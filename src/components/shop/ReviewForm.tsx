import { useState } from 'react';
import { Check, Loader2, Star } from 'lucide-react';
import { addReview, ReviewError } from '../../lib/reviews';
import { session } from '../../lib/auth-store';

interface Props {
  /** WooCommerce product ID being reviewed. */
  productId: number;
  /** Called with the confirmation text once the review is stored. */
  onPosted?: (message: string) => void;
  /** Called when the customer has already reviewed this product. */
  onAlreadyReviewed?: () => void;
  /**
   * Compact mode drops the outer heading and tightens spacing, for use inside
   * an expanded order row.
   */
  compact?: boolean;
}

/**
 * The review form, shared by the product page and the account order history.
 *
 * Both surfaces post to the same endpoint, so keeping one component means the
 * validation, the moderation message and the one-review-per-product rule cannot
 * drift apart. The server remains the authority on eligibility; this only
 * collects the rating and text.
 */
export function ReviewForm({ productId, onPosted, onAlreadyReviewed, compact = false }: Props) {
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [content, setContent] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const token = session.token;
    if (!token) {
      setError('Log in to write a review.');
      return;
    }
    if (rating < 1) {
      setError('Choose a star rating.');
      return;
    }
    if (content.trim().length < 10) {
      setError('Write at least 10 characters.');
      return;
    }

    setPending(true);
    try {
      const result = await addReview(productId, token, rating, content);
      setRating(0);
      setContent('');
      onPosted?.(
        result.approved
          ? 'Thanks. Your review is now live.'
          : 'Thanks. Your review is awaiting moderation.',
      );
    } catch (caught) {
      const reviewError = caught as ReviewError;
      if (reviewError.code === 'kaze_review_exists') {
        onAlreadyReviewed?.();
        return;
      }
      setError(reviewError.message || 'Could not save your review.');
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className={compact ? 'space-y-3' : 'mt-4 space-y-4'}>
      <fieldset>
        <legend className="mb-2 text-[11.5px] font-medium">Your rating</legend>
        <div className="flex items-center gap-1" onMouseLeave={() => setHoverRating(0)}>
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setRating(value);
                setError(null);
              }}
              onMouseEnter={() => setHoverRating(value)}
              aria-label={`${value} star${value === 1 ? '' : 's'}`}
              aria-pressed={rating === value}
              className="p-0.5 transition-transform hover:scale-110"
            >
              <Star
                className={`${compact ? 'size-5' : 'size-6'} ${
                  value <= (hoverRating || rating) ? 'fill-ink text-ink' : 'text-ink/25'
                }`}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </button>
          ))}
          {rating > 0 && <span className="ml-2 text-[11px] text-ink-60">{rating}/5</span>}
        </div>
      </fieldset>

      <label className="block">
        <span className="mb-1.5 block text-[11.5px] font-medium">Your review</span>
        <textarea
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
            setError(null);
          }}
          rows={compact ? 3 : 5}
          placeholder="How does it fit? How does the fabric feel?"
          aria-invalid={Boolean(error)}
          className="field field-square resize-none !rounded-[10px] !py-3 !text-[12.5px]"
        />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-dark">
          {pending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Posting
            </>
          ) : (
            'Post review'
          )}
        </button>
        <span className="text-[10.5px] text-ink-40">10-2000 characters</span>
      </div>

      {error && (
        <p
          className="rounded-[10px] border border-red-300/60 bg-red-50 px-3 py-2.5 text-[11.5px] text-red-800"
          role="alert"
        >
          {error}
        </p>
      )}
    </form>
  );
}

/** The confirmation shown after a review is stored or already exists. */
export function ReviewNotice({ message }: { message: string }) {
  return (
    <p className="flex items-start gap-1.5 text-[12px] leading-relaxed" role="status">
      <Check className="mt-0.5 size-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
      {message}
    </p>
  );
}
