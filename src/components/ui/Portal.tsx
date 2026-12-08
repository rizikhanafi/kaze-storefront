import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  children: React.ReactNode;
}

/**
 * Renders overlays into document.body.
 *
 * Needed because the sticky header uses backdrop-filter, which creates a
 * containing block for position: fixed descendants. Without a portal the
 * cart drawer and mobile menu would be clipped to the header box.
 */
export function Portal({ children }: Props) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHost(document.body);
  }, []);

  if (!host) return null;
  return createPortal(children, host);
}
