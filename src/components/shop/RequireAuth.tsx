import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { fetchProfile } from '../../lib/auth';
import { session, type SessionState } from '../../lib/auth-store';

interface Props {
  /** Path to return to after signing in. */
  returnTo: string;
  children: React.ReactNode;
}

/**
 * Sends signed out visitors to the login page, then renders its children once
 * they are authenticated.
 *
 * The bag is never touched here. It stays in localStorage while the visitor is
 * away, so returning from sign in lands them back on a checkout with the cart
 * they left behind.
 *
 * A stored token can expire or be revoked while the tab is closed, so the token
 * is checked against WordPress before the gate opens. Without that check an
 * expired session would let the visitor into checkout only to fail at the last
 * step with a confusing server error.
 */
export function RequireAuth({ returnTo, children }: Props) {
  const [state, setState] = useState<SessionState>({ user: null, token: null, ready: false });

  useEffect(() => session.subscribe(setState), []);

  const signedIn = Boolean(state.user && state.token);

  useEffect(() => {
    if (!state.ready || !signedIn || !state.token) return;

    let cancelled = false;
    void fetchProfile(state.token)
      .then((profile) => {
        // `null` means WordPress rejected the token: end the session.
        if (cancelled || profile) return;
        session.signOut();
      })
      .catch(() => {
        // Network or store failure. Keep the session; checkout will surface a
        // real error if the store is still down when the order is placed.
      });

    return () => {
      cancelled = true;
    };
  }, [state.ready, signedIn, state.token]);

  useEffect(() => {
    if (!state.ready || signedIn) return;
    const next = encodeURIComponent(returnTo);
    window.location.replace(`/login?next=${next}`);
  }, [state.ready, signedIn, returnTo]);

  // Signed in: render the checkout. The token check above may sign the customer
  // out, which flips `signedIn` and sends them to the login page on the next
  // render, so no separate "verified" state is needed.
  if (state.ready && signedIn) return <>{children}</>;

  // Signed out: the redirect is immediate, so this only shows for a frame.
  return (
    <div className="rounded-[16px] border border-ink/10 bg-mist/40 px-6 py-20 text-center">
      <Loader2 className="mx-auto size-5 animate-spin text-ink-40" aria-hidden="true" />
      <p className="mt-3 text-[12.5px] text-ink-60">Taking you to sign in…</p>
    </div>
  );
}
