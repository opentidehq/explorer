import { DETECTIONS, type Detection } from "@/lib/explorer/detection";
import { platformId } from "@/lib/opentide/platforms";
import { OBJECT_TYPES, type ObjectType } from "@/lib/opentide/types";
import {
  isJoiner,
  joinTokens,
  parseClause,
  searchField,
  tokenize,
  writeClause,
  type Clause,
  type ClauseOperator,
  type SearchField,
} from "@/lib/search/tokens";

export type RelationMode = "match-only" | "include-neighbors" | "include-chain";

export type { ClauseOperator };

export type DeployTarget = "staging" | "production";

/** The values clauses name, a list per field. */
interface ClauseValues {
  types: ObjectType[];
  detections: Detection[];
  stages: string[];
  techniques: string[];
  tactics: string[];
  actors: string[];
  surfaces: string[];
  platforms: string[];
  criticalities: string[];
  statuses: string[];
  schemas: string[];
  tlps: string[];
  uuids: string[];
}

/** What `field!=value` clauses leave out: an object with any of these values is dropped. */
export interface ExcludedValues extends ClauseValues {
  deploy: DeployTarget[];
}

export interface CatalogFilters extends ClauseValues {
  query: string;
  relationMode: RelationMode;
  stagingOnly: boolean;
  productionOnly: boolean;
  exclude: ExcludedValues;
  /**
   * Explicit AND/OR, empty when the search has neither; the fields above are then the whole
   * search. Otherwise an object matches when any group matches, and a group when every one of
   * its parts does, and the fields above hold every clause together, for chips and counts.
   */
  groups: ClauseSet[][];
}

/** One run of clauses and words between explicit AND/OR. */
export type ClauseSet = Omit<CatalogFilters, "relationMode" | "groups">;

function noValues(): ClauseValues {
  return {
    types: [],
    detections: [],
    stages: [],
    techniques: [],
    tactics: [],
    actors: [],
    surfaces: [],
    platforms: [],
    criticalities: [],
    statuses: [],
    schemas: [],
    tlps: [],
    uuids: [],
  };
}

function emptyClauseSet(): ClauseSet {
  return {
    ...noValues(),
    query: "",
    stagingOnly: false,
    productionOnly: false,
    exclude: { ...noValues(), deploy: [] },
  };
}

export const DEFAULT_FILTERS: CatalogFilters = {
  ...emptyClauseSet(),
  relationMode: "match-only",
  groups: [],
};

/** `reach:` values, with the spellings earlier versions and the docs used. */
const REACH_ALIASES = new Map<string, RelationMode>([
  ["matches", "match-only"],
  ["match", "match-only"],
  ["match-only", "match-only"],
  ["neighbours", "include-neighbors"],
  ["neighbour", "include-neighbors"],
  ["neighbors", "include-neighbors"],
  ["neighbor", "include-neighbors"],
  ["chains", "include-chain"],
  ["chain", "include-chain"],
  ["detection-chain", "include-chain"],
]);

/** How each reach is written in a search. */
const REACH_VALUE: Record<RelationMode, string> = {
  "match-only": "matches",
  "include-neighbors": "neighbours",
  "include-chain": "chains",
};

/** The search settings a clause can change beside its clause set. */
interface Settings {
  relationMode: RelationMode;
}

/** The list each value field's clauses go into, on either side. */
const VALUE_LISTS = {
  type: "types",
  detection: "detections",
  stage: "stages",
  technique: "techniques",
  tactic: "tactics",
  actor: "actors",
  surface: "surfaces",
  platform: "platforms",
  criticality: "criticalities",
  status: "statuses",
  schema: "schemas",
  tlp: "tlps",
  uuid: "uuids",
} as const satisfies Partial<Record<SearchField, keyof ExcludedValues>>;

type ValueField = keyof typeof VALUE_LISTS;

const VALUE_FIELDS = Object.keys(VALUE_LISTS) as ValueField[];

/** Fields with a few fixed values, written in any case: any other value stays text. */
const FIXED_VALUES = new Map<SearchField, readonly string[]>([
  ["type", OBJECT_TYPES],
  ["detection", DETECTIONS],
]);

const UPPERCASE_FIELDS = new Set<SearchField>(["status", "technique", "tlp"]);

/** Apply a clause; false when its value means nothing for the field, so it stays text. */
function applyClause(
  { field, op, value }: Clause,
  acc: ClauseSet,
  settings: Settings,
): boolean {
  const lower = value.toLowerCase();
  if (field === "reach") {
    // `reach!=…` means nothing: left in the text it matches nothing, rather than being
    // dropped without a word.
    const mode = REACH_ALIASES.get(lower.replace(/_/g, "-"));
    if (!mode || op === "!=") return false;
    settings.relationMode = mode;
    return true;
  }
  if (field === "deploy") {
    if (lower !== "staging" && lower !== "production") return false;
    if (op === "!=") acc.exclude.deploy.push(lower);
    else if (lower === "staging") acc.stagingOnly = true;
    else acc.productionOnly = true;
    return true;
  }
  const fixed = FIXED_VALUES.get(field);
  if (fixed && !fixed.includes(lower)) return false;
  const list: string[] = (op === ":" ? acc : acc.exclude)[VALUE_LISTS[field]];
  list.push(
    fixed ? lower : UPPERCASE_FIELDS.has(field) ? value.toUpperCase() : value,
  );
  return true;
}

/** AND/OR in any case but capitals: skipped, as it always was. */
const SKIPPED_JOINER_RE = /^(?:and|or)$/i;

/** A field and operator with no value yet: being typed, so neither clause nor text. */
const INCOMPLETE_RE = /^[\w&]+(?::|!=)"?$/;

function tokensOf(input: string): string[] {
  return tokenize(input).map((token) => token.text);
}

function parseClauseSet(tokens: string[], settings: Settings): ClauseSet {
  const set = emptyClauseSet();
  const text: string[] = [];
  for (const token of tokens) {
    const clause = parseClause(token);
    if (clause && applyClause(clause, set, settings)) continue;
    if (!INCOMPLETE_RE.test(token)) text.push(token);
  }
  set.query = text.join(" ");
  return set;
}

function isEmptyClauseSet(set: ClauseSet): boolean {
  return (
    activeFilterCount({
      ...set,
      relationMode: DEFAULT_FILTERS.relationMode,
      groups: [],
    }) === 0
  );
}

/** Every clause and word of several clause sets as one, for chips and counts. */
function mergeClauseSets(sets: ClauseSet[]): ClauseSet {
  const merged = emptyClauseSet();
  for (const set of sets) {
    for (const field of VALUE_FIELDS) {
      const list = VALUE_LISTS[field];
      (merged[list] as string[]).push(...set[list]);
      (merged.exclude[list] as string[]).push(...set.exclude[list]);
    }
    merged.exclude.deploy.push(...set.exclude.deploy);
    merged.stagingOnly ||= set.stagingOnly;
    merged.productionOnly ||= set.productionOnly;
  }
  merged.query = sets
    .map((set) => set.query)
    .filter(Boolean)
    .join(" ");
  return merged;
}

/** Split tokens at explicit joiners: groups at OR, the parts of a group at AND. */
function splitAtJoiners(tokens: string[]): string[][][] {
  const groups: string[][][] = [[]];
  let part: string[] = [];
  const closePart = () => {
    if (part.length) groups.at(-1)!.push(part);
    part = [];
  };
  for (const token of tokens) {
    if (!isJoiner(token)) {
      if (!SKIPPED_JOINER_RE.test(token)) part.push(token);
      continue;
    }
    closePart();
    if (token === "OR" && groups.at(-1)!.length) groups.push([]);
  }
  closePart();
  return groups.filter((group) => group.length);
}

/**
 * Parse search input into structured catalogue filters: `field:value` keeps objects with the
 * value, `field!=value` drops them, and quoted values and phrases may hold spaces. Beside each
 * other, clauses of one field match any of their values and clauses of different fields must
 * all match; explicit AND requires both sides and OR either. Everything else is free text,
 * including words like `chain` or `staging` and clauses whose value means nothing for the
 * field (`type:rules`): reach and deployment are clauses (`reach:chains`, `deploy:staging`).
 */
export function parseFilterTokens(input: string): CatalogFilters {
  const settings: Settings = { relationMode: DEFAULT_FILTERS.relationMode };
  // A part with nothing in it (`type:rule OR platform:` while typing) would match
  // everything, so it is left out rather than turn the whole OR into "anything".
  const groups = splitAtJoiners(tokensOf(input))
    .map((group) =>
      group
        .map((part) => parseClauseSet(part, settings))
        .filter((set) => !isEmptyClauseSet(set)),
    )
    .filter((group) => group.length);
  const flat = mergeClauseSets(groups.flat());
  const explicit = groups.length > 1 || (groups[0]?.length ?? 0) > 1;
  return {
    ...flat,
    relationMode: settings.relationMode,
    groups: explicit ? groups : [],
  };
}

export function activeFilterCount(filters: CatalogFilters): number {
  const lists = [
    ...VALUE_FIELDS.map((field) => filters[VALUE_LISTS[field]]),
    ...Object.values(filters.exclude),
  ];
  return (
    lists.reduce((sum, values) => sum + values.length, 0) +
    [
      filters.query !== "",
      filters.relationMode !== DEFAULT_FILTERS.relationMode,
      filters.stagingOnly,
      filters.productionOnly,
    ].filter(Boolean).length
  );
}

/** Whether two values of a field mean the same, however they are written. */
function sameValue(field: SearchField, a: string, b: string): boolean {
  return field === "platform"
    ? platformId(a) === platformId(b)
    : a.toLowerCase() === b.toLowerCase();
}

/** A test for the tokens that write a clause, by any alias of its field, quoted or not. */
function writes(
  name: string,
  value: string,
  op: ClauseOperator,
): (token: string) => boolean {
  const field = searchField(name);
  // Values lose their quotes when written: compare them without.
  const wanted = value.replaceAll('"', "");
  return (token) => {
    const clause = parseClause(token);
    return (
      clause !== null &&
      clause.field === field &&
      clause.op === op &&
      sameValue(clause.field, clause.value, wanted)
    );
  };
}

export function hasClause(
  query: string,
  field: string,
  value: string,
  op: ClauseOperator = ":",
): boolean {
  return tokensOf(query).some(writes(field, value, op));
}

/** Add `field:value` (or `field!=value`) to a search, or take it out when it is there. */
export function toggleClause(
  query: string,
  name: string,
  value: string,
  op: ClauseOperator = ":",
): string {
  const tokens = tokensOf(query);
  const isIt = writes(name, value, op);
  if (tokens.some(isIt)) {
    return joinTokens(tokens.filter((token) => !isIt(token)));
  }
  const field = searchField(name);
  if (!field) return query;
  const clause = writeClause({ field, op, value });
  // AND binds tighter than OR: the clause joins every alternative, or it would narrow only
  // the last one.
  return joinTokens([
    ...tokens.flatMap((token) => (token === "OR" ? [clause, token] : token)),
    clause,
  ]);
}

/**
 * Remove the free-text part of a search and keep its clauses, untouched and in order, with
 * the AND/OR between them.
 */
export function withoutFreeText(query: string): string {
  const settings: Settings = { relationMode: DEFAULT_FILTERS.relationMode };
  return joinTokens(
    tokensOf(query).filter((token) => {
      const clause = parseClause(token);
      return (
        isJoiner(token) ||
        (clause !== null && applyClause(clause, emptyClauseSet(), settings))
      );
    }),
  );
}

/** Set how far matches reach: replaces any `reach:` clause; the default needs none. */
export function withReach(query: string, mode: RelationMode): string {
  const rest = tokensOf(query).filter((token) => {
    const clause = parseClause(token);
    return clause?.field !== "reach" || clause.op !== ":";
  });
  if (mode !== DEFAULT_FILTERS.relationMode) {
    rest.push(
      writeClause({ field: "reach", op: ":", value: REACH_VALUE[mode] }),
    );
  }
  return joinTokens(rest);
}

/** The search without the clauses of a field, whatever they include or leave out. */
export function withoutField(query: string, name: string): string {
  const field = searchField(name);
  return joinTokens(
    tokensOf(query).filter((token) => parseClause(token)?.field !== field),
  );
}

/** What the search's clauses of a field say, in the order they are written. */
export function clausesOf(
  query: string,
  name: string,
): Array<{ value: string; op: ClauseOperator }> {
  const field = searchField(name);
  return tokensOf(query).flatMap((token) => {
    const clause = parseClause(token);
    return clause && clause.field === field
      ? { value: clause.value, op: clause.op }
      : [];
  });
}

/** The search's `uuid:` values, in order. */
export function uuidClauses(query: string): string[] {
  return clausesOf(query, "uuid").flatMap(({ op, value }) =>
    op === ":" ? value : [],
  );
}

/**
 * The search narrowed to `uuids` (alternatives of one field), in place of any `uuid:` or
 * `uuid!=` it had (an exclusion would hide part of the set); the rest stays. A search with
 * OR is replaced, since the set would narrow only one of its alternatives. No uuids: the
 * `uuid:` clauses go.
 */
export function withUuids(query: string, uuids: readonly string[]): string {
  const tokens = tokensOf(query);
  const rest = tokens.includes("OR")
    ? []
    : tokens.filter((token) => parseClause(token)?.field !== "uuid");
  return joinTokens([
    ...rest,
    ...uuids.map((value) => writeClause({ field: "uuid", op: ":", value })),
  ]);
}
