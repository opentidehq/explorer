"use client";

import { useRef, useState, type RefObject } from "react";

const KEY = "opentide-explorer:pane";
const DEFAULT = 58;
const MIN = 30;
const MAX = 75;
const STEP = 3;

function clamp(share: number): number {
  return Math.min(MAX, Math.max(MIN, Math.round(share * 10) / 10));
}

/** Storage can be refused (a private window, a sandboxed frame): the default stands then. */
function readShare(): number {
  try {
    const share = Number(localStorage.getItem(KEY));
    return share ? clamp(share) : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function writeShare(share: number): void {
  try {
    localStorage.setItem(KEY, String(share));
  } catch {
    // Kept for this window only.
  }
}

/** The pane's share of the window, in percent, kept from one visit to the next. */
export function usePaneShare(): [number, (share: number) => void] {
  const [share, setShare] = useState(readShare);
  return [
    share,
    (next) => {
      const kept = clamp(next);
      setShare(kept);
      writeShare(kept);
    },
  ];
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
  onShare: (share: number) => void;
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
      onDoubleClick={() => onShare(DEFAULT)}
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
