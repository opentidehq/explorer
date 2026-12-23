"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { CodeLines, type Stop } from "@/components/code/code-lines";
import { anchorOf } from "@/components/code/floating-card";
import { HoverCard, type HoverState } from "@/components/code/hover-card";
import { HOVER_DELAY, useCard } from "@/components/code/use-card";
import type { HighlightLanguage } from "@/lib/code/highlight";
import type { PanelAnalysis } from "@/lib/lsp/object-document";
import type { Position } from "@/lib/lsp/protocol";
import { diagnosticsAt } from "@/lib/lsp/segments";

/** Where a painted token is in the panel's text. */
function positionOf(token: HTMLElement): Position {
  return {
    line: Number(token.closest<HTMLElement>("[data-line]")?.dataset["line"]),
    character: Number(token.dataset["char"]),
  };
}
const stopAt = ({ line, character }: Position): Stop => `${line}:${character}`;

/** Whether long lines wrap: a reader's choice, kept for the next box. */
let wrapping = false;

function CopyButton({ text }: { text: string }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const done = setTimeout(() => setSaid(null), 1600);
    return () => clearTimeout(done);
  }, [said]);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          // A page that is not served over HTTPS has no clipboard at all.
          await navigator.clipboard.writeText(text);
          setSaid("Copied");
        } catch {
          setSaid("Not allowed");
        }
      }}
    >
      <span aria-live="polite">{said ?? "Copy"}</span>
    </button>
  );
}

/** The next stop for a key, or undefined when the key moves nothing. */
function stopAfter(
  key: string,
  current: HTMLElement,
  all: HTMLElement[],
): HTMLElement | undefined {
  const index = all.indexOf(current);
  switch (key) {
    case "ArrowRight":
      return all[index + 1];
    case "ArrowLeft":
      return all[index - 1];
    case "Home":
      return all[0];
    case "End":
      return all.at(-1);
    case "ArrowDown":
    case "ArrowUp": {
      const { line, character } = positionOf(current);
      const beyond =
        key === "ArrowDown"
          ? all.slice(index + 1).filter((el) => positionOf(el).line > line)
          : all.slice(0, index).filter((el) => positionOf(el).line < line);
      const target = key === "ArrowDown" ? beyond[0] : beyond.at(-1);
      if (!target) return undefined;
      // On the nearest line with a stop, the one closest to this column.
      const row = positionOf(target).line;
      const distance = (el: HTMLElement) =>
        Math.abs(positionOf(el).character - character);
      return beyond
        .filter((el) => positionOf(el).line === row)
        .reduce((best, el) => (distance(el) < distance(best) ? el : best));
    }
    default:
      return undefined;
  }
}

const MOVES = new Set([
  "ArrowRight",
  "ArrowLeft",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
]);

/**
 * A black box of code: an object's YAML, a rule's query. With an `analysis` from the
 * language server it has the server's colours, its findings underlined and a card for any
 * token the server knows (`hover`). Until then, and in a build without the server, the
 * explorer's own highlighter colours it, so there is never a wait to read.
 */
export function CodePanel({
  code,
  language,
  label,
  title,
  note,
  analysis = null,
  hover = null,
  collapseAfter,
  markedLine = null,
  reveal = 0,
  children,
}: {
  code: string;
  language: HighlightLanguage;
  /** What the box holds, to a screen reader. */
  label: string;
  title: ReactNode;
  /** Beside the buttons: the query's language, a link. */
  note?: ReactNode;
  analysis?: PanelAnalysis | null;
  /** Hover markdown at a document position (the server's `textDocument/hover`). */
  hover?: ((position: Position) => Promise<string | null>) | null;
  /** Longer than this many lines, the box opens at that height with a button for the rest. */
  collapseAfter?: number;
  /** A zero-based line to mark and to bring into view. */
  markedLine?: number | null;
  /** A new number brings the marked line into view again. */
  reveal?: number;
  /** Under the code: its findings. */
  children?: ReactNode;
}) {
  const lines = useMemo(() => code.replace(/\r\n?/g, "\n").split("\n"), [code]);
  const codeRef = useRef<HTMLElement>(null);
  const [activeStop, setActiveStop] = useState<Stop | null>(null);
  const [wrap, setWrap] = useState(() => wrapping);
  const [opened, setOpened] = useState(false);
  const collapsed =
    !opened && collapseAfter !== undefined && lines.length > collapseAfter;
  const { card, open, keep, close, closeSoon } = useCard<HoverState>();
  const cardId = useId();

  useEffect(() => {
    if (markedLine === null) return;
    codeRef.current
      ?.querySelector(`[data-line="${markedLine}"]`)
      ?.scrollIntoView?.({ block: "center" });
  }, [markedLine, reveal, lines]);

  const isOpenAt = (position: Position) =>
    card !== null && stopAt(card.position) === stopAt(position);

  /** Ask for the card of a token, after `delay`. */
  const requestCard = (token: HTMLElement, delay: number) => {
    if (!analysis) return;
    const position = positionOf(token);
    if (isOpenAt(position)) {
      keep();
      return;
    }
    // From the keyboard the card follows the focus at once: another token's card would be
    // read as this one's while its own loads.
    if (delay === 0) close();
    open(async () => {
      const findings = diagnosticsAt(analysis.diagnostics, position);
      const markdown = await Promise.resolve(
        hover?.(analysis.toDocument(position)),
      ).catch(() => null);
      if (!markdown && !findings.length) return null;
      return {
        position,
        markdown: markdown ?? null,
        findings,
        anchor: anchorOf(token),
      };
    }, delay);
  };

  // A finger does not hover: its tap focuses the token, and the focus opens the card.
  const onPointerOver = ({ target, pointerType }: PointerEvent) => {
    if (pointerType === "touch") return;
    const token = (target as Element).closest<HTMLElement>("[data-char]");
    if (token) requestCard(token, HOVER_DELAY);
    // The numbers, the padding, past the end of a line: no token, so no card.
    else closeSoon();
  };

  const onPointerLeave = ({ pointerType }: PointerEvent) => {
    if (pointerType !== "touch") closeSoon();
  };

  /**
   * The tokens the server coloured or found something on are stops of one roving tab stop.
   * Focus shows a stop's card; the arrows, Home and End move between stops.
   */
  const onKeyDown = (event: KeyboardEvent) => {
    const current = (event.target as Element).closest<HTMLElement>(
      "[data-stop]",
    );
    if (!current) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (isOpenAt(positionOf(current))) close();
      else requestCard(current, 0);
    } else if (event.key === "Escape") {
      // With a card open, Escape closes the card and not the pane.
      if (!card) return;
      event.preventDefault();
      close();
    } else if (MOVES.has(event.key)) {
      event.preventDefault();
      const all = [
        ...codeRef.current!.querySelectorAll<HTMLElement>("[data-stop]"),
      ];
      stopAfter(event.key, current, all)?.focus();
    }
  };
  const onFocus = ({ target }: FocusEvent) => {
    const stop = (target as Element).closest<HTMLElement>("[data-stop]");
    if (!stop) return;
    setActiveStop(stopAt(positionOf(stop)));
    requestCard(stop, 0);
  };
  const onBlur = ({ relatedTarget }: FocusEvent) => {
    if (!codeRef.current?.contains(relatedTarget as Node | null)) closeSoon();
  };

  return (
    <figure
      className="code"
      data-lsp={analysis ? "ready" : undefined}
      data-wrap={wrap ? "" : undefined}
      data-collapsed={collapsed ? "" : undefined}
    >
      <figcaption>
        {title}
        <span className="code-tools">
          {note}
          <button
            type="button"
            aria-pressed={wrap}
            onClick={() => {
              wrapping = !wrap;
              setWrap(!wrap);
            }}
          >
            Wrap
          </button>
          <CopyButton text={code} />
        </span>
      </figcaption>
      {/* Without stops inside, the box itself takes the focus, so the arrows can scroll it. */}
      <pre
        role="group"
        aria-label={label}
        tabIndex={analysis ? undefined : 0}
        style={
          {
            "--digits": `${String(lines.length).length}ch`,
            maxHeight: collapsed ? `${collapseAfter * 1.6}em` : undefined,
          } as CSSProperties
        }
      >
        {/* Pointer and keyboard both reach the cards: the tokens are focusable stops. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <code
          ref={codeRef}
          onPointerOver={analysis ? onPointerOver : undefined}
          onPointerLeave={analysis ? onPointerLeave : undefined}
          onFocus={analysis ? onFocus : undefined}
          onBlur={analysis ? onBlur : undefined}
          onKeyDown={analysis ? onKeyDown : undefined}
        >
          <CodeLines
            lines={lines}
            language={language}
            analysis={analysis}
            marked={markedLine}
            activeStop={activeStop}
            described={
              card ? { stop: stopAt(card.position), by: cardId } : null
            }
          />
        </code>
      </pre>
      {collapsed ? (
        <button
          type="button"
          className="code-more"
          onClick={() => setOpened(true)}
        >
          Show all {lines.length} lines
        </button>
      ) : null}
      {children}
      {card ? (
        <HoverCard
          id={cardId}
          state={card}
          onPointerEnter={keep}
          onPointerLeave={closeSoon}
        />
      ) : null}
    </figure>
  );
}
