import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, CreditCard, Loader2, Lock, Store, X } from 'lucide-react';
import { cart } from '../../lib/cart-store';
import { session } from '../../lib/auth-store';
import {
  StoreError,
  addItem,
  applyCoupon,
  checkout as placeOrder,
  clearCart,
  fetchCountries,
  fetchPaymentMethods,
  initCart,
  removeCoupon,
  storeAmountToCents,
  updateCartCustomer,
  type CountryOptions,
  type PaymentMethod,
  type StoreCart,
} from '../../lib/store-api';
import { money } from '../../lib/utils';
import { fetchOrders } from '../../lib/account';
import { coupons } from '../../lib/coupon-store';
import type { CartLine } from '../../lib/types';

type FieldErrors = Record<string, string>;

/**
 * Turns a WooCommerce `rest_invalid_param` response into field-level messages.
 *
 * WooCommerce reports errors against `billing_address` / `shipping_address`
 * with a machine code such as `invalid_postcode`. Showing the raw message
 * "Invalid parameter(s): billing_address, shipping_address" tells the customer
 * nothing, so map it to the input they can actually fix.
 */
function addressErrors(error: StoreError): FieldErrors {
  const details = error.data?.details as
    | Record<string, { code?: string; message?: string }>
    | undefined;
  const errors: FieldErrors = {};

  for (const value of Object.values(details ?? {})) {
    const code = String(value?.code ?? '');
    const message = String(value?.message ?? '');
    const field = /postcode/i.test(code)
      ? 'postcode'
      : /state/i.test(code)
        ? 'state'
        : /country/i.test(code)
          ? 'country'
          : /phone/i.test(code)
            ? 'phone'
            : /email/i.test(code)
              ? 'email'
              : /first_name/i.test(code)
                ? 'firstName'
                : /last_name/i.test(code)
                  ? 'lastName'
                  : /city/i.test(code)
                    ? 'city'
                    : /address/i.test(code)
                      ? 'address'
                      : null;

    if (field) errors[field] = message;
  }

  return errors;
}

/**
 * Replaces the server side cart with the local bag and applies the address.
 *
 * The Store API has no "replace cart" route, so the existing cart is emptied and
 * each line re-added. Re-adding by product ID is deliberate: it makes WooCommerce
 * re-price every line from the live product, which is what exposes a price change
 * instead of silently trusting the figure stored in the browser.
 *
 * Promo codes are re-applied afterwards, because emptying the cart drops them.
 * They are re-applied rather than assumed: WooCommerce validates each one again,
 * so an expired code simply does not come back.
 */
async function rebuildServerCart(
  lines: CartLine[],
  form: {
    firstName: string;
    lastName: string;
    email: string;
    address: string;
    city: string;
    state: string;
    postcode: string;
    country: string;
  },
  codes: string[] = [],
): Promise<StoreCart> {
  await initCart();
  await clearCart();

  let latest: StoreCart | null = null;
  for (const line of lines) {
    latest = await addItem(line.productId, line.quantity);
  }

  // Re-apply each code, tolerating the ones the store no longer accepts. A dead
  // code must not stop the cart from being priced.
  for (const code of codes) {
    try {
      latest = await applyCoupon(code);
    } catch {
      /* expired, deleted or no longer applicable: the caller drops it */
    }
  }

  const address = {
    first_name: form.firstName.trim(),
    last_name: form.lastName.trim(),
    address_1: form.address.trim(),
    city: form.city.trim(),
    // Always sent, even when blank: WooCommerce merges the posted address over
    // the stored one, so an omitted `state` would resurrect the account's old
    // value and fail validation against the newly chosen country.
    state: form.state.trim(),
    postcode: form.postcode.trim(),
    country: form.country,
  };

  // Only ask for shipping and tax once the address can actually be validated.
  // A half typed postcode would make WooCommerce reject the whole update.
  const addressReady =
    address.first_name.length >= 2 &&
    address.last_name.length >= 2 &&
    address.address_1.length >= 4 &&
    address.city.length >= 2 &&
    address.postcode.length >= 2 &&
    address.country.length === 2;

  if (!addressReady) {
    return latest ?? (await initCart());
  }

  return updateCartCustomer({
    billing: { ...address, email: form.email.trim() },
    shipping: address,
  });
}

/** Turns a Store API cart failure into something a shopper can act on. */
function cartProblem(error: StoreError): string | null {
  const message = String(error.message ?? '').replace(/&quot;/g, '"').replace(/&#\d+;/g, '');
  if (/not found and cannot be added/i.test(message)) {
    return 'An item in your bag is no longer available. Remove it to continue.';
  }
  if (/maximum quantity/i.test(message) || error.code === 'invalid_quantity') {
    return message || 'The quantity in your bag is higher than we have in stock.';
  }
  if (/out of stock|insufficient stock|not enough stock/i.test(message)) {
    return 'An item in your bag is out of stock. Remove it to continue.';
  }
  if (error.code === 'network') {
    return 'We could not reach the store to price your order. Check your connection and try again.';
  }
  return null;
}

/** Inline validation notice for a single checkout field. */
function FieldNotice({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span className="mt-1 block text-[10.5px] leading-snug text-red-700" role="alert">
      {message}
    </span>
  );
}

/**
 * Serialises cart mutations.
 *
 * Every write to the server side cart starts by emptying it (`clearCart`), so two
 * overlapping writes can lose each other's work: a rebuild triggered by typing a
 * postcode, plus a coupon applied in the same moment, leaves a cart with the
 * lines but no code, or the code but no lines. Chaining the operations means each
 * one sees the finished state of the previous.
 *
 * Module level rather than component state on purpose: the checkout is a single
 * island today, but a second consumer of the same server cart must not be able to
 * interleave either.
 */
let cartQueue: Promise<unknown> = Promise.resolve();

function withCartLock<T>(task: () => Promise<T>): Promise<T> {
  const run = cartQueue.then(task, task);
  // Swallow rejection in the chain so one failed task does not poison the queue.
  cartQueue = run.catch(() => undefined);
  return run;
}

type Step = 1 | 2 | 3;

const steps: Array<{ id: Step; label: string }> = [
  { id: 1, label: 'Customer Information' },
  { id: 2, label: 'Delivery Method' },
  { id: 3, label: 'Payment Method' },
];

/**
 * Checkout against real WooCommerce.
 *
 * The cart lives in localStorage, but WooCommerce owns the money: this pushes
 * each line into a Store API cart so shipping, tax and stock are calculated by
 * the store, then places a genuine order attributed to the signed in customer.
 */
export function CheckoutView() {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [mounted, setMounted] = useState(false);
  const [focus, setFocus] = useState<Step>(1);
  const [status, setStatus] = useState<'idle' | 'processing' | 'done'>('idle');
  const [showErrors, setShowErrors] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  /**
   * The order WooCommerce actually created. `total` is the amount it charged,
   * read back from the order, not the estimate that was on screen: the two can
   * differ if the store re-priced something between the summary and the charge.
   */
  const [order, setOrder] = useState<{
    id: number;
    number: string;
    status: string;
    total: string | null;
    currency: string;
  } | null>(null);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<string>('');
  const [customerName, setCustomerName] = useState('');

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    address: '',
    city: '',
    state: '',
    postcode: '',
    // Seeded from the store's default country once countries load. Never
    // hardcoded: WooCommerce validates postcode and state against it.
    country: '',
  });

  const [countryOptions, setCountryOptions] = useState<CountryOptions>({
    countries: [],
    defaultCountry: '',
    defaultState: '',
  });

  /**
   * The cart as WooCommerce sees it.
   *
   * This, not the local cart, is the source of the money shown on screen. The
   * local cart stores the price that was current when the item was added, and on
   * a static storefront that can be older than the store: a stale price would
   * otherwise be displayed right next to a Place order button that charges a
   * different amount. WooCommerce is asked to price the cart and its totals are
   * what the summary renders.
   */
  const [serverCart, setServerCart] = useState<StoreCart | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  /** Identity of the request in flight, so only the newest one may write state. */
  const syncSequence = useRef(0);
  /** Last totals the customer was shown; sent as `expected_total` at checkout. */
  const shownTotalRef = useRef<string>('');

  /** Promo code the customer is typing. */
  const [codeInput, setCodeInput] = useState('');
  /** Notice shown under the promo field: an error, or a confirmation. */
  const [codeNotice, setCodeNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  /** Codes remembered locally, re-applied on every cart rebuild. */
  const [savedCodes, setSavedCodes] = useState<string[]>([]);

  useEffect(() => {
    setMounted(true);
    const unsubscribe = cart.subscribe(setLines);

    // Codes survive a reload; WooCommerce re-validates them on the first rebuild.
    setSavedCodes(coupons.list());

    // Prefill from the signed in account so the customer is not retyping
    // details WordPress already holds.
    const state = session.current;
    if (state.user) {
      const user = state.user;
      setCustomerName(user.firstName || user.displayName);
      setForm((previous) => ({
        ...previous,
        firstName: previous.firstName || user.firstName,
        lastName: previous.lastName || user.lastName,
        email: previous.email || user.email,
      }));
    }

    void fetchPaymentMethods().then((available) => {
      setMethods(available);
      setPaymentMethod((current) => current || available[0]?.id || '');
    });

    // WooCommerce rejects an address whose country, state or postcode do not
    // agree, so the form offers exactly the values the store validates against.
    void fetchCountries().then((options) => {
      setCountryOptions(options);
      setForm((previous) =>
        previous.country
          ? previous
          : {
              ...previous,
              country: options.defaultCountry,
              state: options.defaultState,
            },
      );
    });

    return unsubscribe;
  }, []);

  /**
   * Pushes the local bag and the current address to WooCommerce and keeps the
   * returned totals.
   *
   * Runs on mount and whenever the bag or the destination changes, debounced so
   * typing a postcode does not fire a request per keystroke. Only the newest
   * response is allowed to update state, so a slow early request cannot
   * overwrite a newer total.
   */
  useEffect(() => {
    if (lines.length === 0 || !form.country) return;
    if (status === 'processing' || status === 'done') return;

    const sequence = ++syncSequence.current;
    const timer = window.setTimeout(() => {
      setSyncing(true);
      void withCartLock(() => rebuildServerCart(lines, form, savedCodes))
        .then((next) => {
          if (sequence !== syncSequence.current) return;
          setServerCart(next);
          setSyncError(null);
          shownTotalRef.current = next.totals.total_price;

          // The store's coupon list is authoritative: a code it no longer
          // accepts has already been dropped from the cart, so stop re-applying
          // it and stop showing it. Comparing as sets keeps this from looping,
          // since an unchanged list produces no state update.
          const applied = next.coupons.map((coupon) => coupon.code.toLowerCase());
          setSavedCodes((current) => {
            if (current.length === applied.length && current.every((code) => applied.includes(code))) {
              return current;
            }
            coupons.clear();
            applied.forEach((code) => coupons.add(code));
            return applied;
          });
        })
        .catch((caught) => {
          if (sequence !== syncSequence.current) return;
          const error = caught as StoreError;
          // A missing or over-ordered product is worth saying out loud: the
          // bag holds something the store will not sell, so checkout cannot
          // succeed until it is fixed.
          setSyncError(cartProblem(error) ?? null);
        })
        .finally(() => {
          if (sequence === syncSequence.current) setSyncing(false);
        });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [
    lines,
    form.country,
    form.state,
    form.postcode,
    form.city,
    form.address,
    form.firstName,
    form.lastName,
    form.email,
    savedCodes,
    status,
  ]);

  const minorUnit = serverCart?.totals.currency_minor_unit ?? 2;
  const serverSubtotal = serverCart ? storeAmountToCents(serverCart.totals.total_items, minorUnit) : null;
  const serverShipping = serverCart
    ? storeAmountToCents(serverCart.totals.total_shipping, minorUnit)
    : null;
  const serverTax = serverCart ? storeAmountToCents(serverCart.totals.total_tax, minorUnit) : null;
  const serverTotal = serverCart ? storeAmountToCents(serverCart.totals.total_price, minorUnit) : null;
  const serverDiscount = serverCart
    ? storeAmountToCents(serverCart.totals.total_discount, minorUnit)
    : 0;
  const hasServerTotals = serverTotal !== null;

  const currency = serverCart?.totals.currency_code || lines[0]?.currency || 'USD';

  /**
   * Pre-fetch subtotal, from the bag.
   *
   * Only the subtotal is estimated locally. Shipping and tax are deliberately
   * never guessed: this store has no shipping zone and no tax rate configured, so
   * the config values would be fiction, and showing them meant the summary could
   * claim one total while WooCommerce charged another. Until the store answers,
   * those rows read "Calculated by the store".
   */
  const localSubtotal = lines.reduce((total, line) => total + line.price * line.quantity, 0);

  const subtotal = serverSubtotal ?? localSubtotal;
  const shipping = serverShipping ?? 0;
  const tax = serverTax ?? 0;
  const total = serverTotal ?? localSubtotal;

  // Shipping can be genuinely unknown before an address is set. Say so rather
  // than inventing a number.
  const shippingKnown = hasServerTotals ? serverCart?.has_calculated_shipping !== false : false;
  const shippingLabel = !shippingKnown
    ? 'Calculated by the store'
    : shipping === 0
      ? 'Free'
      : money(shipping, currency);

  // True when the store's price differs from the price frozen into the bag. The
  // customer is told before paying, since the order will be charged the store's
  // figure.
  const staleLines = serverCart
    ? serverCart.items
        .map((item) => {
          const local = lines.find((line) => line.productId === item.id);
          if (!local || item.quantity <= 0) return null;
          // The item payload has no unit price, so derive it from the line total.
          const unit = Math.round(
            storeAmountToCents(item.totals.line_subtotal, minorUnit) / item.quantity,
          );
          return unit === local.price ? null : { name: item.name, was: local.price, now: unit };
        })
        .filter((entry): entry is { name: string; was: number; now: number } => entry !== null)
    : [];

  /**
   * Codes the store has actually accepted, with their discounts.
   *
   * Read from the server cart rather than from local state: a code the customer
   * typed is only real once WooCommerce has applied it, and this list is what
   * the summary renders and the remove buttons act on.
   */
  const appliedCodes = (serverCart?.coupons ?? []).map((coupon) => ({
    code: coupon.code,
    discount: storeAmountToCents(coupon.totals.total_discount, minorUnit),
  }));

  const update =
    (key: keyof typeof form) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setForm((previous) => ({ ...previous, [key]: event.target.value }));
      // Clear the notice as soon as the customer edits the offending field.
      setFieldErrors((previous) => ({ ...previous, [key]: '' }));
    };

  // Changing country resets the state, because state codes are only meaningful
  // within one country (and many countries have none at all).
  const selectCountry = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const country = event.target.value;
    const next = countryOptions.countries.find((item) => item.code === country);
    setForm((previous) => ({
      ...previous,
      country,
      state: next && next.states.length === 1 ? next.states[0].code : '',
    }));
  };

  const selectedCountry = countryOptions.countries.find((item) => item.code === form.country);
  const states = selectedCountry?.states ?? [];
  // Only ask for a state when the country actually has subdivisions.
  const stateRequired = states.length > 0;

  /**
   * Applies the typed promo code against the live server cart.
   *
   * The code is validated by WooCommerce, not by a pattern in the browser: only
   * the store knows whether a code exists, has expired, or applies to this bag.
   * A rejection is shown verbatim (cleaned of HTML entities) because WooCommerce
   * already words it for a customer, for example "Coupon "summer" cannot be
   * applied because it does not exist."
   */
  const applyCode = async () => {
    const code = codeInput.trim();
    if (!code || codeBusy) return;

    setCodeBusy(true);
    setCodeNotice(null);

    try {
      // Apply against the cart the store currently holds, under the same lock as
      // the rebuild, so the two cannot interleave and lose each other's work.
      const next = await withCartLock(() => applyCoupon(code));
      setServerCart(next);
      shownTotalRef.current = next.totals.total_price;

      const applied = next.coupons.map((entry) => entry.code.toLowerCase());
      coupons.clear();
      applied.forEach((entry) => coupons.add(entry));
      setSavedCodes(applied);

      const saved = next.totals.total_discount
        ? storeAmountToCents(next.totals.total_discount, minorUnit)
        : 0;
      setCodeNotice({
        kind: 'ok',
        text: saved > 0 ? `Code applied. You saved ${money(saved, currency)}.` : 'Code applied.',
      });
      setCodeInput('');
      setSyncError(null);
    } catch (caught) {
      const error = caught as StoreError;
      // `cleanStoreMessage` already ran inside the client, so this is readable.
      setCodeNotice({
        kind: 'error',
        text: error.message || 'That code could not be applied.',
      });
    } finally {
      setCodeBusy(false);
    }
  };

  /** Removes an applied code and shows the undiscounted totals again. */
  const removeCode = async (code: string) => {
    if (codeBusy) return;
    setCodeBusy(true);
    setCodeNotice(null);

    try {
      const next = await withCartLock(() => removeCoupon(code));
      setServerCart(next);
      shownTotalRef.current = next.totals.total_price;

      const applied = next.coupons.map((entry) => entry.code.toLowerCase());
      coupons.clear();
      applied.forEach((entry) => coupons.add(entry));
      setSavedCodes(applied);
      setCodeNotice({ kind: 'ok', text: 'Code removed.' });
    } catch (caught) {
      const error = caught as StoreError;
      setCodeNotice({ kind: 'error', text: error.message || 'That code could not be removed.' });
    } finally {
      setCodeBusy(false);
    }
  };

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());

  /**
   * Client-side checks give immediate, specific notices instead of waiting for
   * WooCommerce to return a generic "Invalid parameter(s)" error at the very
   * end of checkout.
   */
  const validateFields = (): FieldErrors => {
    const errors: FieldErrors = {};
    if (form.firstName.trim().length < 2) errors.firstName = 'Enter at least 2 characters.';
    if (form.lastName.trim().length < 2) errors.lastName = 'Enter at least 2 characters.';
    if (!emailValid) errors.email = 'Enter a valid email address, like you@example.com.';
    if (form.address.trim().length < 4) errors.address = 'Enter at least 4 characters.';
    if (form.city.trim().length < 2) errors.city = 'Enter at least 2 characters.';
    if (!form.country) errors.country = 'Select a country.';

    const postcode = form.postcode.trim();
    if (postcode.length < 2) {
      errors.postcode = 'Enter a valid postcode.';
    } else if (form.country === 'US' && !/^\d{5}(-\d{4})?$/.test(postcode)) {
      errors.postcode = 'A US ZIP code is 5 digits, for example 94103.';
    } else if (form.country === 'NG' && !/^\d{6}$/.test(postcode)) {
      errors.postcode = 'A Nigerian postcode is 6 digits, for example 800001.';
    }

    if (stateRequired && !form.state) errors.state = 'Select a state or region.';
    if (!paymentMethod) errors.payment = 'Select a payment method.';
    return errors;
  };

  // Derive step validity from the same checks that produce the notices, so the
  // step badges and the inline messages can never disagree.
  const liveErrors = validateFields();
  const addressKeys = [
    'firstName',
    'lastName',
    'email',
    'address',
    'city',
    'country',
    'postcode',
    'state',
  ] as const;

  const customerValid = addressKeys.every((key) => !liveErrors[key]);

  const paymentValid = Boolean(paymentMethod);

  const hasVisibleErrors = Object.values(fieldErrors).some(Boolean);

  const stepDone = (id: Step) =>
    id === 1 ? customerValid : id === 2 ? true : paymentValid;

  const firstIncomplete = useMemo<Step | null>(() => {
    if (!customerValid) return 1;
    if (!paymentValid) return 3;
    return null;
  }, [customerValid, paymentValid]);

  const goToStep = (id: Step) => {
    setFocus(id);
    document
      .getElementById(`checkout-step-${id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const submit = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    setFieldErrors({});

    const errors = validateFields();
    const invalid = Object.keys(errors);
    if (invalid.length > 0) {
      setFieldErrors(errors);
      setShowErrors(true);
      if (firstIncomplete) goToStep(firstIncomplete);
      // Focus the first bad input so the notice is immediately visible.
      window.setTimeout(() => {
        const first = document.querySelector<HTMLElement>('[aria-invalid="true"]');
        first?.focus();
      }, 0);
      return;
    }

    setStatus('processing');

    // The total the customer actually saw on screen, captured before anything is
    // re-priced. This must not be refreshed below: the whole point of sending it
    // is that WooCommerce compares the order against the displayed figure and
    // refuses to charge more.
    const displayedTotal = shownTotalRef.current;

    try {
      // Rebuild the server side cart from the local one and re-apply the address,
      // so WooCommerce prices and stocks the order authoritatively. Promo codes
      // go back on too, otherwise placing the order would quietly drop them.
      const fresh = await withCartLock(() => rebuildServerCart(lines, form, savedCodes));
      setServerCart(fresh);

      const address = {
        first_name: form.firstName.trim(),
        last_name: form.lastName.trim(),
        address_1: form.address.trim(),
        city: form.city.trim(),
        // Always sent, even when blank: WooCommerce merges the posted address
        // over the customer's stored one, so omitting `state` would resurrect
        // the account's old state and fail validation against the new country.
        state: form.state.trim(),
        postcode: form.postcode.trim(),
        country: form.country,
      };

      const result = await placeOrder({
        billing: { ...address, email: form.email.trim() },
        shipping: address,
        paymentMethod,
        token: session.token,
        // Ask WooCommerce to refuse the order if it would charge more than the
        // total the customer just saw, rather than silently charging the new one.
        expectedTotal: displayedTotal || undefined,
      });

      setOrder({
        id: result.order_id,
        number: result.order_number || String(result.order_id),
        status: result.status,
        total: null,
        currency,
      });
      setStatus('done');
      cart.clear();
      // The codes have done their job and belong to that order, not the next one.
      coupons.clear();
      setSavedCodes([]);

      // Read the charged amount back from the order itself. The Store API does
      // not return the order total, and the figure on screen was a quote, so the
      // confirmation must quote WooCommerce's own number.
      void fetchOrders(session.token ?? '')
        .then((orders) => {
          const placed = orders.find((entry) => entry.id === result.order_id);
          if (!placed) return;
          setOrder((current) =>
            current && current.id === placed.id
              ? { ...current, total: placed.total, currency: placed.currency }
              : current,
          );
        })
        .catch(() => {
          /* The order exists either way; the total is a nice to have. */
        });
    } catch (caught) {
      const error = caught as StoreError;
      const mapped = error.code === 'rest_invalid_param' ? addressErrors(error) : {};

      if (error.code === 'woocommerce_rest_checkout_total_mismatch') {
        // The store re-priced the order above what was displayed. Show the new
        // figure and let the customer decide, instead of charging it silently.
        setServerError(
          'The total changed while you were checking out. The summary now shows the updated price. Review it and place your order again.',
        );
        // Re-price from the store so the summary reflects the new figure. The
        // displayed total is updated too, so a second attempt is accepted once
        // the customer has seen it.
        void withCartLock(() => rebuildServerCart(lines, form, savedCodes))
          .then((next) => {
            setServerCart(next);
            shownTotalRef.current = next.totals.total_price;
          })
          .catch(() => setServerCart(null));
      } else if (Object.keys(mapped).length > 0) {
        // Replace the generic WooCommerce message with the field that is wrong.
        setFieldErrors(mapped);
        setServerError(null);
        setShowErrors(true);
        goToStep(1);
        window.setTimeout(() => {
          const first = document.querySelector<HTMLElement>('[aria-invalid="true"]');
          first?.focus();
        }, 0);
      } else {
        setServerError(
          cartProblem(error) ?? (error.message || 'We could not place your order. Try again.'),
        );
      }
      setStatus('idle');
    }
  };

  if (mounted && lines.length === 0 && status !== 'done') {
    return (
      <div className="rounded-[16px] border border-ink/10 bg-mist/40 px-6 py-20 text-center">
        <h2 className="font-display text-[22px] font-bold tracking-[-0.03em]">Nothing to check out</h2>
        <p className="mx-auto mt-2 max-w-[320px] text-[13px] leading-relaxed text-ink-60">
          Add a piece to your bag and come back. We will keep your cart saved on this device.
        </p>
        <a href="/shop" className="btn btn-dark mt-7">
          Shop the collection
        </a>
      </div>
    );
  }

  if (status === 'done' && order) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto max-w-[520px] rounded-[18px] border border-ink/10 bg-mist/40 px-6 py-16 text-center"
      >
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-ink text-paper">
          <Check className="size-6" strokeWidth={2.2} aria-hidden="true" />
        </span>
        <h2 className="mt-5 font-display text-[26px] font-extrabold tracking-[-0.04em]">
          Order placed
        </h2>
        <p className="mx-auto mt-3 max-w-[340px] text-[13px] leading-relaxed text-ink-60">
          Thank you, {customerName || form.firstName || 'friend'}. Your order is in and a
          confirmation is on its way to {form.email}.
        </p>
        <p className="mt-5 text-[11.5px] text-ink-40">
          Order reference #{order.number} &middot; status {order.status.replace(/-/g, ' ')}
        </p>
        {order.total !== null && (
          <p className="mt-2 text-[13px] tabular-nums" data-testid="placed-total">
            Total charged{' '}
            <strong className="font-medium">
              {money(Math.round(Number(order.total) * 100), order.currency)}
            </strong>
          </p>
        )}
        {paymentMethod === 'bacs' && (
          <p className="mx-auto mt-4 max-w-[360px] rounded-[10px] border border-ink/12 bg-paper px-4 py-3 text-[11.5px] leading-relaxed text-ink-60">
            Pay by bank transfer using <strong className="text-ink">#{order.number}</strong> as the
            reference. We ship as soon as the funds clear.
          </p>
        )}
        <a href="/shop" className="btn btn-dark mt-7">
          Keep shopping
        </a>
      </motion.div>
    );
  }

  const selectedMethod = methods.find((method) => method.id === paymentMethod);

  return (
    <form onSubmit={submit} noValidate className="grid gap-10 lg:grid-cols-[1.3fr_0.7fr] lg:gap-16">
      <div className="space-y-6">
        {steps.map((item) => {
          const done = stepDone(item.id);
          return (
            <section
              key={item.id}
              id={`checkout-step-${item.id}`}
              aria-labelledby={`checkout-step-${item.id}-title`}
              className={`scroll-mt-28 rounded-[14px] p-4 transition-colors duration-500 sm:p-5 ${
                focus === item.id ? 'bg-mist/60' : 'bg-transparent'
              }`}
            >
              <header className="flex items-center gap-3">
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-full border text-[11px] font-semibold transition-colors ${
                    done ? 'border-ink bg-ink text-paper' : 'border-ink/20 bg-paper text-ink-60'
                  }`}
                >
                  {done ? (
                    <Check className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  ) : (
                    item.id
                  )}
                </span>
                <h2
                  id={`checkout-step-${item.id}-title`}
                  className="font-display text-[15px] font-bold tracking-[-0.02em]"
                >
                  {item.label}
                </h2>
                {item.id < 3 && (
                  <button
                    type="button"
                    onClick={() => goToStep(item.id)}
                    className="ml-auto text-[11.5px] text-ink-60 underline underline-offset-4 hover:text-ink"
                  >
                    Edit
                  </button>
                )}
              </header>

              <div className="mt-4 sm:pl-11">
                {item.id === 1 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1.5 block text-[11.5px] font-medium">First name</span>
                      <input
                        value={form.firstName}
                        onChange={update('firstName')}
                        autoComplete="given-name"
                        placeholder="Michael"
                        aria-invalid={Boolean(fieldErrors.firstName)}
                        className="field field-square !py-3 !text-[12.5px]"
                      />
                      <FieldNotice message={fieldErrors.firstName} />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[11.5px] font-medium">Last name</span>
                      <input
                        value={form.lastName}
                        onChange={update('lastName')}
                        autoComplete="family-name"
                        placeholder="Abgoola"
                        aria-invalid={Boolean(fieldErrors.lastName)}
                        className="field field-square !py-3 !text-[12.5px]"
                      />
                      <FieldNotice message={fieldErrors.lastName} />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="mb-1.5 block text-[11.5px] font-medium">Email</span>
                      <input
                        type="email"
                        value={form.email}
                        onChange={update('email')}
                        autoComplete="email"
                        placeholder="you@example.com"
                        aria-invalid={Boolean(fieldErrors.email)}
                        className="field field-square !py-3 !text-[12.5px]"
                      />
                      <FieldNotice message={fieldErrors.email} />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="mb-1.5 block text-[11.5px] font-medium">Street address</span>
                      <input
                        value={form.address}
                        onChange={update('address')}
                        autoComplete="street-address"
                        placeholder="Pipeline road, Narayi"
                        aria-invalid={Boolean(fieldErrors.address)}
                        className="field field-square !py-3 !text-[12.5px]"
                      />
                      <FieldNotice message={fieldErrors.address} />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[11.5px] font-medium">Country / Region</span>
                      <select
                        value={form.country}
                        onChange={selectCountry}
                        autoComplete="country"
                        aria-invalid={Boolean(fieldErrors.country)}
                        className="field field-square !py-3 !text-[12.5px]"
                      >
                        {countryOptions.countries.length === 0 && (
                          <option value="">Loading countries…</option>
                        )}
                        {countryOptions.countries.map((country) => (
                          <option key={country.code} value={country.code}>
                            {country.name}
                          </option>
                        ))}
                      </select>
                      <FieldNotice message={fieldErrors.country} />
                    </label>
                    {stateRequired ? (
                      <label className="block">
                        <span className="mb-1.5 block text-[11.5px] font-medium">State / Region</span>
                        <select
                          value={form.state}
                          onChange={update('state')}
                          autoComplete="address-level1"
                          aria-invalid={Boolean(fieldErrors.state)}
                          className="field field-square !py-3 !text-[12.5px]"
                        >
                          <option value="">Select a state…</option>
                          {states.map((state) => (
                            <option key={state.code} value={state.code}>
                              {state.name}
                            </option>
                          ))}
                        </select>
                        <FieldNotice message={fieldErrors.state} />
                      </label>
                    ) : (
                      <label className="block">
                        <span className="mb-1.5 block text-[11.5px] font-medium">State / Region</span>
                        <input
                          value={form.state}
                          onChange={update('state')}
                          autoComplete="address-level1"
                          placeholder="Optional"
                          className="field field-square !py-3 !text-[12.5px]"
                        />
                      </label>
                    )}
                    <label className="block">
                      <span className="mb-1.5 block text-[11.5px] font-medium">City</span>
                      <input
                        value={form.city}
                        onChange={update('city')}
                        autoComplete="address-level2"
                        placeholder="San Francisco"
                        aria-invalid={Boolean(fieldErrors.city)}
                        className="field field-square !py-3 !text-[12.5px]"
                      />
                      <FieldNotice message={fieldErrors.city} />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[11.5px] font-medium">Postcode</span>
                      <input
                        value={form.postcode}
                        onChange={update('postcode')}
                        autoComplete="postal-code"
                        placeholder="94103"
                        aria-invalid={Boolean(fieldErrors.postcode)}
                        className="field field-square !py-3 !text-[12.5px]"
                      />
                      <FieldNotice message={fieldErrors.postcode} />
                    </label>
                  </div>
                )}

                {item.id === 2 && (
                  <div className="space-y-2.5">
                    <label className="flex cursor-pointer items-center gap-3 rounded-[10px] border border-ink bg-paper p-3.5">
                      <input
                        type="radio"
                        name="delivery"
                        defaultChecked
                        className="size-3.5 accent-[#41444B]"
                      />
                      <span className="flex-1">
                        <span className="block text-[12.5px] font-medium">Door delivery</span>
                        <span className="block text-[11px] text-ink-60">
                          3 to 5 business days, calculated by the store
                        </span>
                      </span>
                      <span className="text-[12px] tabular-nums">{shippingLabel}</span>
                    </label>
                    <p className="px-1 text-[10.5px] leading-relaxed text-ink-40">
                      {hasServerTotals
                        ? 'Shipping and tax are calculated by WooCommerce for this address.'
                        : 'Enter your address to see shipping and tax for your destination.'}
                    </p>
                  </div>
                )}

                {item.id === 3 && (
                  <div className="space-y-2.5">
                    {methods.length === 0 && (
                      <p className="rounded-[10px] border border-ink/15 bg-paper px-3.5 py-3 text-[11.5px] text-ink-60">
                        No payment method is enabled in WooCommerce yet. Enable one under
                        WooCommerce &gt; Settings &gt; Payments.
                      </p>
                    )}
                    {methods.map((method) => (
                      <label
                        key={method.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-[10px] border p-3.5 transition-colors ${
                          paymentMethod === method.id
                            ? 'border-ink bg-paper'
                            : 'border-ink/15 bg-paper/60 hover:border-ink/40'
                        }`}
                      >
                        <input
                          type="radio"
                          name="payment"
                          checked={paymentMethod === method.id}
                          onChange={() => {
                            setPaymentMethod(method.id);
                            setFieldErrors((previous) => ({ ...previous, payment: '' }));
                          }}
                          aria-invalid={Boolean(fieldErrors.payment)}
                          className="mt-0.5 size-3.5 accent-[#41444B]"
                        />
                        <span className="flex-1">
                          <span className="block text-[12.5px] font-medium">{method.title}</span>
                          {method.description && (
                            <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-60">
                              {method.description}
                            </span>
                          )}
                        </span>
                        <Store className="mt-0.5 size-3.5 text-ink-40" strokeWidth={1.7} aria-hidden="true" />
                      </label>
                    ))}
                    <FieldNotice message={fieldErrors.payment} />
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <aside className="lg:sticky lg:top-[100px] lg:self-start">
        <div className="rounded-[16px] border border-ink/10 bg-mist/40 p-6">
          <h2 className="font-display text-[18px] font-bold tracking-[-0.03em]">Summary</h2>

          {/* Promo code. Validated by WooCommerce, not by a pattern here: only
              the store knows whether a code exists or applies to this bag. */}
          <div className="mt-4">
            <label htmlFor="promo-code" className="sr-only">
              Promo code
            </label>
            {/* Not a <form>: this sits inside the checkout <form>, and HTML does
                not allow nested forms, so the inner one would be dropped and the
                Apply button would do nothing. Enter is handled on the input. */}
            <div className="flex items-center gap-2">
              <input
                id="promo-code"
                value={codeInput}
                onChange={(event) => {
                  setCodeInput(event.target.value);
                  setCodeNotice(null);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  // Never submit the checkout: a stray Enter in the promo field
                  // must not place the order.
                  event.preventDefault();
                  void applyCode();
                }}
                placeholder="Promo code"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={codeNotice?.kind === 'error'}
                aria-describedby={codeNotice ? 'promo-notice' : undefined}
                className="field field-square !py-2.5 !text-[12px]"
              />
              <button
                type="button"
                onClick={() => void applyCode()}
                disabled={codeBusy || codeInput.trim().length === 0}
                className="shrink-0 rounded-full border border-ink/20 px-4 py-2.5 text-[11.5px] font-medium transition-colors hover:border-ink disabled:opacity-40"
              >
                {codeBusy ? 'Checking' : 'Apply'}
              </button>
            </div>

            {appliedCodes.length > 0 && (
              <ul className="mt-2.5 space-y-1.5">
                {appliedCodes.map((entry) => (
                  <li
                    key={entry.code}
                    className="flex items-center justify-between gap-2 rounded-[8px] bg-forest-soft px-3 py-2 text-[11.5px]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Check className="size-3 shrink-0 text-forest" strokeWidth={2.6} aria-hidden="true" />
                      <span className="truncate font-medium uppercase tracking-[0.04em]">
                        {entry.code}
                      </span>
                      {entry.discount > 0 && (
                        <span className="shrink-0 tabular-nums text-ink-60">
                          {money(-entry.discount, currency)}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => void removeCode(entry.code)}
                      disabled={codeBusy}
                      className="shrink-0 rounded-full p-1 text-ink-60 transition-colors hover:bg-paper hover:text-ink disabled:opacity-40"
                      aria-label={`Remove promo code ${entry.code}`}
                    >
                      <X className="size-3.5" strokeWidth={2} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {codeNotice && (
              <p
                id="promo-notice"
                role={codeNotice.kind === 'error' ? 'alert' : 'status'}
                className={`mt-2 text-[10.5px] leading-relaxed ${
                  codeNotice.kind === 'error' ? 'text-red-700' : 'text-forest'
                }`}
              >
                {codeNotice.text}
              </p>
            )}
          </div>

          <ul className="mt-4 space-y-3 border-b border-ink/10 pb-4">
            {lines.map((line) => {
              // Prefer the store's line total so the list and the subtotal below
              // are priced by the same source.
              const serverItem = serverCart?.items.find((item) => item.id === line.productId);
              const lineTotal = serverItem
                ? storeAmountToCents(serverItem.totals.line_total, minorUnit)
                : line.price * line.quantity;
              const pricedByStore = Boolean(serverItem);

              return (
                <li key={line.key} className="flex items-center gap-3">
                  <img
                    src={line.image}
                    alt=""
                    width={48}
                    height={60}
                    className="h-[60px] w-[48px] rounded-[8px] bg-mist object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium">{line.name}</p>
                    <p className="text-[10.5px] text-ink-60">
                      {line.size} / {line.color} / x{line.quantity}
                    </p>
                  </div>
                  <span
                    className="text-[12px] tabular-nums"
                    data-priced-by={pricedByStore ? 'store' : 'local'}
                  >
                    {money(lineTotal, currency)}
                  </span>
                </li>
              );
            })}
          </ul>

          <dl className="mt-4 space-y-2.5 text-[12.5px]">
            <div className="flex justify-between">
              <dt className="text-ink-60">Subtotal</dt>
              <dd className="tabular-nums">{money(subtotal, currency)}</dd>
            </div>
            {serverDiscount > 0 && (
              <div className="flex justify-between text-forest">
                <dt>Discount</dt>
                <dd className="tabular-nums" data-testid="checkout-discount">
                  {money(-serverDiscount, currency)}
                </dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-ink-60">Delivery</dt>
              <dd className="tabular-nums">{shippingLabel}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-60">Tax</dt>
              <dd className="tabular-nums">{money(tax, currency)}</dd>
            </div>
            <div className="flex justify-between border-t border-ink/10 pt-3 font-display text-[15px] font-bold">
              <dt>Total</dt>
              <dd className="tabular-nums" data-testid="checkout-total">
                {money(total, currency)}
              </dd>
            </div>
          </dl>

          {!hasServerTotals && (
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-40" role="status">
              This is an estimate. WooCommerce confirms the final total for your address before
              the order is placed.
            </p>
          )}

          {staleLines.length > 0 && (
            <div
              className="mt-4 rounded-[10px] border border-ink/15 bg-paper px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-80"
              role="status"
            >
              <p className="font-medium">Prices changed since these went in your bag.</p>
              <ul className="mt-1.5 space-y-1">
                {staleLines.map((entry) => (
                  <li key={entry.name} className="flex justify-between gap-3 tabular-nums">
                    <span className="truncate">{entry.name}</span>
                    <span className="shrink-0 text-ink-60">
                      {money(entry.was, currency)} to {money(entry.now, currency)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-ink-60">
                The summary above uses the current store price, and that is what you will be
                charged.
              </p>
            </div>
          )}

          {syncError && (
            <p
              className="mt-4 rounded-[10px] border border-red-300/60 bg-red-50 px-3 py-2.5 text-[11.5px] leading-relaxed text-red-800"
              role="alert"
            >
              {syncError}
            </p>
          )}

          {syncing && (
            <p className="mt-3 flex items-center gap-2 text-[10.5px] text-ink-40">
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              Updating the store total
            </p>
          )}

          <button
            type="submit"
            disabled={status === 'processing'}
            className="btn btn-dark btn-block mt-5"
          >
            {status === 'processing' ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Placing order
              </>
            ) : (
              'Place order'
            )}
          </button>

          {showErrors && hasVisibleErrors && (
            <p className="mt-3 text-center text-[11px] text-red-700" role="alert">
              Check the highlighted fields above before placing your order.
            </p>
          )}

          {serverError && (
            <p
              className="mt-3 rounded-[10px] border border-red-300/60 bg-red-50 px-3 py-2.5 text-center text-[11px] leading-relaxed text-red-800"
              role="alert"
            >
              {serverError}
            </p>
          )}

          <p className="mt-3 flex items-center justify-center gap-1.5 text-[10.5px] text-ink-60">
            <Lock className="size-3" strokeWidth={1.8} aria-hidden="true" />
            Order is created in WooCommerce
            {selectedMethod ? ` via ${selectedMethod.title.toLowerCase()}` : ''}.
          </p>

          <a
            href="/cart"
            className="mt-3 block text-center text-[11px] text-ink-60 underline underline-offset-4 hover:text-ink"
          >
            Need to make changes? Return to your cart.
          </a>
        </div>

        <div className="mt-4 flex items-center justify-center gap-2 text-[10px] text-ink-40">
          <CreditCard className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          Visa, Mastercard, Amex, Apple Pay
        </div>
      </aside>
    </form>
  );
}
