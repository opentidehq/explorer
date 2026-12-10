"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Markdown } from "@/components/ui/markdown";
import {
  SEVERITY_LABEL,
  severityOf,
  type Diagnostic,
  type Position,
} from "@/lib/lsp/protocol";

export interface HoverState {
  /** The panel position the card describes. */
  position: Position;
  markdown: string | null;
  findings: Diagnostic[];
  /** The token's box, in viewport coordinates: the card opens below it, or above near the bottom. */
  anchor: { left: number; top: number; bottom: number };
}

/** What the language server knows about a token, and the findings on it. */
export function HoverCard({
  id,
  state,
  onPointerEnter,
  onPointerLeave,
}: {
  id?: string;
  state: HoverState;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    const { width, height } = card.getBoundingClientRect();
    const margin = 8;
    const left = Math.max(
      margin,
      Math.min(state.anchor.left, window.innerWidth - width - margin),
    );
    const below = state.anchor.top + 4;
    const top =
      below + height > window.innerHeight - margin &&
      state.anchor.bottom - height - 4 > margin
        ? state.anchor.bottom - height - 4
        : below;
    setPlace({ left, top });
  }, [state]);

  return createPortal(
    // The card stays open while the pointer is on it, so its links can be followed.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={ref}
      id={id}
      role="tooltip"
      data-lsp-card=""
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
      className="tide-scroll fixed z-50 max-h-[22rem] w-[min(28rem,calc(100vw-1rem))] overflow-y-auto rounded-xl border border-line bg-panel p-3 text-[12.5px] text-ink shadow-lg"
      style={{
        left: place?.left ?? state.anchor.left,
        top: place?.top ?? state.anchor.top,
        visibility: place ? "visible" : "hidden",
      }}
    >
      {state.findings.length ? (
        <ul className="mb-2 space-y-1.5 last:mb-0">
          {state.findings.map((finding, i) => {
            const label = SEVERITY_LABEL[severityOf(finding)];
            return (
              <li key={i} className="flex gap-2">
                <span className={`lsp-badge lsp-badge-${label}`}>{label}</span>
                <span className="min-w-0">
                  {finding.message}
                  {finding.code !== undefined ? (
                    <span className="ml-1.5 font-mono text-[10.5px] text-subtle">
                      {String(finding.code)}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {state.markdown ? (
        <Markdown className="lsp-hover text-[12.5px]">
          {state.markdown}
        </Markdown>
      ) : null}
    </div>,
    document.body,
  );
}
