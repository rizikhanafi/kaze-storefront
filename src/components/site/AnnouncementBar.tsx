import { useEffect, useState } from 'react';
import { fetchStoreNotice } from '../../lib/store-notice';

/**
 * A live deadline for the promotion, or nothing.
 *
 * The countdown is deliberately driven by a real coupon expiry rather than by
 * the clock. It used to tick to midnight every night and reset, which is
 * invented urgency: the bar always claimed the offer was about to end, and the
 * advertised coupon had no expiry at all. Now the server only reports a deadline
 * when a coupon named in the notice genuinely expires, so the timer is absent
 * unless there is something real to count to.
 */
function Countdown({ endsAt }: { endsAt: string }) {
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    const target = new Date(endsAt).getTime();
    if (!Number.isFinite(target)) return;

    const tick = () => setRemaining(Math.max(0, target - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  if (remaining === null || remaining <= 0) return null;

  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);

  // Days matter for a multi-day offer; showing "50H" instead of "2D" reads wrong.
  const days = Math.floor(hours / 24);
  const label =
    days > 0
      ? `${days}D ${pad(hours % 24)}H:${pad(minutes)}M`
      : `${pad(hours)}H:${pad(minutes)}M:${pad(seconds)}S`;

  return (
    <span className="tabular-nums tracking-[0.14em]" suppressHydrationWarning>
      {label}
    </span>
  );
}

interface Props {
  /** The built-in message, rendered into the static HTML as a fallback. */
  fallback: string;
}

/**
 * The announcement bar, following WooCommerce's store notice.
 *
 * The static build writes `fallback` into the HTML, so the bar is present and
 * readable before any JavaScript runs and still works with it switched off. This
 * island then asks WordPress for the current notice and swaps the text in, which
 * is what makes the message editable in wp-admin without a rebuild.
 *
 * Three behaviours worth knowing:
 *
 *  - If WordPress is unreachable, the fallback stays. A store notice is not worth
 *    a blank bar or an error message at the top of every page.
 *  - If WooCommerce's notice is switched off, the whole bar is hidden, including
 *    its background. The wrapper lives here rather than in the Astro file for
 *    exactly that reason: hiding only the text would leave an empty dark strip.
 *  - The text is rendered as a text node, never as HTML, because it is author
 *    content that arrives over the network.
 */
export function AnnouncementBar({ fallback }: Props) {
  const [text, setText] = useState(fallback);
  const [hidden, setHidden] = useState(false);
  const [endsAt, setEndsAt] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void fetchStoreNotice().then((notice) => {
      if (cancelled || notice === null) return;

      if (!notice.enabled) {
        setHidden(true);
        return;
      }

      setText(notice.text);
      setEndsAt(notice.endsAt);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  if (hidden) return null;

  return (
    <div className="bg-ink text-paper">
      <div className="shell flex min-h-10 items-center justify-center gap-2 py-2 text-center">
        <p
          className="text-[10.5px] font-medium tracking-[0.06em] text-paper/85 sm:text-[11.5px]"
          data-testid="announcement-text"
        >
          {text}
        </p>
        {endsAt && (
          <>
            <span className="hidden h-3 w-px bg-paper/25 sm:block" aria-hidden="true" />
            <span className="hidden text-[11px] font-semibold text-paper sm:block">
              <Countdown endsAt={endsAt} />
            </span>
          </>
        )}
      </div>
    </div>
  );
}
