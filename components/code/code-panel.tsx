"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Copy } from "lucide-react";
import { highlight, type HighlightLanguage } from "@/lib/code/highlight";
import type { PanelAnalysis } from "@/lib/lsp/object-document";
import type { Diagnostic, Position } from "@/lib/lsp/protocol";
import { cn } from "@/lib/utils";
import { HoverCard, type HoverState } from "./hover-card";
import { diagnosticsAt, lineSegments, lineSeverity } from "@/lib/lsp/segments";

/** The panel line a segment sits on, and its column. */
function lineOf(el: HTMLElement): number {
  return Number(el.closest<HTMLElement>("[data-line]")?.dataset["line"]);
}
function charOf(el: HTMLElement): number {
  return Number(el.dataset["char"]);
}

/** How long the pointer rests on a token before its hover card is asked for. */
const HOVER_DELAY_MS = 250;

/**
 * A deep-tide code panel for real artefacts — an object's YAML, a rule's query. Navy in both
 * themes, as on opentide.org.
 *
 * With an `analysis` from the language server it paints the server's semantic tokens,
 * underlines its findings and marks their lines, and shows a hover card for any token the
 * server knows (`hover`). Until then, and in a build without the server, its own small
 * highlighter paints the code.
 */
export function CodePanel({
  code,
  language,
  caption,
  aside,
  className,
  maxHeight = "28rem",
  lineNumbers = false,
  analysis,
  hover,
  revealLine,
}: {
  code: string;
  language: HighlightLanguage;
  caption: ReactNode;
  aside?: ReactNode;
  className?: string;
  maxHeight?: string;
  lineNumbers?: boolean;
  analysis?: PanelAnalysis | null;
  /** Hover markdown at a document position (the server's `textDocument/hover`). */
  hover?: ((position: Position) => Promise<string | null>) | null;
  /** A zero-based line to scroll to and flash. */
  revealLine?: number | null;
}) {
  const fallback = useMemo(() => highlight(code, language), [code, language]);
  const sourceLines = useMemo(
    () => code.replace(/\r\n?/g, "\n").split("\n"),
    [code],
  );
  const [copied, setCopied] = useState(false);
  const [card, setCard] = useState<HoverState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef(0);
  const codeRef = useRef<HTMLElement | null>(null);
  /** The stop (`line:char`) that holds the panel's tab stop; the first one by default. */
  const [activeStop, setActiveStop] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard denied: the code stays selectable.
    }
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (revealLine == null) return;
    const line = codeRef.current?.querySelector<HTMLElement>(
      `[data-line="${revealLine}"]`,
    );
    if (!line) return;
    line.scrollIntoView?.({ block: "center" });
    line.classList.add("lsp-reveal");
    const done = window.setTimeout(
      () => line.classList.remove("lsp-reveal"),
      1800,
    );
    return () => window.clearTimeout(done);
  }, [revealLine, analysis]);

  // The card sits where the token was: any scroll closes it.
  useEffect(() => {
    if (!card) return;
    const close = (event: Event) => {
      // Scrolling the card itself, to read the rest of it, keeps it open.
      if (
        event.target instanceof Element &&
        event.target.closest("[data-lsp-card]")
      )
        return;
      request.current++;
      setCard(null);
    };
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [card]);

  const cancelHide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
  };
  const hideSoon = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    cancelHide();
    hideTimer.current = setTimeout(() => {
      request.current++;
      setCard(null);
    }, 150);
  };

  /** Ask for the card of the token at `target` (a segment), after `delay`. */
  const requestCard = (target: HTMLElement, delay: number) => {
    if (!analysis) return;
    const lineEl = target.closest<HTMLElement>("[data-line]");
    if (!lineEl) return;
    const position: Position = {
      line: Number(lineEl.dataset["line"]),
      character: Number(target.dataset["char"]),
    };
    cancelHide();
    if (timer.current) clearTimeout(timer.current);
    if (
      card &&
      card.position.line === position.line &&
      card.position.character === position.character
    ) {
      return;
    }
    // From the keyboard the card follows focus at once: another token's card would be read
    // as this one's while its own loads.
    if (delay === 0 && card) setCard(null);
    timer.current = setTimeout(async () => {
      const id = ++request.current;
      const findings = diagnosticsAt(analysis.diagnostics, position);
      let markdown: string | null = null;
      if (hover) {
        try {
          markdown = await hover(analysis.toDocument(position));
        } catch {
          markdown = null;
        }
      }
      if (id !== request.current) return;
      if (!markdown && !findings.length) {
        setCard(null);
        return;
      }
      const rect = target.getBoundingClientRect();
      setCard({
        position,
        markdown,
        findings,
        anchor: { left: rect.left, top: rect.bottom, bottom: rect.top },
      });
    }, delay);
  };

  /** The card of the token under the pointer. */
  const onPointerOver = (event: React.MouseEvent<HTMLElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-char]",
    );
    if (target) requestCard(target, HOVER_DELAY_MS);
    // The gutter, the padding, past the end of a line: no token, so no card.
    else hideSoon();
  };

  /**
   * Keyboard access: the tokens the server coloured or found something on are stops of one
   * roving tab stop. Focus shows a stop's card; the arrows, Home and End move between
   * stops; Escape closes the card.
   */
  const stops = () => [
    ...(codeRef.current?.querySelectorAll<HTMLElement>("[data-stop]") ?? []),
  ];
  const moveFocus = (to: HTMLElement | undefined) => {
    if (!to) return;
    setActiveStop(
      `${to.closest<HTMLElement>("[data-line]")?.dataset["line"]}:${to.dataset["char"]}`,
    );
    to.focus();
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const current = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-stop]",
    );
    if (!current) return;
    if (event.key === "Enter" || event.key === " ") {
      // A stop is a button: it shows its card, or closes the one it has open.
      event.preventDefault();
      if (
        card &&
        card.position.line === lineOf(current) &&
        card.position.character === charOf(current)
      ) {
        request.current++;
        setCard(null);
      } else {
        requestCard(current, 0);
      }
      return;
    }
    if (event.key === "Escape") {
      if (card) {
        event.preventDefault();
        request.current++;
        setCard(null);
      }
      return;
    }
    const all = stops();
    const index = all.indexOf(current);
    let next: HTMLElement | undefined;
    if (event.key === "ArrowRight") next = all[index + 1];
    else if (event.key === "ArrowLeft") next = all[index - 1];
    else if (event.key === "Home") next = all[0];
    else if (event.key === "End") next = all.at(-1);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const line = lineOf(current);
      const forward = event.key === "ArrowDown";
      const candidates = forward
        ? all.slice(index + 1).filter((el) => lineOf(el) > line)
        : all.slice(0, index).filter((el) => lineOf(el) < line);
      const target = forward ? candidates[0] : candidates.at(-1);
      if (target) {
        const onLine = candidates.filter((el) => lineOf(el) === lineOf(target));
        const column = charOf(current);
        next = onLine.reduce((best, el) =>
          Math.abs(charOf(el) - column) < Math.abs(charOf(best) - column)
            ? el
            : best,
        );
      }
    } else return;
    event.preventDefault();
    moveFocus(next);
  };
  const onFocus = (event: React.FocusEvent<HTMLElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-stop]",
    );
    if (!target) return;
    setActiveStop(
      `${target.closest<HTMLElement>("[data-line]")?.dataset["line"]}:${target.dataset["char"]}`,
    );
    requestCard(target, 0);
  };
  const onBlur = (event: React.FocusEvent<HTMLElement>) => {
    if (codeRef.current?.contains(event.relatedTarget as Node | null)) return;
    hideSoon();
  };

  const gutter = String(sourceLines.length).length;
  const cardId = useId();
  const segments = useMemo(() => {
    if (!analysis) return null;
    return sourceLines.map((text, i) =>
      lineSegments(
        text,
        i,
        analysis.tokens,
        analysis.diagnostics.filter(
          (d) => d.range.start.line <= i && d.range.end.line >= i,
        ),
      ),
    );
  }, [analysis, sourceLines]);
  /** The first stop, which holds the tab stop until another is focused. */
  const firstStop = useMemo(() => {
    for (const [i, line] of (segments ?? []).entries()) {
      const found = line.find((s) => s.kind !== "plain" || s.severity !== null);
      if (found) return `${i}:${found.start}`;
    }
    return null;
  }, [segments]);
  const byLine = useMemo(() => {
    if (!analysis) return null;
    const diagnostics: Diagnostic[][] = sourceLines.map(() => []);
    for (const diagnostic of analysis.diagnostics) {
      const { start, end } = diagnostic.range;
      for (
        let line = start.line;
        line <= Math.min(end.line, sourceLines.length - 1);
        line++
      ) {
        diagnostics[line]?.push(diagnostic);
      }
    }
    return diagnostics;
  }, [analysis, sourceLines]);

  return (
    <figure
      className={cn(
        "tide-code m-0 flex min-w-0 flex-col overflow-hidden",
        className,
      )}
      data-lsp={analysis ? "ready" : undefined}
    >
      <figcaption className="flex items-center justify-between gap-3 border-b border-white/10 py-1.5 pl-4 pr-1.5 font-mono text-[11px] text-code-dim">
        <span className="min-w-0 truncate">{caption}</span>
        <span className="flex shrink-0 items-center gap-1">
          {aside}
          <button
            type="button"
            onClick={copy}
            aria-label={copied ? "Copied" : "Copy to clipboard"}
            className="inline-flex size-7 items-center justify-center rounded-md text-code-dim transition-colors hover:bg-white/10 hover:text-code-ink"
          >
            {copied ? (
              <Check className="size-3.5" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </button>
        </span>
      </figcaption>
      <pre
        className="tide-scroll m-0 overflow-auto py-3 font-mono text-[12px] leading-[1.65]"
        style={{ maxHeight }}
      >
        {/* Pointer and keyboard both reach the cards: the tokens are focusable stops. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <code
          ref={codeRef}
          className="block min-w-max"
          onMouseOver={analysis ? onPointerOver : undefined}
          onMouseLeave={analysis ? hideSoon : undefined}
          onFocus={analysis ? onFocus : undefined}
          onBlur={analysis ? onBlur : undefined}
          onKeyDown={analysis ? onKeyDown : undefined}
        >
          {sourceLines.map((text, i) => {
            const findings = byLine?.[i] ?? [];
            const severity = findings.length ? lineSeverity(findings) : null;
            return (
              <span
                key={i}
                data-line={i}
                className={cn(
                  "flex px-4",
                  severity ? `lsp-line lsp-line-${severity}` : null,
                )}
              >
                {lineNumbers ? (
                  <span
                    aria-hidden
                    className={cn(
                      "mr-4 shrink-0 select-none text-right text-code-dim/50",
                      severity ? `lsp-gutter-${severity}` : null,
                    )}
                    style={{ width: `${gutter}ch` }}
                  >
                    {i + 1}
                  </span>
                ) : null}
                <span className="whitespace-pre">
                  {analysis
                    ? text.length === 0
                      ? " "
                      : (segments?.[i] ?? []).map((segment) => {
                          const stop =
                            segment.kind !== "plain" ||
                            segment.severity !== null;
                          const id = `${i}:${segment.start}`;
                          return (
                            <span
                              key={segment.start}
                              data-char={segment.start}
                              data-stop={stop ? "" : undefined}
                              role={stop ? "button" : undefined}
                              tabIndex={
                                stop
                                  ? id === (activeStop ?? firstStop)
                                    ? 0
                                    : -1
                                  : undefined
                              }
                              aria-describedby={
                                card &&
                                card.position.line === i &&
                                card.position.character === segment.start
                                  ? cardId
                                  : undefined
                              }
                              className={cn(
                                segment.kind !== "plain"
                                  ? `tok-${segment.kind}`
                                  : null,
                                segment.severity
                                  ? `lsp-diag lsp-diag-${segment.severity}`
                                  : null,
                              )}
                            >
                              {segment.text}
                            </span>
                          );
                        })
                    : (fallback[i] ?? []).length === 0
                      ? " "
                      : (fallback[i] ?? []).map((token, k) =>
                          token.kind === "plain" ? (
                            token.text
                          ) : (
                            <span key={k} className={`tok-${token.kind}`}>
                              {token.text}
                            </span>
                          ),
                        )}
                </span>
              </span>
            );
          })}
        </code>
      </pre>
      {card ? (
        <HoverCard
          id={cardId}
          state={card}
          onPointerEnter={cancelHide}
          onPointerLeave={hideSoon}
        />
      ) : null}
    </figure>
  );
}
