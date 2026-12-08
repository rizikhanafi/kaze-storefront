import { useEffect, useState } from 'react';
import { session, type SessionState } from '../../lib/auth-store';

/**
 * Mobile-menu account link.
 *
 * The desktop header uses AccountMenu, but the mobile drawer is a separate tree,
 * so it reads the same session store and swaps "Log in" for "My account" when a
 * customer is signed in.
 */
export function MobileAccountLink() {
  const [state, setState] = useState<SessionState>({ user: null, token: null, ready: false });

  useEffect(() => session.subscribe(setState), []);

  if (state.ready && state.user) {
    return (
      <a href="/account" className="btn btn-light btn-block">
        My account
      </a>
    );
  }

  return (
    <a href="/login" className="btn btn-light btn-block">
      Log in
    </a>
  );
}
