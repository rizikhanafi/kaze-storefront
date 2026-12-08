import { useEffect, useState } from 'react';
import { Loader2, LogIn, UserPlus } from 'lucide-react';
import { AuthError, requestPasswordReset, signIn, signUp } from '../../lib/auth';
import { session } from '../../lib/auth-store';

type Mode = 'signin' | 'signup';

interface Props {
  /** Where to send the customer once they are authenticated. */
  next?: string;
  /** Opens on the sign up tab instead of sign in. */
  initialMode?: Mode;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Reads ?next= from the URL, rejecting anything that is not a local path. */
function resolveNext(explicit?: string): string {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return '/';
  const requested = new URLSearchParams(window.location.search).get('next') || '/';
  // Block open redirects such as ?next=//evil.example or ?next=https://evil.example
  return requested.startsWith('/') && !requested.startsWith('//') ? requested : '/';
}

/** Reads ?mode=signup so a "create account" link can land on the right tab. */
function resolveMode(explicit: Mode): Mode {
  if (typeof window === 'undefined') return explicit;
  return new URLSearchParams(window.location.search).get('mode') === 'signup' ? 'signup' : explicit;
}

/**
 * Sign in and sign up in one panel.
 *
 * Accounts are real WordPress `customer` users, so a registration here shows up
 * in wp-admin and the customer can log into WooCommerce with the same details.
 */
export function AuthForm({ next, initialMode = 'signin' }: Props) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    /** Honeypot. Real people never see this field, so it stays empty. */
    website: '',
  });

  /**
   * Registration state. `closed` means the store turned sign ups off, which is
   * a deliberate setting rather than a fault, so the tab is hidden and the
   * message explains what to do instead.
   */
  const [registration, setRegistration] = useState<'open' | 'closed'>('open');

  /** Forgot password panel, separate from the sign in form. */
  const [resetting, setResetting] = useState(false);

  /**
   * Opens straight on the forgot password panel when the link says
   * `?reset=1`, which is what the account page's "Reset it by email" link uses.
   *
   * This also suppresses the "already signed in, go away" redirect below. A
   * customer who cannot remember their password is often still signed in on
   * one device, and bouncing them to the homepage left them with no way to
   * start a reset at all.
   */
  const [resetIntent] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('reset') === '1',
  );
  const [resetPending, setResetPending] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  // Resolve the redirect target and starting tab once the URL is available.
  const [target, setTarget] = useState<string>('/');
  useEffect(() => {
    setTarget(resolveNext(next));
    setMode(resolveMode(initialMode));
    if (resetIntent) setResetting(true);
  }, [next, initialMode, resetIntent]);

  // Already signed in (for example by another tab): go straight on, unless the
  // customer explicitly asked for a password reset, which must stay reachable.
  useEffect(() => {
    if (resetIntent) return;
    const unsubscribe = session.subscribe((state) => {
      if (state.ready && state.user) {
        window.location.replace(target);
      }
    });
    return unsubscribe;
  }, [target, resetIntent]);

  const update =
    (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => {
      setForm((previous) => ({ ...previous, [key]: event.target.value }));
      setFieldErrors((previous) => ({ ...previous, [key]: '' }));
      setError(null);
    };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    if (!EMAIL_RE.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    if (form.password.length < 8) errors.password = 'Use at least 8 characters.';
    if (mode === 'signup') {
      if (form.firstName.trim().length < 2) errors.firstName = 'Enter your first name.';
      if (form.lastName.trim().length < 2) errors.lastName = 'Enter your last name.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const submit = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!validate()) return;

    setPending(true);
    try {
      const result =
        mode === 'signup'
          ? await signUp({
              firstName: form.firstName,
              lastName: form.lastName,
              email: form.email,
              password: form.password,
              // Sent so the endpoint can recognise a bot filling every input.
              // A real customer leaves it blank, because it is hidden.
              website: form.website,
            })
          : await signIn(form.email, form.password);

      session.set(result.user, result.token);
      // `session.set` notifies the effect above, which redirects. Do it here too
      // so the redirect is not missed when the component unmounts first.
      window.location.replace(target);
    } catch (caught) {
      const authError = caught as AuthError;
      // A duplicate email on sign up is a nudge to sign in, not a dead end.
      if (authError.code === 'kaze_email_exists') {
        setMode('signin');
        setError('That email already has an account. Enter your password to sign in.');
      } else if (authError.code === 'kaze_registration_closed') {
        // The store closed sign ups. Do not leave the tab offering a form that
        // can never succeed.
        setRegistration('closed');
        setMode('signin');
        setError('New accounts are closed at the moment. Sign in, or contact the studio.');
      } else if (authError.code === 'kaze_rate_limited') {
        setError('Too many attempts from this connection. Wait a few minutes and try again.');
      } else {
        setError(authError.message || 'Something went wrong. Try again.');
      }
      setPending(false);
    }
  };

  const submitReset = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResetError(null);
    setResetMessage(null);

    if (!EMAIL_RE.test(form.email.trim())) {
      setResetError('Enter the email address on your account.');
      return;
    }

    setResetPending(true);
    try {
      const message = await requestPasswordReset(form.email);
      setResetMessage(message);
    } catch (caught) {
      const authError = caught as AuthError;
      setResetError(
        authError.code === 'kaze_rate_limited'
          ? 'Too many requests. Wait a few minutes and try again.'
          : authError.message || 'Could not send the email. Try again.',
      );
    } finally {
      setResetPending(false);
    }
  };

  const switchMode = (nextMode: Mode) => {
    setMode(nextMode);
    setError(null);
    setFieldErrors({});
    setResetting(false);
    setResetMessage(null);
    setResetError(null);
  };

  /* ---------------------------------------------------------------------- */
  /* Forgot password                                                         */
  /* ---------------------------------------------------------------------- */
  if (resetting) {
    return (
      <div className="w-full max-w-[420px]">
        <div className="text-center">
          <p className="eyebrow">Account recovery</p>
          <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-[-0.05em]">
            Reset password
          </h1>
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-60">
            Enter the email address on your account and we will send you a link to choose a new
            password.
          </p>
        </div>

        <form onSubmit={submitReset} noValidate className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[11.5px] font-medium">Email</span>
            <input
              type="email"
              name="email"
              value={form.email}
              onChange={update('email')}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="field !py-3.5 !text-[13px]"
            />
          </label>

          <button type="submit" disabled={resetPending} className="btn btn-dark btn-block">
            {resetPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Sending
              </>
            ) : (
              'Send reset link'
            )}
          </button>

          {resetMessage && (
            <p
              className="rounded-[10px] border border-ink/15 bg-mist/60 px-3 py-2.5 text-center text-[11.5px] leading-relaxed text-ink"
              role="status"
            >
              {resetMessage}
            </p>
          )}

          {resetError && (
            <p
              className="rounded-[10px] border border-red-300/60 bg-red-50 px-3 py-2.5 text-center text-[11.5px] leading-relaxed text-red-800"
              role="alert"
            >
              {resetError}
            </p>
          )}
        </form>

        <p className="mt-6 text-center text-[12px] text-ink-60">
          <button
            type="button"
            onClick={() => switchMode('signin')}
            className="font-medium text-ink underline underline-offset-4"
          >
            Back to log in
          </button>
        </p>

        <p className="mt-8 text-center text-[10.5px] leading-relaxed text-ink-40">
          The link expires in 24 hours and only works once. If it does not arrive, check your spam
          folder before requesting another.
        </p>
      </div>
    );
  }

  const signupAvailable = registration === 'open';

  return (
    <div className="w-full max-w-[420px]">
      <div className="text-center">
        <p className="eyebrow">{mode === 'signin' ? 'Welcome back' : 'Create your account'}</p>
        <h1 className="mt-4 font-display text-[34px] font-extrabold leading-none tracking-[-0.05em]">
          {mode === 'signin' ? 'Log in' : 'Sign up'}
        </h1>
        <p className="mt-3 text-[12.5px] leading-relaxed text-ink-60">
          {mode === 'signin'
            ? 'Sign in to check out, track orders and keep your sizes on file.'
            : 'One account for checkout, order history and returns.'}
        </p>
      </div>

      {signupAvailable ? (
        <div
          className="mt-7 grid grid-cols-2 gap-1 rounded-full border border-ink/12 bg-mist/50 p-1"
          role="tablist"
          aria-label="Authentication"
        >
          {(
            [
              { id: 'signin' as const, label: 'Log in', icon: LogIn },
              { id: 'signup' as const, label: 'Sign up', icon: UserPlus },
            ]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchMode(tab.id)}
                className={`flex items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-[12px] font-medium transition-colors ${
                  active ? 'bg-ink text-paper' : 'text-ink-60 hover:text-ink'
                }`}
              >
                <Icon className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="mt-7 rounded-[10px] border border-ink/12 bg-mist/50 px-4 py-3 text-center text-[11.5px] leading-relaxed text-ink-60">
          New accounts are closed at the moment. Sign in if you already have one.
        </p>
      )}

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        {mode === 'signup' && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-[11.5px] font-medium">First name</span>
              <input
                value={form.firstName}
                onChange={update('firstName')}
                autoComplete="given-name"
                placeholder="Ada"
                aria-invalid={Boolean(fieldErrors.firstName)}
                className="field !py-3.5 !text-[13px]"
              />
              {fieldErrors.firstName && (
                <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.firstName}</span>
              )}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[11.5px] font-medium">Last name</span>
              <input
                value={form.lastName}
                onChange={update('lastName')}
                autoComplete="family-name"
                placeholder="Lovelace"
                aria-invalid={Boolean(fieldErrors.lastName)}
                className="field !py-3.5 !text-[13px]"
              />
              {fieldErrors.lastName && (
                <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.lastName}</span>
              )}
            </label>
          </div>
        )}

        {/*
          Honeypot. Hidden from sighted users and from screen readers, and never
          focusable, so only a script that fills every input will populate it.
          The endpoint silently discards those submissions.
        */}
        {mode === 'signup' && (
          <div aria-hidden="true" className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden">
            <label>
              Website
              <input
                type="text"
                name="website"
                value={form.website}
                onChange={update('website')}
                tabIndex={-1}
                autoComplete="off"
              />
            </label>
          </div>
        )}

        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium">Email</span>
          <input
            type="email"
            name="email"
            value={form.email}
            onChange={update('email')}
            required
            autoComplete="email"
            placeholder="you@example.com"
            aria-invalid={Boolean(fieldErrors.email)}
            className="field !py-3.5 !text-[13px]"
          />
          {fieldErrors.email && (
            <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.email}</span>
          )}
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium">Password</span>
          <input
            type="password"
            name="password"
            value={form.password}
            onChange={update('password')}
            required
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            placeholder="••••••••"
            aria-invalid={Boolean(fieldErrors.password)}
            className="field !py-3.5 !text-[13px]"
          />
          {fieldErrors.password && (
            <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.password}</span>
          )}
        </label>

        {mode === 'signin' && (
          <p className="text-right text-[11.5px]">
            <button
              type="button"
              onClick={() => {
                setResetting(true);
                setError(null);
                setFieldErrors({});
              }}
              className="text-ink-60 underline underline-offset-4 hover:text-ink"
            >
              Forgot your password?
            </button>
          </p>
        )}

        <button type="submit" disabled={pending} className="btn btn-dark btn-block">
          {pending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {mode === 'signin' ? 'Signing in' : 'Creating account'}
            </>
          ) : mode === 'signin' ? (
            'Log in'
          ) : (
            'Create account'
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

      {signupAvailable && (
        <p className="mt-6 text-center text-[12px] text-ink-60">
          {mode === 'signin' ? 'New here? ' : 'Already have an account? '}
          <button
            type="button"
            onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
            className="font-medium text-ink underline underline-offset-4"
          >
            {mode === 'signin' ? 'Create an account' : 'Log in'}
          </button>
        </p>
      )}

      <p className="mt-8 text-center text-[10.5px] leading-relaxed text-ink-40">
        Accounts are stored in your WordPress database as WooCommerce customers.
      </p>
    </div>
  );
}
