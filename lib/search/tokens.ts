/**
 * The search grammar, read by the filters (filters.ts) and the suggestions
 * (token-grammar.ts) alike:
 *
 *   query   := ( clause | word | joiner )*, separated by blank space
 *   clause  := field ( ":" | "!=" ) value
 *   value   := word | quoted
 *   word    := anything without blank space; a quoted run inside it may hold some
 *   quoted  := '"' anything but '"' '"', the last quote optional at the end of the input
 *   joiner  := "AND" | "OR", in capitals
 *
 * Side by side, clauses of one field match any of their values and clauses of different
 * fields must all match (`type:rule type:signal platform:sentinel`). Explicit AND requires
 * both sides, even for one field, and OR either; AND binds tighter than OR. A lowercase
 * and/or is skipped. Every other word is free text.
 */

export type ClauseOperator = ":" | "!=";

export interface Token {
  text: string;
  start: number;
  end: number;
}

const TOKEN_RE = /(?:[^\s"]+|"[^"]*"?)+/g;

export function tokenize(input: string): Token[] {
  return [...input.matchAll(TOKEN_RE)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
}

export function isJoiner(token: string): token is "AND" | "OR" {
  return token === "AND" || token === "OR";
}

/** The fields of a clause, each with the other names it goes by. */
export const FIELD_ALIASES = {
  type: [],
  detection: ["detected"],
  stage: ["killchain", "step"],
  technique: ["attack", "att&ck"],
  tactic: [],
  actor: [],
  surface: [],
  platform: [],
  criticality: ["priority", "severity"],
  status: [],
  uuid: [],
  schema: [],
  tlp: [],
  reach: ["relation", "mode"],
  deploy: [],
} as const satisfies Record<string, readonly string[]>;

export type SearchField = keyof typeof FIELD_ALIASES;

const FIELDS = new Map<string, SearchField>(
  (Object.keys(FIELD_ALIASES) as SearchField[]).flatMap((field) =>
    [field, ...FIELD_ALIASES[field]].map((name) => [name, field] as const),
  ),
);

/** The field a name means, aliases included, in any case. */
export function searchField(name: string): SearchField | undefined {
  return FIELDS.get(name.toLowerCase());
}

export interface Clause {
  field: SearchField;
  op: ClauseOperator;
  value: string;
}

const CLAUSE_RE = /^([\w&]+)(:|!=)([^\s"]+|"[^"]+"?)$/;

/** A whole token that is a clause: a known field, an operator and a value. */
export function parseClause(token: string): Clause | null {
  const [, name = "", op, raw = ""] = CLAUSE_RE.exec(token) ?? [];
  const field = searchField(name);
  if (!field) return null;
  const value = raw.replaceAll('"', "").trim();
  return value ? { field, op: op as ClauseOperator, value } : null;
}

/** A value as it is written in a clause. The grammar has no way to write a quote in one. */
export function writeValue(value: string): string {
  const text = value.replaceAll('"', "");
  return /\s/.test(text) ? `"${text}"` : text;
}

export function writeClause({ field, op, value }: Clause): string {
  return `${field}${op}${writeValue(value)}`;
}

/**
 * Tokens as a search again, without the joiners that lost a side. Of two that meet, OR
 * stays: the part between them is gone, not the alternative.
 */
export function joinTokens(tokens: readonly string[]): string {
  const kept: string[] = [];
  for (const token of tokens) {
    const last = kept.at(-1);
    if (!isJoiner(token)) kept.push(token);
    else if (last === undefined) continue;
    else if (!isJoiner(last)) kept.push(token);
    else if (token === "OR") kept[kept.length - 1] = token;
  }
  if (kept.length && isJoiner(kept.at(-1)!)) kept.pop();
  return kept.join(" ");
}
