"use client";

import { useRef, useState, type RefObject } from "react";

const KEY = "opentide-explorer:pane";
/** A list keeps to its names while something is read; a drawing needs the larger half. */
const DEFAULTS = { page: 58, drawing: 40 };
type Beside = keyof typeof DEFAULTS;
const MIN = 30;
const MAX = 75;
const STEP = 3;

function clamp(share: number): number {
  return Math.min(MAX, Math.max(MIN, Math.round(share * 10) / 10));
}

const keyOf = (beside: Beside) =>
  beside === "page" ? KEY : `${KEY}.${beside}`;

/** Storage can be refused (a private window, a sandboxed frame): the default stands then. */
function readShare(beside: Beside): number {
  try {
    const share = Number(localStorage.getItem(keyOf(beside)));
    return share ? clamp(share) : DEFAULTS[beside];
  } catch {
    return DEFAULTS[beside];
  }
}

function writeShare(beside: Beside, share: number): void {
  try {
    localStorage.setItem(keyOf(beside), String(share));
  } catch {
    // Kept for this window only.
  }
}

export interface PaneShare {
  /** In percent of the window. */
  share: number;
  /** Null for what it was before anyone moved it. */
  setShare: (share: number | null) => void;
}

/** The pane's share of the window, kept from one visit to the next. */
export function usePaneShare(beside: Beside): PaneShare {
  const [shares, setShares] = useState(() => ({
    page: readShare("page"),
    drawing: readShare("drawing"),
  }));
  return {
    share: shares[beside],
    setShare(next) {
      const kept = clamp(next ?? DEFAULTS[beside]);
      setShares({ ...shares, [beside]: kept });
      writeShare(beside, kept);
    },
  };
}

/**
 * The line between the view and the pane. Dragging writes the width straight to the window's
 * element, so neither side renders again until it is let go.
 */
export function Splitter({
  share,
  onShare,
  frame,
}: {
  share: number;
  onShare: PaneShare["setShare"];
  /** The element the two sides are in. */
  frame: RefObject<HTMLElement | null>;
}) {
  const dragged = useRef<number | null>(null);
  const end = () => {
    const to = dragged.current;
    dragged.current = null;
    frame.current?.removeAttribute("data-resizing");
    if (to !== null) onShare(to);
  };
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the details"
      aria-controls="pane"
      aria-valuenow={Math.round(share)}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      // A separator that takes the keyboard is a widget (WAI-ARIA's window splitter).
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = share;
        frame.current?.setAttribute("data-resizing", "");
      }}
      onPointerMove={(event) => {
        const box = frame.current?.getBoundingClientRect();
        if (dragged.current === null || !box) return;
        dragged.current = clamp(
          ((box.right - event.clientX) / box.width) * 100,
        );
        frame.current?.style.setProperty("--pane", `${dragged.current}%`);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onShare(null)}
      onKeyDown={(event) => {
        const to = {
          ArrowLeft: share + STEP,
          ArrowRight: share - STEP,
          Home: MAX,
          End: MIN,
        }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        onShare(to);
      }}
    />
  );
}
