/**
 * The document the language server analyses for an object: its YAML as the File tab shows it.
 * Rule query panels show a string inside that document, so their lines are mapped onto it:
 * they get the same tokens, hovers and findings.
 *
 * This module pulls in the YAML library; load it with `import()` when an object opens.
 */
import { isScalar, parseDocument, stringify } from "yaml";
import { SIGNAL_OBJECTIVE_KEY } from "@/lib/opentide/graph";
import type { BundleObjectSummary, ObjectBody } from "@/lib/opentide/types";
import type { CheckTarget } from "./corpus-check";
import type { Analysis, Diagnostic, Position, SemanticToken } from "./protocol";
import { objectUri } from "./uri";

/**
 * Whether a signal is one an objective embeds, promoted to an object by the bundle. Bundles
 * from earlier generators marked those by writing the objective over `parent`, which the
 * spec gives to a parent signal: such a `parent` counts only when it names an objective.
 */
export function isEmbeddedSignal(
  summary: BundleObjectSummary,
  body: ObjectBody,
  isObjective: (id: string) => boolean,
): boolean {
  if (summary.type !== "signal") return false;
  if (typeof body[SIGNAL_OBJECTIVE_KEY] === "string") return true;
  const parent = body["parent"];
  return typeof parent === "string" && isObjective(parent);
}

/** What the file says. Embedded signals show without the fields the bundle adds to them. */
export function fileBody(body: ObjectBody, embedded: boolean): ObjectBody {
  if (!embedded) return body;
  const {
    metadata: _metadata,
    [SIGNAL_OBJECTIVE_KEY]: objective,
    ...signal
  } = body;
  // Bundles from earlier generators wrote the objective over the signal's `parent`.
  if (objective === undefined) delete signal["parent"];
  return signal;
}

/** The object's YAML, as the File tab shows it and the language server reads it. */
export function objectYaml(body: ObjectBody, embedded: boolean): string {
  return stringify(fileBody(body, embedded), { lineWidth: 0 });
}

export { OBJECT_LANGUAGE } from "./uri";
export { objectUri };

/**
 * Where each line of a string shown on its own sits in the document: for line `i` of the
 * shown text (the value at `path`, trimmed as the panels trim it), the document position of
 * its first character. Null when the value is not there, or is written in a style whose
 * lines are not the value's lines (quoted, folded): such a panel keeps its own highlighter.
 */
export interface LineMap {
  /** Document position of each shown line's column 0. */
  lines: Position[];
}

export function mapValueLines(
  yaml: string,
  path: ReadonlyArray<string | number>,
  shown: string,
): LineMap | null {
  let node: unknown;
  try {
    node = parseDocument(yaml).getIn(path, true);
  } catch {
    return null;
  }
  if (!isScalar(node) || typeof node.value !== "string" || !node.range)
    return null;
  const value = node.value;
  const lead = value.length - value.trimStart().length;
  if (value.slice(lead, lead + shown.length) !== shown) return null;

  const docLines = yaml.split("\n");
  const lineStarts: number[] = [];
  let at = 0;
  for (const line of docLines) {
    lineStarts.push(at);
    at += line.length + 1;
  }
  const lineOf = (offset: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  // Where each line of the value starts in the document.
  const valueLines = value.split("\n");
  const starts: Position[] = [];
  const start = node.range[0];
  if (node.type === "PLAIN") {
    if (
      valueLines.length !== 1 ||
      yaml.slice(start, start + value.length) !== value
    ) {
      return null;
    }
    const line = lineOf(start);
    starts.push({ line, character: start - lineStarts[line]! });
  } else if (node.type === "BLOCK_LITERAL") {
    const header = lineOf(start);
    // The block's lines follow its header, indented; a trailing newline adds no line.
    const count = value.endsWith("\n")
      ? valueLines.length - 1
      : valueLines.length;
    let indent = -1;
    for (let i = 0; i < count; i++) {
      const text = docLines[header + 1 + i];
      if (text === undefined) return null;
      const want = valueLines[i]!;
      if (want === "") {
        starts.push({ line: header + 1 + i, character: 0 });
        continue;
      }
      if (indent < 0) indent = text.length - want.length;
      if (indent < 0 || text.slice(indent) !== want) return null;
      starts.push({ line: header + 1 + i, character: indent });
    }
  } else {
    return null;
  }

  // The shown text is the value without its leading and trailing whitespace.
  let offset = lead;
  let first = 0;
  while (first < valueLines.length && offset > valueLines[first]!.length) {
    offset -= valueLines[first]!.length + 1;
    first++;
  }
  const lines: Position[] = [];
  const shownCount = shown.split("\n").length;
  for (let i = 0; i < shownCount; i++) {
    const begin = starts[first + i];
    if (!begin) return null;
    lines.push(
      i === 0
        ? { line: begin.line, character: begin.character + offset }
        : begin,
    );
  }
  return { lines };
}

/** The analysis of a document seen through a panel that shows part of it. */
export interface PanelAnalysis {
  tokens: SemanticToken[];
  diagnostics: Diagnostic[];
  /** The document position of a panel position, to ask the server about it. */
  toDocument(position: Position): Position;
}

/** An analysis in the document's own coordinates. */
export function wholeDocument(analysis: Analysis): PanelAnalysis {
  return {
    tokens: analysis.tokens,
    diagnostics: analysis.diagnostics,
    toDocument: (position) => position,
  };
}

/**
 * The tokens and findings of `analysis` that fall on the shown lines, in the panel's
 * coordinates. A finding that starts before the panel's text is clamped to it; one that
 * spans lines keeps its extent.
 */
export function projectAnalysis(
  analysis: Analysis,
  map: LineMap,
): PanelAnalysis {
  const byDocLine = new Map<number, number>();
  map.lines.forEach((position, index) => byDocLine.set(position.line, index));
  const toPanel = (position: Position): Position | null => {
    const index = byDocLine.get(position.line);
    if (index === undefined) return null;
    const base = map.lines[index]!.character;
    return { line: index, character: Math.max(0, position.character - base) };
  };

  const tokens: SemanticToken[] = [];
  for (const token of analysis.tokens) {
    const index = byDocLine.get(token.line);
    if (index === undefined) continue;
    const base = map.lines[index]!.character;
    if (token.start < base) continue;
    tokens.push({ ...token, line: index, start: token.start - base });
  }

  const first = map.lines[0]!;
  const last = map.lines[map.lines.length - 1]!;
  const diagnostics: Diagnostic[] = [];
  for (const diagnostic of analysis.diagnostics) {
    const { start, end } = diagnostic.range;
    if (end.line < first.line || start.line > last.line) continue;
    // A finding that ends before the value starts on its first line (the key of a plain
    // scalar, on the same line) is not about the shown text.
    if (
      end.line === first.line &&
      end.character <= first.character &&
      !(
        start.line === end.line &&
        start.character === end.character &&
        start.character === first.character
      )
    ) {
      continue;
    }
    const from =
      toPanel(start) ??
      (start.line < first.line ? { line: 0, character: 0 } : null);
    const to =
      toPanel(end) ??
      (end.line > last.line
        ? { line: map.lines.length - 1, character: Number.MAX_SAFE_INTEGER }
        : null);
    if (!from || !to) continue;
    diagnostics.push({ ...diagnostic, range: { start: from, end: to } });
  }

  return {
    tokens,
    diagnostics,
    toDocument: ({ line, character }) => {
      const at = map.lines[line] ?? map.lines[0]!;
      return { line: at.line, character: at.character + character };
    },
  };
}

/**
 * Every object the language server checks on its own, as documents: embedded signals are
 * left out (their objective's file holds them).
 */
export function corpusTargets(
  summaries: readonly BundleObjectSummary[],
  bodies: Readonly<Record<string, ObjectBody | undefined>>,
  isObjective: (id: string) => boolean,
): CheckTarget[] {
  const targets: CheckTarget[] = [];
  for (const summary of summaries) {
    const body = bodies[summary.uuid];
    if (!body || isEmbeddedSignal(summary, body, isObjective)) continue;
    targets.push({
      uuid: summary.uuid,
      uri: objectUri(summary),
      text: () => objectYaml(body, false),
      knownPath: Boolean(summary.path),
    });
  }
  return targets;
}
