/**
 * How a code panel paints one line from the language server's answer: the line cut into
 * segments at every token and finding boundary, each with its colour and its most severe
 * finding.
 */
import type { TokenKind } from "@/lib/code/highlight";
import {
  rangeContains,
  SEVERITY_LABEL,
  severityOf,
  tokenKind,
  type Diagnostic,
  type Position,
  type SemanticToken,
} from "./protocol";

export type SeverityLabel =
  (typeof SEVERITY_LABEL)[keyof typeof SEVERITY_LABEL];

export interface Segment {
  start: number;
  text: string;
  kind: TokenKind;
  /** The most severe finding over this segment, if any. */
  severity: SeverityLabel | null;
}

/** The columns a finding covers on `line` of a line `length` long; a point covers one character. */
export function findingSpan(
  diagnostic: Diagnostic,
  line: number,
  length: number,
): [number, number] | null {
  const { start, end } = diagnostic.range;
  if (line < start.line || line > end.line) return null;
  let from = line === start.line ? start.character : 0;
  let to = line === end.line ? end.character : length;
  from = Math.min(from, length);
  to = Math.min(to, length);
  if (to <= from) {
    if (length === 0) return null;
    // A point: underline the character it names, or the last one at the end of a line.
    from = Math.min(from, length - 1);
    to = from + 1;
  }
  return [from, to];
}

/** The most severe of `findings`, as its label. */
export function lineSeverity(findings: readonly Diagnostic[]): SeverityLabel {
  let best = 4;
  for (const finding of findings) best = Math.min(best, severityOf(finding));
  return SEVERITY_LABEL[best as 1 | 2 | 3 | 4];
}

/**
 * `text` (line `line` of the panel) cut at every boundary of the tokens and findings on it.
 * Tokens on other lines are ignored, so callers may pass every token of the panel.
 */
export function lineSegments(
  text: string,
  line: number,
  tokens: readonly SemanticToken[],
  findings: readonly Diagnostic[],
): Segment[] {
  const length = text.length;
  const kinds = Array.from({ length }, (): TokenKind => "plain");
  const severity = Array.from({ length }, () => 0);
  const cuts = new Set<number>([0, length]);

  for (const token of tokens) {
    if (token.line !== line) continue;
    const from = Math.min(token.start, length);
    const to = Math.min(token.start + token.length, length);
    if (to <= from) continue;
    const kind = tokenKind(token.type);
    for (let i = from; i < to; i++) kinds[i] = kind;
    cuts.add(from).add(to);
  }
  for (const finding of findings) {
    const span = findingSpan(finding, line, length);
    if (!span) continue;
    const s = severityOf(finding);
    for (let i = span[0]; i < span[1]; i++) {
      if (!severity[i] || s < severity[i]!) severity[i] = s;
    }
    cuts.add(span[0]).add(span[1]);
  }

  const points = [...cuts].toSorted((a, b) => a - b);
  const segments: Segment[] = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const from = points[k]!;
    const to = points[k + 1]!;
    if (to <= from) continue;
    const s = severity[from]!;
    segments.push({
      start: from,
      text: text.slice(from, to),
      kind: kinds[from]!,
      severity: s ? SEVERITY_LABEL[s as 1 | 2 | 3 | 4] : null,
    });
  }
  return segments;
}

/** The findings at `position`. */
export function diagnosticsAt(
  diagnostics: readonly Diagnostic[],
  position: Position,
): Diagnostic[] {
  return diagnostics.filter((d) => {
    if (rangeContains(d.range, position)) return true;
    // A point finding underlines the character it names.
    const { start, end } = d.range;
    return (
      start.line === end.line &&
      start.character === end.character &&
      position.line === start.line &&
      position.character === start.character
    );
  });
}

/** Tokens and findings by the line they are on, so painting a line does not search them all. */
export interface LineIndex {
  tokens: ReadonlyMap<number, readonly SemanticToken[]>;
  findings: ReadonlyMap<number, readonly Diagnostic[]>;
}

export function indexLines(
  tokens: readonly SemanticToken[],
  diagnostics: readonly Diagnostic[],
  lineCount: number,
): LineIndex {
  const put = <T>(map: Map<number, T[]>, line: number, item: T) => {
    const list = map.get(line);
    if (list) list.push(item);
    else map.set(line, [item]);
  };
  const byLine = new Map<number, SemanticToken[]>();
  for (const token of tokens) put(byLine, token.line, token);
  const findings = new Map<number, Diagnostic[]>();
  for (const finding of diagnostics) {
    const { start, end } = finding.range;
    const last = Math.min(end.line, lineCount - 1);
    for (let line = start.line; line <= last; line++) {
      put(findings, line, finding);
    }
  }
  return { tokens: byLine, findings };
}
