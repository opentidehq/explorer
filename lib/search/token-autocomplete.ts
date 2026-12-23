import {
  matchFields,
  valuesForField,
  type TokenVocabulary,
} from "@/lib/search/token-catalog";
import { searchField, writeValue, type SearchField } from "@/lib/search/tokens";
import {
  BOOLEAN_OPERATORS,
  SEARCH_OPERATORS,
  getQueryParseState,
  type QueryParseState,
} from "@/lib/search/token-grammar";

export type SuggestionKind =
  | "field"
  | "operator"
  | "value"
  | "boolean"
  /** A whole clause for a typed word: `azure` offers `surface:Cloud::Azure`. */
  | "clause";

export interface TokenSuggestion {
  kind: SuggestionKind;
  label: string;
  insert: string;
  description?: string;
  /** The field of a clause, shown beside its value. */
  field?: SearchField;
  score: number;
}

export type TokenContext = QueryParseState;

function scoreMatch(text: string, query: string): number {
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  if (!q) return 1;
  if (lower === q) return 100;
  if (lower.startsWith(q)) return 80;
  if (lower.includes(q)) return 40;
  return 0;
}

function byScore(suggestions: TokenSuggestion[]): TokenSuggestion[] {
  return suggestions.toSorted((a, b) => b.score - a.score);
}

function fieldSuggestions(partial: string): TokenSuggestion[] {
  const fields = matchFields(partial);
  const suggestions: TokenSuggestion[] = [];

  for (const field of fields) {
    const score = scoreMatch(field.key, partial);
    if (score === 0 && partial) continue;
    suggestions.push({
      kind: "field",
      label: field.key,
      insert: field.key,
      description: field.description,
      score: score + 10,
    });
  }

  return byScore(suggestions);
}

function operatorSuggestions(
  partial: string,
  field: string | null,
): TokenSuggestion[] {
  const suggestions: TokenSuggestion[] = [];
  for (const { op, label, description } of SEARCH_OPERATORS) {
    // Reach is a setting, not a property of an object: there is nothing to exclude.
    if (op === "!=" && (!field || searchField(field) === "reach")) continue;
    const score = scoreMatch(label, partial);
    if (score === 0 && partial) continue;
    suggestions.push({
      kind: "operator",
      label,
      insert: op,
      description,
      score: op === ":" ? score + 20 : score,
    });
  }
  return byScore(suggestions);
}

function booleanSuggestions(partial: string): TokenSuggestion[] {
  const suggestions: TokenSuggestion[] = [];
  for (const { op, label, description } of BOOLEAN_OPERATORS) {
    const score = scoreMatch(label, partial);
    if (score === 0 && partial) continue;
    suggestions.push({
      kind: "boolean",
      label,
      insert: op,
      description,
      score,
    });
  }
  return byScore(suggestions);
}

/** A value is known by its text, its name, its other names and the end of its path. */
function scoreValue(
  partial: string,
  value: string,
  label: string,
  aliases: readonly string[] = [],
): number {
  const last = value.split("::").at(-1)!;
  return Math.max(
    ...[label, value, last, ...aliases].map((name) =>
      scoreMatch(name, partial),
    ),
  );
}

function valueSuggestions(
  field: string,
  partial: string,
  vocab: TokenVocabulary,
): TokenSuggestion[] {
  const values = valuesForField(field, vocab);
  const suggestions: TokenSuggestion[] = [];

  for (const { value, label, description, aliases } of values) {
    const display = label ?? value;
    const score = scoreValue(partial, value, display, aliases);
    if (score === 0 && partial) continue;
    suggestions.push({
      kind: "value",
      label: display,
      insert: writeValue(value),
      description,
      score,
    });
  }

  return byScore(suggestions);
}

/** The fields a word may be a value of; the others are ids, settings and small print. */
const WORD_FIELDS: readonly SearchField[] = [
  "stage",
  "technique",
  "actor",
  "surface",
  "platform",
  "tactic",
];

/** Shorter words are in too many names to mean one of them. */
const WORD_LENGTH = 3;
const CLAUSE_LIMIT = 6;

/** The clauses a typed word could stand for, the closest first. */
function clauseSuggestions(
  word: string,
  vocab: TokenVocabulary,
): TokenSuggestion[] {
  if (word.length < WORD_LENGTH) return [];
  return WORD_FIELDS.flatMap((field) =>
    valueSuggestions(field, word, vocab).map((suggestion) => ({
      ...suggestion,
      kind: "clause" as const,
      field,
      insert: `${field}:${suggestion.insert}`,
    })),
  )
    .toSorted((a, b) => b.score - a.score || a.label.length - b.label.length)
    .slice(0, CLAUSE_LIMIT);
}

function suggestionsForPhase(
  state: QueryParseState,
  vocab: TokenVocabulary,
): TokenSuggestion[] {
  const { phase, field, partial } = state;

  switch (phase) {
    case "start":
    case "after_boolean":
      return byScore([
        ...fieldSuggestions(partial),
        ...clauseSuggestions(partial, vocab),
      ]);

    case "after_field":
      return operatorSuggestions("", field);

    case "after_operator":
      return field
        ? valueSuggestions(field, partial, vocab)
        : fieldSuggestions(partial);

    case "after_value": {
      // Between words the joiners come first, before the fields a clause could start with.
      const joiners = booleanSuggestions(partial).map((suggestion) =>
        partial ? suggestion : { ...suggestion, score: suggestion.score + 50 },
      );
      return byScore([...joiners, ...fieldSuggestions(partial)]);
    }

    default:
      return fieldSuggestions(partial);
  }
}

export function getTokenSuggestions(
  input: string,
  cursor: number,
  vocab: TokenVocabulary,
  limit = 12,
): { context: TokenContext; suggestions: TokenSuggestion[] } {
  const context = getQueryParseState(input, cursor, vocab);
  const raw = suggestionsForPhase(context, vocab);
  const suggestions = raw.slice(0, limit);
  return { context, suggestions };
}

/**
 * Whether Enter takes a suggestion the arrows have not picked. It finishes a value being
 * typed (`stage:pers`); a word stays a word, and Enter goes to what it finds.
 */
export function enterTakes(
  suggestion: TokenSuggestion,
  browsed: boolean,
): boolean {
  return browsed || suggestion.kind === "value";
}

export function applySuggestion(
  input: string,
  context: TokenContext,
  suggestion: TokenSuggestion,
): { next: string; cursor: number } {
  const before = input.slice(0, context.tokenStart);
  let after = input.slice(context.tokenEnd);

  let insert = suggestion.insert;

  switch (suggestion.kind) {
    case "operator":
      insert = `${context.field ?? ""}${suggestion.insert}`;
      break;
    case "value":
      if (context.field && context.operator) {
        insert = `${context.field}${context.operator}${suggestion.insert}`;
      }
      break;
  }

  const needsSpaceBefore =
    before.length > 0 &&
    !before.endsWith(" ") &&
    (suggestion.kind === "boolean" ||
      (suggestion.kind === "field" &&
        (context.phase === "after_value" ||
          context.phase === "after_boolean")) ||
      (suggestion.kind === "value" && !context.field));
  const needsSpaceAfter =
    suggestion.kind === "boolean" ||
    suggestion.kind === "clause" ||
    (suggestion.kind === "value" && context.field);

  const gapBefore = needsSpaceBefore ? " " : "";
  const gapAfter = needsSpaceAfter ? " " : "";
  if (gapAfter) after = after.trimStart();

  const next = `${before}${gapBefore}${insert}${gapAfter}${after}`;
  const cursorPos = (before + gapBefore + insert + gapAfter).length;

  return { next, cursor: cursorPos };
}
