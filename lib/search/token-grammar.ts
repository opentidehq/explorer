import {
  isJoiner,
  searchField,
  tokenize,
  type ClauseOperator,
  type Token,
} from "@/lib/search/tokens";
import {
  valuesForField,
  type TokenVocabulary,
} from "@/lib/search/token-catalog";

/** What the search box can suggest at the cursor. The grammar itself is in tokens.ts. */
export type TokenPhase =
  /** A word that may become a field, at the start of the search. */
  | "start"
  /** The same, after AND or OR. */
  | "after_boolean"
  /** A whole field name: its operator is next. */
  | "after_field"
  /** In a clause's value. */
  | "after_operator"
  /** After a whole clause or word: a joiner or another field. */
  | "after_value";

export interface QueryParseState {
  /** What a suggestion replaces. */
  tokenStart: number;
  tokenEnd: number;
  phase: TokenPhase;
  field: string | null;
  operator: ClauseOperator | null;
  partial: string;
}

export const SEARCH_OPERATORS = [
  { op: ":" as const, label: ":", description: "Equals (default)" },
  { op: "!=" as const, label: "!=", description: "Not equal" },
] as const;

export const BOOLEAN_OPERATORS = [
  {
    op: "AND" as const,
    label: "AND",
    description: "Both sides must match",
  },
  { op: "OR" as const, label: "OR", description: "Either side may match" },
] as const;

const FIELD_AND_VALUE_RE = /^([^:"]*?)(:|!=)(.*)$/s;

function isKnownValue(
  field: string,
  value: string,
  vocab: TokenVocabulary | undefined,
): boolean {
  if (!value || !vocab) return false;
  const lower = value.toLowerCase();
  return valuesForField(field, vocab).some(
    (known) =>
      known.value.toLowerCase() === lower ||
      known.label?.toLowerCase() === lower,
  );
}

/** The cursor between tokens: what may follow the last one. */
function stateAfter(last: Token | undefined, cursor: number): QueryParseState {
  const state: QueryParseState = {
    tokenStart: cursor,
    tokenEnd: cursor,
    phase: "after_value",
    field: null,
    operator: null,
    partial: "",
  };
  if (!last) return { ...state, phase: "start" };
  if (isJoiner(last.text)) return { ...state, phase: "after_boolean" };
  if (searchField(last.text)) {
    // The operator suggestion inserts `field:`, so it replaces the field and the space.
    return {
      ...state,
      tokenStart: last.start,
      phase: "after_field",
      field: last.text.toLowerCase(),
    };
  }
  return state;
}

/** Where the cursor is in the search, and what is typed there so far. */
export function getQueryParseState(
  input: string,
  position: number,
  vocab?: TokenVocabulary,
): QueryParseState {
  const cursor = Math.min(position, input.length);
  const tokens = tokenize(input);
  // The token the cursor is in or right after; at the very start, the one it is before.
  const token = tokens.find(
    ({ start, end }) => (start < cursor || cursor === 0) && cursor <= end,
  );
  const previous = tokens.findLast(({ end }) => end < cursor);
  if (!token || (cursor === 0 && token.start > 0)) {
    return stateAfter(previous, cursor);
  }

  const state = {
    tokenStart: token.start,
    tokenEnd: token.end,
    field: null,
    operator: null,
    partial: token.text,
  };
  const [, name, operator, raw = ""] =
    FIELD_AND_VALUE_RE.exec(token.text) ?? [];
  if (name && operator) {
    const value = raw.replace(/^"|"$/g, "");
    const open = raw.startsWith('"') && !/^".*"$/s.test(raw);
    const complete =
      cursor === token.end && !open && isKnownValue(name, value, vocab);
    return {
      ...state,
      phase: complete ? "after_value" : "after_operator",
      field: name.toLowerCase(),
      operator: operator as ClauseOperator,
      partial: value,
    };
  }
  if (/^(?:and|or)$/i.test(token.text))
    return { ...state, phase: "after_value" };
  if (searchField(token.text) && cursor === token.end) {
    return {
      ...state,
      phase: "after_field",
      field: token.text.toLowerCase(),
    };
  }
  return {
    ...state,
    phase: previous && isJoiner(previous.text) ? "after_boolean" : "start",
  };
}
