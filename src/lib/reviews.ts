/**
 * Product reviews client.
 *
 * Reviews are WooCommerce `review` comments, so they are real WordPress data
 * and count towards the product's average rating. Reading is public; writing
 * needs the customer's Bearer token. The verified flag comes from the server,
 * which checks the reviewer's actual orders. The browser never decides it.
 */
import { WP_URL } from './client-config';

export interface Review {
  id: number;
  author: string;
  rating: number;
  date: string;
  content: string;
  verified: boolean;
}

export interface ReviewSummary {
  reviews: Review[];
  average: number;
  count: number;
  /** Whether the current customer has a completed order for this product. */
  canReview: boolean;
  /** Whether the current customer has already left a review for this product. */
  hasReviewed: boolean;
}

export class ReviewError extends Error {
  constructor(
    message: string,
    readonly code = 'review_error',
  ) {
    super(message);
    this.name = 'ReviewError';
  }
}

/** Fetches the verified reviews for a product, plus whether this customer may add one. */
export async function fetchReviews(productId: number, token?: string | null): Promise<ReviewSummary> {
  const empty: ReviewSummary = { reviews: [], average: 0, count: 0, canReview: false, hasReviewed: false };
  if (!WP_URL || !productId) return empty;

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    // Sending the token lets the server say whether this customer may review.
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${WP_URL}/wp-json/kaze/v1/products/${productId}/reviews`, {
      headers,
    });
    if (!response.ok) return empty;

    const data = (await response.json()) as {
      reviews?: Array<Record<string, unknown>>;
      average?: number;
      count?: number;
      can_review?: boolean;
      has_reviewed?: boolean;
    };

    return {
      reviews: (data.reviews ?? []).map((review) => ({
        id: Number(review.id ?? 0),
        author: String(review.author ?? 'Customer'),
        rating: Number(review.rating ?? 0),
        date: String(review.date ?? ''),
        content: String(review.content ?? ''),
        verified: Boolean(review.verified),
      })),
      average: Number(data.average ?? 0),
      count: Number(data.count ?? 0),
      canReview: Boolean(data.can_review),
      hasReviewed: Boolean(data.has_reviewed),
    };
  } catch {
    return empty;
  }
}

export interface ReviewResult extends ReviewSummary {
  /** False when WordPress held the review for moderation. */
  approved: boolean;
}

/**
 * Adds a review as the signed in customer.
 *
 * Returns the refreshed summary so the new review appears immediately without
 * a page reload.
 */
export async function addReview(
  productId: number,
  token: string,
  rating: number,
  content: string,
): Promise<ReviewResult> {
  if (!WP_URL) throw new ReviewError('WordPress is not configured.', 'not_configured');

  let response: Response;
  try {
    response = await fetch(`${WP_URL}/wp-json/kaze/v1/products/${productId}/reviews`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ rating, review: content.trim() }),
    });
  } catch {
    throw new ReviewError('Cannot reach the store. Check your connection.', 'network');
  }

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* non JSON error page */
  }

  if (!response.ok) {
    const error = payload as { message?: string; code?: string } | null;
    throw new ReviewError(
      String(error?.message ?? 'Could not save your review.').replace(/<[^>]*>/g, ''),
      error?.code ?? `http_${response.status}`,
    );
  }

  let approved = false;
  try {
    const data = payload as { approved?: boolean } | null;
    approved = Boolean(data?.approved);
  } catch {
    /* non JSON error page */
  }

  // Re-read so the verified flag, eligibility and average come from the server.
  return { ...(await fetchReviews(productId, token)), approved };
}
