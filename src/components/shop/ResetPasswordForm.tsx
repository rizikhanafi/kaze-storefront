import { useEffect, useState } from 'react';
import { Check, Loader2, Lock } from 'lucide-react';
import { AuthError, resetPassword } from '../../lib/auth';
import { session } from '../../lib/auth-store';

/** Minimum length, matching the WordPress and mu-plugin rule. */
const MIN_LENGTH = 8;

interface Params {
  key: string;
  login: string;
}

/**
 * Reads the reset key and login from the link WordPress emailed.
 *
 * Returns `null` when either is missing, which is what a visitor who typed the
 * URL by hand or opened a truncated link will hit. The form then explains that
 * the link is incomplete instead of failing on submit.
 */
function readParams(): Params | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const key = search.get('key') ?? '';
  const login = search.get('login') ?? '';
  if (!key || !login) return null;
  return { key, login };
}

/**
 * Sets a new password from an emailed reset link.
 *
 * The link carries a single use key that WordPress already validated when it
 * generated the email. Submitting here spends that key, so a second attempt
 * with the same link is rejected and the customer is sent back to request a new
 * one. That is intentional: a reset link that keeps working is a standing
 * invitation.
 */
export function ResetPasswordForm() {
  const [params, setParams] = useState<Params | null>(null);
  /** False until the query string has been read, to avoid a wrong message flash. */
  const [ready, setReady] = useState(false);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    setParams(readParams());
    setReady(true);
  }, []);

  const update =
    (key: 'password' | 'confirm') => (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      if (key === 'password') setPassword(value);
      else setConfirm(value);
      setFieldErrors((previous) => ({ ...previous, [key]: '' }));
      setError(null);
    };

  const submit = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!params) return;

    const errors: Record<string, string> = {};
    if (password.length < MIN_LENGTH) errors.password = `Use at least ${MIN_LENGTH} characters.`;
    if (confirm !== password) errors.confirm = 'Both passwords must match.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setPending(true);
    try {
      const message = await resetPassword({ ...params, password });
      // The reset revoked every token issued before it, including the one in
      // this browser. Clearing it here means the "Log in" button below goes to
      // the sign in form instead of bouncing off the homepage, which is what a
      // still-present stale session would do.
      session.signOut();
      setDone(message);
    } catch (caught) {
      const authError = caught as AuthError;
      setError(
        authError.code === 'kaze_rate_limited'
          ? 'Too many attempts. Wait a few minutes and try again.'
          : authError.message || 'Could not change your password. Try again.',
      );
    } finally {
      setPending(false);
    }
  };

  if (!ready) {
    return (
      <div className="w-full max-w-[420px] text-center">
        <Loader2 className="mx-auto size-5 animate-spin text-ink-40" aria-hidden="true" />
      </div>
    );
  }

  if (done) {
    return (
      <div className="w-full max-w-[420px] text-center">
        <p className="eyebrow">All set</p>
        <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-[-0.05em]">
          Password changed
        </h1>
        <p className="mx-auto mt-3 max-w-[330px] text-[12.5px] leading-relaxed text-ink-60">
          {done}
        </p>
        <p className="mx-auto mt-2 max-w-[330px] text-[11.5px] leading-relaxed text-ink-40">
          Any other device that was signed in has been signed out.
        </p>
        <a href="/login" className="btn btn-dark mt-7">
          Log in
        </a>
      </div>
    );
  }

  if (!params) {
    return (
      <div className="w-full max-w-[420px] text-center">
        <p className="eyebrow">Account recovery</p>
        <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-[-0.05em]">
          Link incomplete
        </h1>
        <p className="mx-auto mt-3 max-w-[330px] text-[12.5px] leading-relaxed text-ink-60">
          This page needs the full link from your reset email. Open the link again, or request a new
          one.
        </p>
        <a href="/login?reset=1" className="btn btn-dark mt-7">
          Request a new link
        </a>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[420px]">
      <div className="text-center">
        <p className="eyebrow">Account recovery</p>
        <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-[-0.05em]">
          Choose a new password
        </h1>
        <p className="mt-3 text-[12.5px] leading-relaxed text-ink-60">
          Pick something you have not used before. Changing it signs out every other device.
        </p>
      </div>

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium">New password</span>
          <input
            type="password"
            name="password"
            value={password}
            onChange={update('password')}
            required
            autoComplete="new-password"
            placeholder="At least 8 characters"
            aria-invalid={Boolean(fieldErrors.password)}
            className="field !py-3.5 !text-[13px]"
          />
          {fieldErrors.password && (
            <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.password}</span>
          )}
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium">Confirm new password</span>
          <input
            type="password"
            name="confirm"
            value={confirm}
            onChange={update('confirm')}
            required
            autoComplete="new-password"
            placeholder="Type it again"
            aria-invalid={Boolean(fieldErrors.confirm)}
            className="field !py-3.5 !text-[13px]"
          />
          {fieldErrors.confirm && (
            <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.confirm}</span>
          )}
        </label>

        <button type="submit" disabled={pending} className="btn btn-dark btn-block">
          {pending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Saving
            </>
          ) : (
            <>
              <Lock className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              Set new password
            </>
          )}
        </button>

        {error && (
          <p
            className="rounded-[10px] border border-red-300/60 bg-red-50 px-3 py-2.5 text-center text-[11.5px] leading-relaxed text-red-800"
            role="alert"
          >
            {error}
          </p>
        )}
      </form>

      <p className="mt-8 flex items-center justify-center gap-1.5 text-center text-[10.5px] leading-relaxed text-ink-40">
        <Check className="size-3" strokeWidth={2.4} aria-hidden="true" />
        This link works once and expires after 24 hours.
      </p>
    </div>
  );
}
