/**
 * Customer auth against WordPress.
 *
 * Sign in uses the JWT Auth plugin (`/wp-json/jwt-auth/v1/token`). Accounts are
 * ordinary WordPress users with the `customer` role, so WooCommerce treats them
 * as real customers and their orders show up under the same account.
 *
 * Registration goes through `/wp-json/kaze/v1/register`, a small endpoint added
 * by mu-plugin `kaze-auth.php`. WordPress core refuses `POST /wp/v2/users` to
 * anonymous callers, and putting a privileged application password in a browser
 * bundle would hand every visitor admin rights.
 *
 * All of this runs in the browser, so the storefront stays a static build.
 */
import type { AuthUser } from './types';
import { WP_URL } from './client-config';
import { session } from './auth-store';

export class AuthError extends Error {
  constructor(
    message: string,
    readonly code = 'auth_error',
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  if (!WP_URL) throw new AuthError('WordPress is not configured.', 'not_configured');

  let response: Response;
  try {
    response = await fetch(`${WP_URL}/wp-json/${path.replace(/^\//, '')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthError('Cannot reach the store. Check your connection and try again.', 'network');
  }

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* non JSON error page */
  }

  if (!response.ok) {
    const data = payload as { message?: string; code?: string } | null;
    // WordPress returns HTML in `message` sometimes; strip tags before showing it.
    const message = String(data?.message ?? 'Something went wrong. Try again.').replace(/<[^>]*>/g, '');
    throw new AuthError(message, data?.code ?? `http_${response.status}`);
  }

  return payload as T;
}

/** The JWT plugin wraps its payload in `data`. */
interface TokenResponse {
  success?: boolean;
  data?: {
    token?: string;
    id?: number;
    email?: string;
    nicename?: string;
    firstName?: string;
    lastName?: string;
    displayName?: string;
  };
}

function toUser(payload: TokenResponse['data'], fallbackEmail = ''): AuthUser {
  const username = payload?.nicename || '';
  return {
    id: Number(payload?.id ?? 0),
    username,
    email: payload?.email || fallbackEmail,
    firstName: payload?.firstName || '',
    lastName: payload?.lastName || '',
    displayName: payload?.displayName || username || fallbackEmail.split('@')[0] || 'Customer',
  };
}

export interface SignInResult {
  user: AuthUser;
  token: string;
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const payload = await post<TokenResponse>('jwt-auth/v1/token', {
    username: email.trim(),
    password,
  });

  const token = payload?.data?.token;
  if (!token) throw new AuthError('The store did not return a session token.', 'no_token');

  return { user: toUser(payload.data, email.trim()), token };
}

interface RegisterResponse {
  success?: boolean;
  message?: string;
  data?: {
    id?: number;
    username?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    displayName?: string;
  };
}

export interface SignUpInput {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  /**
   * Honeypot. The form renders this input off screen, so a real customer never
   * fills it. The endpoint discards any submission that does, without telling
   * the bot why.
   */
  website?: string;
}

/**
 * Creates a WordPress customer and returns a live session.
 *
 * The endpoint signs the user in as part of registration, so a new customer
 * lands back on checkout already authenticated instead of being asked twice.
 */
export async function signUp(input: SignUpInput): Promise<SignInResult> {
  const payload = await post<RegisterResponse>('kaze/v1/register', {
    first_name: input.firstName.trim(),
    last_name: input.lastName.trim(),
    email: input.email.trim(),
    password: input.password,
    website: input.website ?? '',
  });

  const token = (payload as { token?: string } | null)?.token;
  if (!token) throw new AuthError('The account was created but sign in failed.', 'no_token');

  return {
    user: toUser(
      {
        id: payload?.data?.id,
        email: payload?.data?.email,
        nicename: payload?.data?.username,
        firstName: payload?.data?.firstName,
        lastName: payload?.data?.lastName,
        displayName: payload?.data?.displayName,
      },
      input.email.trim(),
    ),
    token,
  };
}

/**
 * Trades a still valid token for a fresh one, sliding the expiry forward.
 *
 * The token lifetime is thirty days (see `kaze_jwt_lifetime` in the mu-plugin),
 * but a shopper who leaves the site open for a month would still be signed out
 * mid session. Calling this while they are active keeps the session alive for as
 * long as they keep using the store, and lets it lapse thirty days after they
 * stop.
 *
 * Returns `null` when WordPress rejects the token, which is the caller's signal
 * to sign out. Network and server failures throw, so a dropped connection never
 * ends a session.
 */
export async function refreshSession(token: string): Promise<SignInResult | null> {
  if (!WP_URL) return null;

  let response: Response;
  try {
    response = await fetch(`${WP_URL}/wp-json/kaze/v1/session`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
  } catch {
    throw new AuthError('Cannot reach the store.', 'network');
  }

  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new AuthError('The store could not extend the session.', 'refresh_failed');

  const payload = (await response.json()) as {
    token?: string;
    user?: {
      id?: number;
      username?: string;
      email?: string;
      firstName?: string;
      lastName?: string;
      displayName?: string;
    };
  };

  if (!payload?.token) return null;

  const account = payload.user;
  const fallback = session.current.user;

  return {
    // Prefer the store's answer, but fall back to the cached user so a sparse
    // response cannot blank out the header name.
    user: account
      ? {
          id: Number(account.id ?? fallback?.id ?? 0),
          username: account.username || fallback?.username || '',
          email: account.email || fallback?.email || '',
          firstName: account.firstName || '',
          lastName: account.lastName || '',
          displayName:
            account.displayName ||
            account.username ||
            fallback?.displayName ||
            account.email?.split('@')[0] ||
            'Customer',
        }
      : (fallback ?? toUser(undefined)),
    token: payload.token,
  };
}

/**
 * Verifies a stored token is still valid, and refreshes the cached profile.
 *
 * Returns `null` only when WordPress *rejects* the token (expired, revoked,
 * user deleted). A network or server failure throws instead, so callers can
 * tell "this session is dead" apart from "the store is temporarily unreachable"
 * and avoid signing a customer out over a dropped connection.
 */
export async function fetchProfile(token: string): Promise<AuthUser | null> {
  if (!WP_URL) return null;

  let response: Response;
  try {
    response = await fetch(`${WP_URL}/wp-json/wp/v2/users/me`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
  } catch {
    throw new AuthError('Cannot reach the store.', 'network');
  }

  // 401/403 mean the token is no longer good. Anything else (5xx, HTML error
  // page) is a store problem, not a reason to end the session.
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new AuthError('The store could not verify the session.', 'verify_failed');

  const data = (await response.json()) as {
    id?: number;
    name?: string;
    slug?: string;
    email?: string;
    first_name?: string;
    last_name?: string;
  };

  return {
    id: Number(data.id ?? 0),
    username: data.slug || '',
    email: data.email || '',
    firstName: data.first_name || '',
    lastName: data.last_name || '',
    displayName: data.name || data.slug || 'Customer',
  };
}

/**
 * Asks WordPress to email a password reset link.
 *
 * The endpoint answers the same way whether or not the address has an account,
 * so this cannot be used to discover who shops here. The caller shows that
 * generic message rather than pretending to know more.
 */
export async function requestPasswordReset(email: string): Promise<string> {
  const payload = await post<{ message?: string }>('kaze/v1/password/request', {
    email: email.trim(),
  });

  return payload?.message || 'If that email has an account, a reset link is on its way.';
}

/**
 * Spends a reset key and sets a new password.
 *
 * The key and login come from the link in the email, which is why they are
 * passed through rather than looked up. On success every existing session is
 * invalidated server side, so anyone else holding the old token is signed out.
 */
export async function resetPassword(input: {
  key: string;
  login: string;
  password: string;
}): Promise<string> {
  const payload = await post<{ message?: string }>('kaze/v1/password/reset', input);
  return payload?.message || 'Your password has been changed. Sign in with the new one.';
}
