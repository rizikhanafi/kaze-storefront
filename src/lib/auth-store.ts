/**
 * Customer session store.
 *
 * Accounts live in the WordPress database as real `customer` users. Sign in
 * goes through the JWT Auth plugin, which returns a token the browser keeps and
 * sends as `Authorization: Bearer` on later calls.
 *
 * The token is held in localStorage because the storefront is a static build
 * with no server to set an httpOnly cookie. That is fine for local development;
 * a production deployment should move to an SSR session cookie.
 *
 * Sessions last thirty days (`kaze_jwt_lifetime` in the mu-plugin) and slide
 * forward while the customer is active, so signing in is not a daily chore. The
 * session ends when the customer signs out or clears their browser storage.
 *
 * Every island subscribes with `session.subscribe`, so the header, the login
 * page and the checkout gate stay in sync without a shared React tree.
 */
import type { AuthUser } from './types';

const STORAGE_KEY = 'kaze-session-v1';
const EVENT = 'kaze:session';

export interface SessionState {
  user: AuthUser | null;
  token: string | null;
  /** True once localStorage has been read, so the UI can avoid a flash. */
  ready: boolean;
}

let state: SessionState = { user: null, token: null, ready: false };
let hydrated = false;
const listeners = new Set<(next: SessionState) => void>();

function read(): SessionState {
  if (typeof window === 'undefined') return { user: null, token: null, ready: false };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { user: null, token: null, ready: true };
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    if (!parsed || typeof parsed.token !== 'string' || !parsed.user) {
      return { user: null, token: null, ready: true };
    }
    return { user: parsed.user as AuthUser, token: parsed.token, ready: true };
  } catch {
    return { user: null, token: null, ready: true };
  }
}

function persist(next: SessionState) {
  if (typeof window === 'undefined') return;
  try {
    if (next.token && next.user) {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ user: next.user, token: next.token }),
      );
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    /* storage blocked; session lasts for this page only */
  }
}

function emit() {
  listeners.forEach((listener) => listener(state));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: state }));
  }
}

function hydrate() {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  state = read();
  emit();
}

function commit(next: SessionState) {
  state = { ...next, ready: true };
  persist(state);
  emit();
}

if (typeof window !== 'undefined') {
  hydrate();
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      state = read();
      emit();
    }
  });
}

export const session = {
  get current(): SessionState {
    if (typeof window !== 'undefined') hydrate();
    return state;
  },

  get token(): string | null {
    return session.current.token;
  },

  get user(): AuthUser | null {
    return session.current.user;
  },

  get isSignedIn(): boolean {
    return Boolean(session.current.token);
  },

  subscribe(listener: (next: SessionState) => void): () => void {
    if (typeof window !== 'undefined') hydrate();
    listeners.add(listener);
    listener(state);
    return () => listeners.delete(listener);
  },

  set(user: AuthUser, token: string) {
    commit({ user, token, ready: true });
  },

  /**
   * Swaps in a freshly issued token, keeping the user.
   *
   * Used by the sliding refresh in `RequireAuth`: the token is replaced without
   * a sign out, so nothing remounts and no form state is lost.
   */
  refreshToken(token: string) {
    if (!state.user) return;
    commit({ user: state.user, token, ready: true });
  },

  signOut() {
    commit({ user: null, token: null, ready: true });
  },
};
