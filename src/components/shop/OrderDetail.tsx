import { Check, Copy, CreditCard, MapPin, StickyNote, Truck } from 'lucide-react';
import { useState } from 'react';
import { orderMoney, type Order, type OrderAddress } from '../../lib/account';

/** Converts a WooCommerce money string into cents, for comparisons only. */
function cents(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

/**
 * The payment method as a customer would recognise it.
 *
 * `paymentMethodTitle` is set by WooCommerce at checkout ("Direct bank
 * transfer"). It is only empty on an order created outside the normal flow, in
 * which case the stored `paymentMethod` is a gateway slug like `bacs`, which is
 * an internal identifier rather than something to show a customer.
 */
function paymentLabel(order: Order): string {
  if (order.paymentMethodTitle) return order.paymentMethodTitle;
  if (!order.paymentMethod) return 'No payment method recorded.';
  return 'Payment method not recorded.';
}

/**
 * Whether the order has actually been paid, in the customer's terms.
 *
 * This is not simply `datePaid`, because a cancelled or refunded order can have
 * a payment date and still not be money the studio kept. Status is the honest
 * signal for those, so it wins.
 */
function paymentState(order: Order): string {
  if (order.status === 'refunded') return 'Refunded.';
  if (order.status === 'cancelled' || order.status === 'failed') return 'Not paid.';
  if (order.datePaid) return 'Paid.';
  if (order.status === 'on-hold' || order.status === 'pending') {
    return 'Awaiting payment.';
  }
  return 'No payment date recorded.';
}

/** A labelled block used for the address and payment columns. */
function DetailBlock({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[10px] border border-ink/10 bg-paper/70 p-3.5">
      <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-ink-40">
        {icon}
        {title}
      </p>
      <div className="mt-2 text-[11.5px] leading-relaxed text-ink-80">{children}</div>
    </div>
  );
}

/** One address, with a copy button so the customer can reuse it. */
function AddressBlock({
  title,
  icon,
  address,
}: {
  title: string;
  icon: React.ReactNode;
  address: OrderAddress;
}) {
  const [copied, setCopied] = useState(false);
  const text = address.lines.join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard blocked (insecure context or denied). The address is on
         screen either way, so failing silently is the right call. */
    }
  };

  return (
    <DetailBlock title={title} icon={icon}>
      {address.lines.length > 0 ? (
        <>
          <address className="not-italic">
            {address.lines.map((line, index) => (
              <span key={`${line}-${index}`} className="block">
                {line}
              </span>
            ))}
          </address>
          <button
            type="button"
            onClick={() => void copy()}
            className="mt-2 inline-flex items-center gap-1 text-[10px] text-ink-60 underline underline-offset-4 hover:text-ink"
          >
            {copied ? (
              <>
                <Check className="size-2.5" strokeWidth={2.6} aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="size-2.5" strokeWidth={2} aria-hidden="true" />
                Copy address
              </>
            )}
          </button>
        </>
      ) : (
        <span className="text-ink-40">Not provided.</span>
      )}
    </DetailBlock>
  );
}

/**
 * The expanded body of an order: what was bought, where it is going, and how it
 * was paid.
 *
 * Every figure comes from the order record as WooCommerce stored it. Nothing is
 * recalculated here, so this cannot disagree with the invoice the customer was
 * emailed. `subtotal`, `discount`, `shipping` and `tax` are shown only when they
 * differ from the total, so a plain order does not sprout a wall of zeros.
 *
 * The line items arrive as `children` rather than being rendered here, because
 * each line also carries the review affordance, and that state lives in
 * `AccountView`. Rendering them in both places duplicated every product.
 */
export function OrderDetail({ order, children }: { order: Order; children: React.ReactNode }) {
  const currency = order.currency;

  /** Formats one of the order's money strings, which are in currency units. */
  const format = (value: string) => orderMoney(value, currency);

  const discount = cents(order.discountTotal);
  const shipping = cents(order.shippingTotal);
  const tax = cents(order.totalTax);
  const refunded = cents(order.totalRefunded);

  // Show the breakdown rows only when they carry information. With no coupon,
  // no shipping cost and no tax, the subtotal equals the total and repeating it
  // would be noise. A refund always warrants the block, since the total alone
  // would otherwise read as money still owed.
  const showBreakdown = discount > 0 || shipping > 0 || tax > 0 || refunded > 0;

  return (
    <div className="space-y-4">
      {/* The caller's line items, with their review buttons. */}
      <div>
        <p className="mb-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-40">
          {order.items.length === 1 ? 'Item' : `Items (${order.items.length})`}
        </p>
        {children}
      </div>

      {/* Price breakdown. Only the rows that differ from the total. */}
      {showBreakdown && (
        <div className="rounded-[10px] border border-ink/10 bg-paper/70 px-3.5 py-3">
          <dl className="space-y-1.5 text-[11.5px]">
            <div className="flex justify-between">
              <dt className="text-ink-60">Subtotal</dt>
              <dd className="tabular-nums">{format(order.subtotal)}</dd>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-forest">
                <dt>
                  Discount
                  {order.coupons.length > 0 && (
                    <span className="ml-1 text-[10px] uppercase tracking-[0.04em] text-ink-60">
                      {order.coupons.join(', ')}
                    </span>
                  )}
                </dt>
                <dd className="tabular-nums" data-testid="order-discount">
                  {format(`-${order.discountTotal}`)}
                </dd>
              </div>
            )}
            {shipping > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-60">Delivery</dt>
                <dd className="tabular-nums">{format(order.shippingTotal)}</dd>
              </div>
            )}
            {tax > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-60">Tax</dt>
                <dd className="tabular-nums">{format(order.totalTax)}</dd>
              </div>
            )}
            {refunded > 0 && (
              <div className="flex justify-between text-forest">
                <dt>Refunded</dt>
                <dd className="tabular-nums" data-testid="order-refunded">
                  {format(`-${order.totalRefunded}`)}
                </dd>
              </div>
            )}
          </dl>
          <div className="mt-2 flex justify-between border-t border-ink/10 pt-2 font-display text-[12.5px] font-bold">
            {/* Labelled "Order total" rather than "Total" when money came back,
                so it reads as the original charge and not as a balance owed
                next to the refund row. */}
            <span>{refunded > 0 ? 'Order total' : 'Total'}</span>
            <span className="tabular-nums" data-testid="order-total">
              {format(order.total)}
            </span>
          </div>
          {/* WooCommerce keeps the original total on a refunded order, so state
              plainly what actually came back rather than letting the total read
              as money still owed. */}
          {refunded > 0 && (
            <p className="mt-1.5 text-[10.5px] text-ink-60">
              {refunded >= cents(order.total)
                ? 'This order was refunded in full, so nothing was charged.'
                : `${format(order.totalRefunded)} of this total was refunded.`}
            </p>
          )}
        </div>
      )}

      {/* Addresses, payment and dates. `items-start` keeps a short block from
          stretching to match a tall neighbour, which left dead space under the
          delivery address. */}
      <div className="grid items-start gap-2.5 sm:grid-cols-2">
        <AddressBlock
          title="Billing address"
          icon={<MapPin className="size-2.5" strokeWidth={2} aria-hidden="true" />}
          address={order.billing}
        />

        {order.sameAddress ? (
          <DetailBlock
            title="Delivery address"
            icon={<Truck className="size-2.5" strokeWidth={2} aria-hidden="true" />}
          >
            <span className="text-ink-60">Same as billing address.</span>
            {order.shippingMethods.length > 0 ? (
              <span className="mt-1.5 block">
                {order.shippingMethods.map((method) => method.name).join(', ')}
              </span>
            ) : (
              <span className="mt-1.5 block text-ink-40">
                No delivery method recorded. It is arranged by the studio.
              </span>
            )}
          </DetailBlock>
        ) : (
          <AddressBlock
            title="Delivery address"
            icon={<Truck className="size-2.5" strokeWidth={2} aria-hidden="true" />}
            address={order.shipping}
          />
        )}

        <DetailBlock
          title="Payment"
          icon={<CreditCard className="size-2.5" strokeWidth={2} aria-hidden="true" />}
        >
          <span className="block">{paymentLabel(order)}</span>
          {/* The settled/unsettled state, not the timestamp: the exact time
              already appears under Order dates, and repeating it here read as
              two different facts. */}
          <span className="mt-1 block text-[10.5px] text-ink-60">
            {paymentState(order)}
          </span>
          {order.billing.fields.email && (
            <span className="mt-1.5 block break-all text-[10.5px] text-ink-60">
              {order.billing.fields.email}
            </span>
          )}
          {order.billing.fields.phone && (
            <span className="mt-0.5 block text-[10.5px] text-ink-60">
              {order.billing.fields.phone}
            </span>
          )}
        </DetailBlock>

        <DetailBlock
          title="Order dates"
          icon={<Check className="size-2.5" strokeWidth={2} aria-hidden="true" />}
        >
          <dl className="space-y-1 text-[10.5px]">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-60">Placed</dt>
              <dd className="tabular-nums">{order.dateCreated || order.date}</dd>
            </div>
            {order.datePaid && (
              <div className="flex justify-between gap-3">
                <dt className="text-ink-60">Paid</dt>
                <dd className="tabular-nums">{order.datePaid}</dd>
              </div>
            )}
            {order.dateCompleted && (
              <div className="flex justify-between gap-3">
                <dt className="text-ink-60">Completed</dt>
                <dd className="tabular-nums">{order.dateCompleted}</dd>
              </div>
            )}
          </dl>
        </DetailBlock>
      </div>

      {/* The customer's own note to the store, if they left one. Internal order
          notes are deliberately never shown: they are admin-only. */}
      {order.customerNote && (
        <DetailBlock
          title="Your note to the studio"
          icon={<StickyNote className="size-2.5" strokeWidth={2} aria-hidden="true" />}
        >
          <span className="whitespace-pre-line">{order.customerNote}</span>
        </DetailBlock>
      )}
    </div>
  );
}
