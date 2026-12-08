import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, ChevronDown, Loader2, Package, Pencil, Star } from 'lucide-react';
import {
  AccountError,
  fetchOrders,
  fetchProfile,
  orderMoney,
  updateProfile,
  type Order,
  type OrderLine,
} from '../../lib/account';
import { session } from '../../lib/auth-store';
import { OrderDetail } from './OrderDetail';
import { ReviewForm, ReviewNotice } from './ReviewForm';
import type { AuthUser } from '../../lib/types';

type Tab = 'orders' | 'details';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The progression shown in the order timeline, in order. Mirrors the API's stage index. */
const ORDER_STAGES = ['Pending payment', 'On hold', 'Processing', 'Completed'];

/** Badge colour per stage, with a neutral style for anything else. */
function statusTone(order: Order): string {
  if (order.status === 'completed') return 'bg-ink text-paper';
  if (['cancelled', 'refunded', 'failed', 'trash'].includes(order.status)) {
    return 'bg-red-50 text-red-700';
  }
  if (order.status === 'on-hold') return 'bg-mist text-ink-80';
  if (order.status === 'processing') return 'bg-blue-50 text-blue-800';
  return 'bg-mist text-ink-60';
}

/**
 * A one line summary of what the order contained, so the collapsed row answers
 * "which order was this?" without expanding it.
 */
function itemSummary(order: Order): string {
  const units = order.items.reduce((total, line) => total + line.quantity, 0);
  if (order.items.length === 0) return order.statusLabel;

  const first = order.items[0]?.name ?? '';
  // Count distinct lines, not units: two of one cap is "1 item", not "cap and
  // 1 more".
  const rest = order.items.length - 1;
  const name = rest > 0 ? `${first} and ${rest} more` : first;
  return `${units} ${units === 1 ? 'item' : 'items'} · ${name}`;
}

/**
 * Why the review button is not offered.
 *
 * Saying "reviews open once this order is completed" is only true while the
 * order is still on its way there. On a cancelled, refunded or failed order it
 * promises something that will never happen, so those say so plainly instead.
 */
function reviewHint(order: Order): string {
  if (['cancelled', 'refunded', 'failed'].includes(order.status)) {
    return 'This order was closed, so it cannot be reviewed.';
  }
  if (order.status === 'completed') {
    return 'A review is not available for this item.';
  }
  return 'Reviews open once this order is completed.';
}

/**
 * A four-step timeline: the current stage is highlighted, earlier ones are
 * ticked, and later ones stay muted. Cancelled/refunded orders show a single
 * terminal row instead, since they left the normal progression.
 */
function StatusTrail({ order }: { order: Order }) {
  if (order.stage < 0) {
    return (
      <div className="rounded-[10px] border border-red-200 bg-red-50 px-3 py-2.5 text-[11px] text-red-800">
        This order is {order.statusLabel.toLowerCase()} and is no longer in progress.
      </div>
    );
  }

  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-2" aria-label="Order progress">
      {ORDER_STAGES.map((label, index) => {
        const done = index < order.stage;
        const current = index === order.stage;
        return (
          <li key={label} className="flex items-center gap-1">
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`grid size-5 shrink-0 place-items-center rounded-full text-[9px] font-bold ${
                  done || current ? 'bg-ink text-paper' : 'border border-ink/20 text-ink-40'
                }`}
              >
                {done || current ? (
                  <Check className="size-2.5" strokeWidth={3} />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={`text-[10.5px] ${
                  current ? 'font-semibold text-ink' : done ? 'text-ink-60' : 'text-ink-40'
                }`}
                aria-current={current ? 'step' : undefined}
              >
                {label}
              </span>
            </span>
            {index < ORDER_STAGES.length - 1 && (
              <span
                aria-hidden="true"
                className={`mx-1 h-px w-4 sm:w-6 ${index < order.stage ? 'bg-ink' : 'bg-ink/15'}`}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * One line item in an expanded order, plus the review affordance.
 *
 * The account area is where a customer sees that an order is complete, so this
 * is where offering the review makes sense. Otherwise they have to remember
 * the product, find it in the shop and open the form themselves.
 */
function OrderLineRow({
  line,
  order,
  open,
  notice,
  onOpen,
  onClose,
  onPosted,
  onAlreadyReviewed,
}: {
  line: OrderLine;
  order: Order;
  open: boolean;
  notice?: string;
  onOpen: () => void;
  onClose: () => void;
  onPosted: (message: string) => void;
  onAlreadyReviewed: () => void;
}) {
  return (
    <li className="rounded-[10px] border border-ink/10 bg-paper/70 p-3">
      <div className="flex items-center gap-3">
        {line.image ? (
          <img
            src={line.image}
            alt=""
            width={40}
            height={50}
            className="h-[50px] w-[40px] rounded-[6px] bg-mist object-cover"
          />
        ) : (
          <span className="h-[50px] w-[40px] rounded-[6px] bg-mist" />
        )}
        <span className="min-w-0 flex-1 text-[12px]">
          <span className="block truncate font-medium">{line.name}</span>
          <span className="text-[10.5px] text-ink-60">
            Qty {line.quantity}
            {line.quantity > 1 && ` at ${orderMoney(line.unitPrice, order.currency)} each`}
          </span>
        </span>
        <span className="text-[12px] tabular-nums">{orderMoney(line.total, order.currency)}</span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-ink/10 pt-2.5">
        {line.hasReviewed ? (
          <span className="inline-flex items-center gap-1 text-[10.5px] text-ink-60">
            <Check className="size-3" strokeWidth={2.4} aria-hidden="true" />
            You reviewed this
          </span>
        ) : line.canReview ? (
          <button
            type="button"
            onClick={open ? onClose : onOpen}
            aria-expanded={open}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 px-3 py-1.5 text-[11px] font-medium transition-colors hover:border-ink hover:bg-paper"
          >
            <Star className="size-3" strokeWidth={1.9} aria-hidden="true" />
            {open ? 'Cancel review' : 'Write a review'}
          </button>
        ) : (
          <span className="text-[10.5px] text-ink-40">{reviewHint(order)}</span>
        )}

        {notice && (
          <span className="text-[10.5px] text-ink-60">
            <ReviewNotice message={notice} />
          </span>
        )}

        {line.slug && (
          <a
            href={`/product/${line.slug}#reviews`}
            className="ml-auto text-[10.5px] text-ink-60 underline underline-offset-4 hover:text-ink"
          >
            View product
          </a>
        )}
      </div>

      {open && !line.hasReviewed && line.canReview && (
        <div className="mt-3 rounded-[10px] border border-ink/10 bg-mist/40 p-3">
          <ReviewForm
            compact
            productId={line.productId}
            onPosted={onPosted}
            onAlreadyReviewed={onAlreadyReviewed}
          />
        </div>
      )}
    </li>
  );
}

/**
 * Account area: order history and editable profile.
 *
 * The page itself is wrapped in RequireAuth, so the token is known to exist by
 * the time this mounts. All reads and writes are scoped to that customer by the
 * WordPress endpoint, not by an ID supplied from the browser.
 */
export function AccountView() {
  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  const [profile, setProfile] = useState<AuthUser | null>(null);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    currentPassword: '',
  });
  /** Which order line is currently showing its review form, if any. */
  const [reviewing, setReviewing] = useState<string | null>(null);
  /** Per-line confirmation text after a review is posted. */
  const [reviewNotices, setReviewNotices] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Read the token once on mount. It is stable for the life of this page.
  useEffect(() => {
    const token = session.token;
    if (!token) return;

    void fetchOrders(token)
      .then(setOrders)
      .catch((error: AccountError) => setOrdersError(error.message))
      .finally(() => setLoadingOrders(false));

    void fetchProfile(token)
      .then((user) => {
        setProfile(user);
        setForm({
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          password: '',
          currentPassword: '',
        });
      })
      .catch((error: AccountError) => setProfileError(error.message));
  }, []);

  const update =
    (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => {
      setForm((previous) => ({ ...previous, [key]: event.target.value }));
      setFieldErrors((previous) => ({ ...previous, [key]: '' }));
      setSaved(false);
    };

  const submit = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProfileError(null);
    setSaved(false);

    const changingPassword = form.password.length > 0;

    const errors: Record<string, string> = {};
    if (form.firstName.trim().length < 2) errors.firstName = 'Enter your first name.';
    if (form.lastName.trim().length < 2) errors.lastName = 'Enter your last name.';
    if (!EMAIL_RE.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    if (changingPassword && form.password.length < 8) errors.password = 'Use at least 8 characters.';
    // The server enforces this too, but catching it here means a typo does not
    // cost a round trip and a "wrong password" message that reads like an attack.
    if (changingPassword && !form.currentPassword) {
      errors.currentPassword = 'Enter your current password to set a new one.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const token = session.token;
    if (!token) return;

    setSaving(true);
    try {
      const result = await updateProfile(token, {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        password: form.password,
        currentPassword: form.currentPassword,
      });

      // A password change invalidates every token issued before it, including
      // the one that made this request, so the server hands back a new one. Use
      // it, or the next request signs the customer out of their own account.
      if (result.token) {
        session.set(result.user, result.token);
      } else {
        // Keep the header and checkout prefill in sync with the saved details.
        session.set(result.user, token);
      }

      setProfile(result.user);
      setForm((previous) => ({ ...previous, password: '', currentPassword: '' }));
      setSaved(true);
    } catch (error) {
      const accountError = error as AccountError;
      // A wrong current password belongs under the field, not in a banner, so
      // the customer can see which box to fix.
      if (accountError.code === 'kaze_current_password_invalid') {
        setFieldErrors((previous) => ({ ...previous, currentPassword: accountError.message }));
      } else if (accountError.code === 'kaze_current_password_required') {
        setFieldErrors((previous) => ({ ...previous, currentPassword: accountError.message }));
      } else {
        setProfileError(accountError.message || 'Could not save your details. Try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[190px_1fr] lg:gap-14">
      <nav aria-label="Account" className="flex gap-2 lg:sticky lg:top-[100px] lg:h-fit lg:flex-col">
        <button
          type="button"
          onClick={() => setTab('orders')}
          aria-current={tab === 'orders' ? 'page' : undefined}
          className={`rounded-full px-4 py-2.5 text-left text-[12px] font-medium transition-colors ${
            tab === 'orders' ? 'bg-ink text-paper' : 'text-ink-60 hover:bg-mist hover:text-ink'
          }`}
        >
          Order history
        </button>
        <button
          type="button"
          onClick={() => setTab('details')}
          aria-current={tab === 'details' ? 'page' : undefined}
          className={`rounded-full px-4 py-2.5 text-left text-[12px] font-medium transition-colors ${
            tab === 'details' ? 'bg-ink text-paper' : 'text-ink-60 hover:bg-mist hover:text-ink'
          }`}
        >
          Edit details
        </button>
      </nav>

      <div>
        {tab === 'orders' ? (
          <section aria-labelledby="orders-title">
            <div className="flex items-end justify-between gap-4">
              <h2 id="orders-title" className="font-display text-[22px] font-bold tracking-[-0.03em]">
                Order history
              </h2>
              <span className="text-[11px] text-ink-40">{orders.length} order(s)</span>
            </div>

            {loadingOrders && (
              <p className="mt-8 flex items-center gap-2 text-[12.5px] text-ink-60">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Loading your orders…
              </p>
            )}

            {!loadingOrders && ordersError && (
              <p className="mt-8 rounded-[10px] border border-red-300/60 bg-red-50 px-4 py-3 text-[12px] text-red-800">
                {ordersError}
              </p>
            )}

            {!loadingOrders && !ordersError && orders.length === 0 && (
              <div className="mt-8 rounded-[14px] border border-ink/10 bg-mist/40 px-6 py-14 text-center">
                <Package className="mx-auto size-6 text-ink-40" strokeWidth={1.6} aria-hidden="true" />
                <p className="mt-4 text-[13px] font-medium">No orders yet</p>
                <p className="mx-auto mt-1.5 max-w-[300px] text-[11.5px] leading-relaxed text-ink-60">
                  When you place an order it will appear here with its current status.
                </p>
                <a href="/shop" className="btn btn-dark mt-6">
                  Browse the shop
                </a>
              </div>
            )}

            <ul className="mt-6 space-y-3">
              {orders.map((order) => {
                const open = expanded === order.id;
                return (
                  <li
                    key={order.id}
                    className="overflow-hidden rounded-[14px] border border-ink/12 bg-paper"
                  >
                    <button
                      type="button"
                      onClick={() => setExpanded(open ? null : order.id)}
                      aria-expanded={open}
                      className="flex w-full items-center gap-4 px-4 py-4 text-left transition-colors hover:bg-mist/40 sm:px-5"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-full border border-ink/15 text-ink">
                        <Package className="size-4" strokeWidth={1.7} aria-hidden="true" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[13px] font-semibold">Order #{order.number}</span>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${statusTone(order)}`}
                          >
                            {order.statusLabel}
                          </span>
                          {order.received && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-ink/8 px-2 py-0.5 text-[10px] font-medium text-ink">
                              <Check className="size-2.5" strokeWidth={2.4} aria-hidden="true" />
                              Order received
                            </span>
                          )}
                        </span>
                        <span className="mt-1 block text-[11px] text-ink-60">
                          {order.date} &middot; {itemSummary(order)}
                        </span>
                      </span>

                      <span className="text-[13px] font-medium tabular-nums">
                        {orderMoney(order.total, order.currency)}
                      </span>
                      <ChevronDown
                        className={`size-4 shrink-0 text-ink-40 transition-transform ${open ? 'rotate-180' : ''}`}
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    </button>

                    {open && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        className="overflow-hidden border-t border-ink/10 bg-mist/30 px-4 py-4 sm:px-5"
                      >
                        <div className="mb-5">
                          <p className="mb-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-40">
                            Order progress
                          </p>
                          <StatusTrail order={order} />
                        </div>

                        <OrderDetail order={order}>
                          <ul className="space-y-3">
                            {order.items.map((line, index) => {
                              const lineKey = `${order.id}-${line.productId}-${index}`;
                              return (
                                <OrderLineRow
                                  key={lineKey}
                                  line={line}
                                  order={order}
                                  open={reviewing === lineKey}
                                  notice={reviewNotices[lineKey]}
                                  onOpen={() => setReviewing(lineKey)}
                                  onClose={() => setReviewing(null)}
                                  onPosted={(message) => {
                                    setReviewNotices((previous) => ({
                                      ...previous,
                                      [lineKey]: message,
                                    }));
                                    setReviewing(null);
                                    // Refresh so the line flips to "You reviewed this"
                                    // and the aggregates stay server-driven.
                                    const token = session.token;
                                    if (token) {
                                      void fetchOrders(token).then(setOrders).catch(() => {});
                                    }
                                  }}
                                  onAlreadyReviewed={() => {
                                    setReviewNotices((previous) => ({
                                      ...previous,
                                      [lineKey]: 'You have already reviewed this product.',
                                    }));
                                    setReviewing(null);
                                    const token = session.token;
                                    if (token) {
                                      void fetchOrders(token).then(setOrders).catch(() => {});
                                    }
                                  }}
                                />
                              );
                            })}
                          </ul>
                        </OrderDetail>

                        <p className="mt-4 border-t border-ink/10 pt-3 text-[10.5px] leading-relaxed text-ink-60">
                          Status: {order.statusLabel}. Need help?{' '}
                          <a href="/contact" className="underline underline-offset-4 hover:text-ink">
                            Contact us
                          </a>{' '}
                          with your order number.
                        </p>
                      </motion.div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <section aria-labelledby="details-title">
            <h2 id="details-title" className="font-display text-[22px] font-bold tracking-[-0.03em]">
              Edit details
            </h2>
            <p className="mt-2 text-[12px] leading-relaxed text-ink-60">
              Signed in as {profile?.email ?? session.user?.email ?? 'your account'}.
            </p>

            <form onSubmit={submit} noValidate className="mt-7 max-w-[460px] space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[11.5px] font-medium">First name</span>
                  <input
                    value={form.firstName}
                    onChange={update('firstName')}
                    autoComplete="given-name"
                    aria-invalid={Boolean(fieldErrors.firstName)}
                    className="field field-square !py-3 !text-[12.5px]"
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
                    aria-invalid={Boolean(fieldErrors.lastName)}
                    className="field field-square !py-3 !text-[12.5px]"
                  />
                  {fieldErrors.lastName && (
                    <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.lastName}</span>
                  )}
                </label>
              </div>

              <label className="block">
                <span className="mb-1.5 block text-[11.5px] font-medium">Email</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={update('email')}
                  autoComplete="email"
                  aria-invalid={Boolean(fieldErrors.email)}
                  className="field field-square !py-3 !text-[12.5px]"
                />
                {fieldErrors.email && (
                  <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.email}</span>
                )}
              </label>

              <div className="border-t border-ink/10 pt-4">
                <p className="text-[11.5px] font-medium">Change password</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-ink-60">
                  Leave both boxes empty to keep your current password.
                </p>

                <label className="mt-3 block">
                  <span className="mb-1.5 block text-[11.5px] font-medium">Current password</span>
                  <input
                    type="password"
                    value={form.currentPassword}
                    onChange={update('currentPassword')}
                    autoComplete="current-password"
                    placeholder="Confirm it is you"
                    aria-invalid={Boolean(fieldErrors.currentPassword)}
                    className="field field-square !py-3 !text-[12.5px]"
                  />
                  {fieldErrors.currentPassword && (
                    <span className="mt-1 block text-[10.5px] text-red-700">
                      {fieldErrors.currentPassword}
                    </span>
                  )}
                </label>

                <label className="mt-3 block">
                  <span className="mb-1.5 block text-[11.5px] font-medium">New password</span>
                  <input
                    type="password"
                    value={form.password}
                    onChange={update('password')}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    aria-invalid={Boolean(fieldErrors.password)}
                    className="field field-square !py-3 !text-[12.5px]"
                  />
                  {fieldErrors.password && (
                    <span className="mt-1 block text-[10.5px] text-red-700">{fieldErrors.password}</span>
                  )}
                </label>

                <p className="mt-2.5 text-[10.5px] leading-relaxed text-ink-40">
                  Changing your password signs out every other device. Forgot it instead?{' '}
                  <a
                    href="/login?reset=1"
                    className="underline underline-offset-4 hover:text-ink"
                  >
                    Reset it by email
                  </a>
                  .
                </p>
              </div>

              <button type="submit" disabled={saving} className="btn btn-dark">
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Saving
                  </>
                ) : (
                  <>
                    <Pencil className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    Save changes
                  </>
                )}
              </button>

              {saved && (
                <p className="flex items-center gap-1.5 text-[11.5px] text-ink" role="status">
                  <Check className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                  Your details have been saved.
                </p>
              )}

              {profileError && (
                <p
                  className="rounded-[10px] border border-red-300/60 bg-red-50 px-3 py-2.5 text-[11.5px] text-red-800"
                  role="alert"
                >
                  {profileError}
                </p>
              )}
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
