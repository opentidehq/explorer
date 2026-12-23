"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** What a card belongs to, in viewport coordinates. */
export interface Anchor {
  left: number;
  top: number;
  bottom: number;
}

export function anchorOf(element: Element): Anchor {
  // A name that wraps has a box per line: the card belongs to the first.
  const rect = element.getClientRects()[0] ?? element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, bottom: rect.bottom };
}

const MARGIN = 8;
const GAP = 4;

/** A small card at its anchor: below it, or above where the window ends. */
export function FloatingCard({
  id,
  anchor,
  onPointerEnter,
  onPointerLeave,
  children,
}: {
  id?: string;
  anchor: Anchor;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    const position = () => {
      const { width, height } = card.getBoundingClientRect();
      const left = Math.max(
        MARGIN,
        Math.min(anchor.left, window.innerWidth - width - MARGIN),
      );
      const below = anchor.bottom + GAP;
      const above = anchor.top - height - GAP;
      const fits = below + height <= window.innerHeight - MARGIN;
      setPlace({ left, top: fits || above < MARGIN ? below : above });
    };
    position();
    // Its Markdown can arrive after it, and change its height.
    if (typeof ResizeObserver === "undefined") return;
    const resized = new ResizeObserver(position);
    resized.observe(card);
    return () => resized.disconnect();
  }, [anchor]);

  return createPortal(
    // The card stays open while the pointer is on it, so its links can be followed.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className="hov"
      data-floating-card=""
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
      style={{
        left: place?.left ?? anchor.left,
        top: place?.top ?? anchor.bottom,
        visibility: place ? "visible" : "hidden",
      }}
    >
      {children}
    </div>,
    // Beside the pane, whose own box would hold it in: part of the details to a screen reader.
    document.querySelector(".details") ?? document.body,
  );
}
