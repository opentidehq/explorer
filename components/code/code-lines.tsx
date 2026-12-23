"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  highlight,
  tokenClass,
  type HighlightLanguage,
  type Token,
} from "@/lib/code/highlight";
import {
  indexLines,
  lineSegments,
  lineSeverity,
  type LineIndex,
} from "@/lib/lsp/segments";
import type { PanelAnalysis } from "@/lib/lsp/object-document";

/** A long file is painted this many lines at a time, as they come near the window. */
const CHUNK = 100;
/** Up to here the whole text is painted at once. */
const PAINT_ALL = 400;

/** A token that answers the keyboard and the pointer, as `line:column`. */
export type Stop = string;

interface ChunkProps {
  /** The first line, zero-based. */
  from: number;
  lines: readonly string[];
  /** Whether to colour it. Without, its lines are there as plain text, to find and select. */
  painted: boolean;
  index: LineIndex | null;
  fallback: readonly Token[][] | null;
  marked: number | null;
  tabStop: Stop | null;
  described: { stop: Stop; by: string } | null;
}

const CodeChunk = memo(function CodeChunk({
  from,
  lines,
  painted,
  index,
  fallback,
  marked,
  tabStop,
  described,
}: ChunkProps) {
  const line = (text: string, i: number) => {
    // An empty line keeps its height, and its line break when it is copied.
    if (!text) return "\n";
    if (!painted) return text;
    if (!index) {
      return (fallback?.[i] ?? []).map((token, k) => (
        <span key={k} className={tokenClass(token.kind, token.text)}>
          {token.text}
        </span>
      ));
    }
    const segments = lineSegments(
      text,
      i,
      index.tokens.get(i) ?? [],
      index.findings.get(i) ?? [],
    );
    return segments.map(({ start, text: part, kind, severity }) => {
      const stop = `${i}:${start}`;
      const reachable = kind !== "plain" || severity !== null;
      const color = tokenClass(kind, part);
      return (
        <span
          key={start}
          data-char={start}
          data-stop={reachable ? "" : undefined}
          role={reachable ? "button" : undefined}
          tabIndex={reachable ? (stop === tabStop ? 0 : -1) : undefined}
          aria-describedby={described?.stop === stop ? described.by : undefined}
          data-s={severity ?? undefined}
          className={severity ? `${color ?? ""} fnd`.trim() : color}
        >
          {part}
        </span>
      );
    });
  };

  return lines.map((text, k) => {
    const i = from + k;
    const findings = index?.findings.get(i);
    return (
      <span
        key={i}
        className="ln"
        data-line={i}
        data-n={i + 1}
        data-f={findings ? lineSeverity(findings) : undefined}
        data-marked={marked === i ? "" : undefined}
      >
        {line(text, i)}
      </span>
    );
  });
});

/** Chunks near the window, once and for all: scrolling back does not paint again. */
function usePainted(count: number, all: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  const [painted, setPainted] = useState<ReadonlySet<number>>(new Set([0]));
  useEffect(() => {
    const root = ref.current;
    if (all || !root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const seen = entries.flatMap(({ isIntersecting, target }) =>
          isIntersecting
            ? [Number((target as HTMLElement).dataset["chunk"])]
            : [],
        );
        for (const entry of entries) {
          if (entry.isIntersecting) observer.unobserve(entry.target);
        }
        if (seen.length) setPainted((before) => new Set([...before, ...seen]));
      },
      { root: root.closest(".pane"), rootMargin: "900px 0px" },
    );
    for (const chunk of root.children) observer.observe(chunk);
    return () => observer.disconnect();
  }, [count, all]);
  return { ref, painted };
}

/**
 * The lines of a code box, each a `[data-line]`. With an `analysis` they have the language
 * server's colours and findings; without, the colours of the explorer's own highlighter.
 */
export function CodeLines({
  lines,
  language,
  analysis,
  marked,
  activeStop,
  described,
}: {
  lines: readonly string[];
  language: HighlightLanguage;
  analysis: PanelAnalysis | null;
  marked: number | null;
  /** The stop that holds the tab stop; the first one when none was focused yet. */
  activeStop: Stop | null;
  described: { stop: Stop; by: string } | null;
}) {
  const index = useMemo(
    () =>
      analysis &&
      indexLines(analysis.tokens, analysis.diagnostics, lines.length),
    [analysis, lines],
  );
  const fallback = useMemo(
    () => (analysis ? null : highlight(lines.join("\n"), language)),
    [analysis, lines, language],
  );
  const tabStop = useMemo(() => {
    if (activeStop || !index) return activeStop;
    for (let i = 0; i < lines.length; i++) {
      if (!index.tokens.has(i) && !index.findings.has(i)) continue;
      const segment = lineSegments(
        lines[i]!,
        i,
        index.tokens.get(i) ?? [],
        index.findings.get(i) ?? [],
      ).find(({ kind, severity }) => kind !== "plain" || severity !== null);
      if (segment) return `${i}:${segment.start}`;
    }
    return null;
  }, [activeStop, index, lines]);

  const chunks = useMemo(() => {
    const size = lines.length > PAINT_ALL ? CHUNK : lines.length;
    return Array.from({ length: Math.ceil(lines.length / size) }, (_, k) =>
      lines.slice(k * size, (k + 1) * size),
    );
  }, [lines]);
  const all = chunks.length === 1;
  const { ref, painted } = usePainted(chunks.length, all);
  const inChunk = (line: number, from: number, size: number) =>
    line >= from && line < from + size;

  return (
    <span className="code-lines" ref={ref} data-long={all ? undefined : ""}>
      {chunks.map((part, k) => {
        const from = k * CHUNK;
        const own = <T,>(line: number | undefined, value: T) =>
          line !== undefined && inChunk(line, from, part.length) ? value : null;
        return (
          <span
            key={k}
            className="code-chunk"
            data-chunk={k}
            style={
              all
                ? undefined
                : {
                    containIntrinsicBlockSize: `auto ${part.length * 1.6}em`,
                  }
            }
          >
            <CodeChunk
              from={from}
              lines={part}
              painted={all || painted.has(k)}
              index={index}
              fallback={fallback}
              marked={own(marked ?? undefined, marked)}
              tabStop={own(
                tabStop ? parseInt(tabStop, 10) : undefined,
                tabStop,
              )}
              described={own(
                described ? parseInt(described.stop, 10) : undefined,
                described,
              )}
            />
          </span>
        );
      })}
    </span>
  );
}
