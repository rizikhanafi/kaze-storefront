import { useEffect, useRef, useState } from 'react';
import { ClipboardList, LogOut, User } from 'lucide-react';
import { session, type SessionState } from '../../lib/auth-store';

/**
 * Header account control.
 *
 * Shows "Log in" for visitors and the customer's name once signed in, with a
 * small menu for signing out. Reads the same session store as checkout, so the
 * header updates the moment an account is created or dropped.
 */
export function AccountMenu() {
  const [state, setState] = useState<SessionState>({ user: null, token: null, ready: false });
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => session.subscribe(setState), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Avoid a hydration mismatch and a flash of "Log in" for signed in customers.
  if (!state.ready) {
    return <span className="hidden size-10 md:block" aria-hidden="true" />;
  }

  if (!state.user) {
    return (
      <a href="/login" className="btn btn-light ml-2 hidden !px-5 !py-2.5 md:inline-flex">
        Log in
      </a>
    );
  }

  const firstName = state.user.firstName || state.user.displayName.split(' ')[0];

  return (
    <div ref={containerRef} className="relative ml-2 hidden md:block">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex items-center gap-2 rounded-full border border-ink/15 px-4 py-2.5 text-[12px] font-medium text-ink transition-colors hover:border-ink/40"
      >
        <User className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
        <span className="max-w-[90px] truncate">{firstName}</span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[210px] overflow-hidden rounded-[12px] border border-ink/12 bg-paper p-1.5 shadow-[0_18px_40px_-24px_rgba(65,68,75,0.5)]"
        >
          <p className="truncate px-3 py-2 text-[10.5px] text-ink-40">{state.user.email}</p>
          <a
            href="/account"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2 text-left text-[12px] text-ink transition-colors hover:bg-mist"
          >
            <ClipboardList className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            My account
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              session.signOut();
              setOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2 text-left text-[12px] text-ink transition-colors hover:bg-mist"
          >
            <LogOut className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
