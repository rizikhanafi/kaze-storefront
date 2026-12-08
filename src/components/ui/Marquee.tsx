import { cn } from '../../lib/utils';

interface MarqueeProps {
  children: React.ReactNode;
  className?: string;
  /** Seconds for one full loop. */
  duration?: number;
  reverse?: boolean;
  pauseOnHover?: boolean;
}

/**
 * Marquee (magicui.design pattern, CSS only).
 * Duplicates the slot once and translates by 50% for a seamless loop.
 */
export function Marquee({ children, className, duration = 38, reverse = false, pauseOnHover = true }: MarqueeProps) {
  return (
    <div
      className={cn('marquee group flex w-full overflow-hidden', className)}
      data-pause={pauseOnHover ? 'true' : 'false'}
    >
      <div
        className={cn('marquee-track items-center', pauseOnHover && 'group-hover:[animation-play-state:paused]')}
        style={{
          animationDuration: `${duration}s`,
          animationDirection: reverse ? 'reverse' : 'normal',
        }}
      >
        <div className="flex shrink-0 items-center">{children}</div>
        <div className="flex shrink-0 items-center" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}
