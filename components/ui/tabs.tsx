"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The lists or parts of a view: links or buttons, `aria-current` on the one that shows. Where
 * they do not all fit, the row is swept sideways and the current one is always in sight.
 */
export function Tabs({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = row.current;
    const current = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !current || el.scrollWidth <= el.clientWidth) return;
    const { offsetLeft: left, offsetWidth: width } = current;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (left + width > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = left + width - el.clientWidth;
    }
  });
  return (
    <nav className="tabs" aria-label={label} ref={row}>
      {children}
    </nav>
  );
}
