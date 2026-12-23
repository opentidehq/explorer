/**
 * The parts of the Language Server Protocol the explorer speaks with the opentide language
 * server, and the pure helpers around them: decoding semantic tokens and naming their colours.
 * Positions are LSP's: zero-based lines, UTF-16 code units, which are JavaScript string
 * indices.
 */
import type { TokenKind } from "@/lib/code/highlight";

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

/** LSP severities: 1 error, 2 warning, 3 information, 4 hint. */
export type Severity = 1 | 2 | 3 | 4;

export interface Diagnostic {
  range: Range;
  severity?: Severity;
  code?: string | number;
  source?: string;
  message: string;
  data?: { field_path?: Array<string | number> } & Record<string, unknown>;
}

/** A semantic token at an absolute position. */
export interface SemanticToken {
  line: number;
  start: number;
  length: number;
  /** The legend's name for its type (`keyword`, `function`, …). */
  type: string;
}

/** What the server has to say about one document. */
export interface Analysis {
  tokens: SemanticToken[];
  diagnostics: Diagnostic[];
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  1: "error",
  2: "warning",
  3: "info",
  4: "hint",
};

/** A diagnostic's severity; LSP leaves a missing one to the client, which reads it as error. */
export function severityOf(diagnostic: Diagnostic): Severity {
  const s = diagnostic.severity;
  return s === 2 || s === 3 || s === 4 ? s : 1;
}

/**
 * Findings about the reader's workspace rather than the object: the browser has no
 * `.opentide/` folder, so every platform block would read as "not enabled".
 */
const WORKSPACE_CODES = new Set(["platform_not_enabled"]);

/**
 * The findings worth showing a reader of the corpus. Without the object's real file name
 * (`knownPath` off), the name the explorer made up is not the corpus's to fix.
 */
export function readerDiagnostics(
  diagnostics: Diagnostic[],
  knownPath = true,
): Diagnostic[] {
  return diagnostics.filter((d) => {
    const code = String(d.code ?? "");
    if (WORKSPACE_CODES.has(code)) return false;
    return knownPath || code !== "filename_mismatch";
  });
}

/** Most severe first, then in document order. */
export function sortDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return diagnostics.toSorted(
    (a, b) =>
      severityOf(a) - severityOf(b) ||
      a.range.start.line - b.range.start.line ||
      a.range.start.character - b.range.start.character,
  );
}

/**
 * `textDocument/semanticTokens/full`'s relative encoding — five integers per token: line
 * delta, start delta (relative to the previous token on the same line), length, type index,
 * modifiers — as absolute tokens. Types outside the legend are dropped.
 */
export function decodeSemanticTokens(
  data: readonly number[],
  legend: readonly string[],
): SemanticToken[] {
  const tokens: SemanticToken[] = [];
  let line = 0;
  let start = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    const deltaLine = data[i]!;
    const deltaStart = data[i + 1]!;
    line += deltaLine;
    start = deltaLine === 0 ? start + deltaStart : deltaStart;
    const type = legend[data[i + 3]!];
    if (type === undefined) continue;
    tokens.push({ line, start, length: data[i + 2]!, type });
  }
  return tokens;
}

/** The code palette's colour for a legend type; types the palette has no colour for stay plain. */
export function tokenKind(type: string): TokenKind {
  switch (type) {
    case "keyword":
    case "modifier":
      return "kw";
    case "function":
    case "method":
      return "fn";
    case "macro":
    case "decorator":
      return "macro";
    case "string":
    case "regexp":
      return "str";
    case "number":
      return "num";
    case "enumMember":
      return "const";
    case "comment":
      return "comment";
    case "operator":
      return "op";
    case "property":
      return "key";
    case "type":
    case "class":
    case "struct":
    case "interface":
    case "enum":
    case "typeParameter":
      return "type";
    case "namespace":
      return "scope";
    case "variable":
      return "var";
    case "parameter":
    case "event":
      return "param";
    default:
      return "plain";
  }
}

/** Whether `position` falls inside `range` (end exclusive, but a zero-width range holds its start). */
export function rangeContains(range: Range, position: Position): boolean {
  const { start, end } = range;
  const after =
    position.line > start.line ||
    (position.line === start.line && position.character >= start.character);
  const before =
    position.line < end.line ||
    (position.line === end.line && position.character < end.character);
  const empty = start.line === end.line && start.character === end.character;
  return (
    after &&
    (before ||
      (empty &&
        position.line === start.line &&
        position.character === start.character))
  );
}

/** One part of a hover: a string, `MarkupContent`, or a `MarkedString` with its language. */
function markedText(part: unknown): string {
  if (typeof part === "string") return part;
  if (part && typeof part === "object") {
    const { value, language } = part as { value?: unknown; language?: unknown };
    if (typeof value !== "string") return "";
    return typeof language === "string"
      ? `\`\`\`${language}\n${value}\n\`\`\``
      : value;
  }
  return "";
}

/** A hover's contents as markdown, whatever shape the server sent. */
export function hoverMarkdown(result: unknown): string | null {
  if (!result || typeof result !== "object") return null;
  const contents = (result as { contents?: unknown }).contents;
  const text = Array.isArray(contents)
    ? contents.map(markedText).filter(Boolean).join("\n\n")
    : markedText(contents);
  return text.trim() ? text : null;
}
