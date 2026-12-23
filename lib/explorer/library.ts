import type { Catalog } from "@/lib/explorer/catalog";
import { DETECTIONS, type Detection } from "@/lib/explorer/detection";
import { killChainSteps, type ObjectFacts } from "@/lib/explorer/facts";
import { LEVELS } from "@/lib/explorer/levels";
import type {
  Group as GroupBy,
  LibraryView,
  SortKey,
} from "@/lib/explorer/route";
import { TACTIC_NAMES } from "@/lib/graph/attack-mapping";
import { expandVisibleIds } from "@/lib/graph/corpus-graph";
import {
  childs,
  getType,
  parents,
  signalObjective,
} from "@/lib/opentide/graph";
import { platformLabel } from "@/lib/opentide/platforms";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import {
  OBJECT_TYPES,
  type BundleObjectSummary,
  type ObjectType,
} from "@/lib/opentide/types";
import { formatVocabDisplayName, lookupVocabTerm } from "@/lib/opentide/vocab";
import { searchCatalog } from "@/lib/search/engine";
import { parseFilterTokens, withoutField } from "@/lib/search/filters";
import { withParents } from "@/lib/search/token-catalog";
import type { SearchField } from "@/lib/search/tokens";

/** What the library shows for an address: which objects, in what order, under which headings. */

export interface LibraryRow {
  summary: BundleObjectSummary;
  facts: ObjectFacts;
  /** Shown for its link to a match (`reach:`), and not one itself. */
  linked: boolean;
}

export interface LibraryGroup {
  key: string;
  /** The heading; empty for the one group of a list without headings. */
  label: string;
  rows: LibraryRow[];
}

export interface LibraryResult {
  groups: LibraryGroup[];
  /** What each tab would show. */
  counts: Record<LibraryView["show"], number>;
  /** The closest match comes first, so there are no headings. */
  ranked: boolean;
}

interface Found {
  /** In corpus order, or the closest match first when words are searched. */
  rows: LibraryRow[];
  hasWords: boolean;
}

/** Searches worth keeping: the list, its menus and its map ask for the same few. */
const KEPT = 6;
const searches = new WeakMap<Catalog, Map<string, Found>>();

function find(catalog: Catalog, query: string): Found {
  let kept = searches.get(catalog);
  if (!kept) searches.set(catalog, (kept = new Map()));
  const known = kept.get(query);
  if (known) {
    // The most recently used is the last to go.
    kept.delete(query);
    kept.set(query, known);
    return known;
  }

  const filters = parseFilterTokens(query);
  const row = (id: string, linked: boolean): LibraryRow => ({
    summary: catalog.summaries.get(id)!,
    facts: catalog.facts.get(id)!,
    linked,
  });
  const matches = searchCatalog(catalog.search, filters, {
    stagingIndex: catalog.bundle.stagingIndex,
    limit: Number.POSITIVE_INFINITY,
  }).map(({ uuid }) => row(uuid, false));
  if (filters.relationMode !== "match-only") {
    const ids = new Set(matches.map(({ summary }) => summary.uuid));
    const reached = expandVisibleIds(catalog.corpus, ids, filters.relationMode);
    for (const id of reached) if (!ids.has(id)) matches.push(row(id, true));
  }

  const found = { rows: matches, hasWords: filters.query !== "" };
  kept.set(query, found);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return found;
}

const nameRanks = new WeakMap<Catalog, Map<string, number>>();

/** Every object's place by name, sorted once: a collator is slow to ask on every keystroke. */
function nameRank(catalog: Catalog): Map<string, number> {
  let ranks = nameRanks.get(catalog);
  if (!ranks) {
    const { compare } = new Intl.Collator("en", { numeric: true });
    ranks = new Map(
      catalog.bundle.summaries
        .toSorted((a, b) => compare(a.name, b.name))
        .map(({ uuid }, rank) => [uuid, rank]),
    );
    nameRanks.set(catalog, ranks);
  }
  return ranks;
}

/** The direction a column sorts in first: what a reader most often wants on top. */
export const FIRST_DESCENDING: Record<SortKey, boolean> = {
  best: false,
  name: false,
  detection: false,
  criticality: true,
  changed: true,
};

/** A row's value to sort by, or null where it has none: those stay last either way. */
function sortValue(
  { facts }: LibraryRow,
  key: Exclude<SortKey, "best" | "name">,
): number | string | null {
  switch (key) {
    case "detection":
      return DETECTIONS.indexOf(facts.detection);
    case "criticality":
      return facts.criticality === null ? null : -facts.rank;
    case "changed":
      return facts.changed;
  }
}

function sortRows(
  catalog: Catalog,
  rows: readonly LibraryRow[],
  { key, descending }: LibraryView["sort"],
): LibraryRow[] {
  const ranks = nameRank(catalog);
  const byName = (a: LibraryRow, b: LibraryRow) =>
    ranks.get(a.summary.uuid)! - ranks.get(b.summary.uuid)!;
  const way = descending ? -1 : 1;
  if (key === "best" || key === "name") {
    return rows.toSorted((a, b) => way * byName(a, b));
  }
  const values = new Map(rows.map((row) => [row, sortValue(row, key)]));
  return rows.toSorted((a, b) => {
    const x = values.get(a)!;
    const y = values.get(b)!;
    if (x === y) return byName(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return x < y ? -way : way;
  });
}

/** The objective an object belongs with: itself, the one it is under, or the first over it. */
function objectiveOf({ graph }: Catalog, id: string): string | null {
  switch (getType(graph, id)) {
    case "objective":
      return id;
    case "threat":
      return childs(graph, id)[0] ?? null;
    case "signal":
      return signalObjective(graph, id);
    case "rule": {
      const model = parents(graph, id)[0];
      if (!model) return null;
      return getType(graph, model) === "signal"
        ? signalObjective(graph, model)
        : model;
    }
    default:
      return null;
  }
}

const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export const DETECTION_HEADINGS: Record<Detection, string> = {
  none: "No objective",
  objective: "Objective, no rule",
  rule: "Has a rule",
};

/** What the heading says over the objects that have no value to group by. */
const WITHOUT: Record<GroupBy, string> = {
  stage: "No kill chain step",
  tactic: "No tactic",
  objective: "No objective",
  detection: "",
  criticality: "No criticality",
  surface: "No surface",
  changed: "No date",
  type: "",
  none: "",
};

/** The one group a row stands in, so that each is listed once; null without a value. */
function groupKey(
  catalog: Catalog,
  { summary, facts }: LibraryRow,
  by: GroupBy,
): string | null {
  switch (by) {
    case "stage":
      return facts.stages[0] ?? null;
    case "tactic":
      return facts.tactics[0] ?? null;
    case "objective":
      return objectiveOf(catalog, summary.uuid);
    case "detection":
      return facts.detection;
    case "criticality":
      return facts.criticality;
    case "surface":
      return facts.surfaces[0]?.split("::")[0] ?? null;
    case "changed":
      return facts.changed?.slice(0, 7) ?? null;
    case "type":
      return summary.type;
    case "none":
      return null;
  }
}

function groupLabel(catalog: Catalog, key: string, by: GroupBy): string {
  switch (by) {
    case "objective":
      return catalog.summaries.get(key)?.name ?? key;
    case "detection":
      return DETECTION_HEADINGS[key as Detection];
    case "changed": {
      const month = new Date(`${key}-01T00:00:00Z`);
      return Number.isNaN(month.getTime()) ? key : MONTH.format(month);
    }
    case "type": {
      const plural = TYPE_PLURALS[key as ObjectType];
      return plural.charAt(0).toUpperCase() + plural.slice(1);
    }
    default:
      return key;
  }
}

/** The order headings have of their own; the rest go by name. */
function groupOrder(catalog: Catalog, by: GroupBy): readonly string[] {
  switch (by) {
    case "stage":
      return killChainSteps(catalog.vocab);
    case "tactic":
      return TACTIC_NAMES;
    case "detection":
      return DETECTIONS;
    case "criticality":
      return LEVELS;
    case "type":
      return OBJECT_TYPES;
    default:
      return [];
  }
}

function groupRows(
  catalog: Catalog,
  rows: readonly LibraryRow[],
  { group: by, sort }: LibraryView,
): LibraryGroup[] {
  if (!rows.length) return [];
  if (by === "none") return [{ key: "", label: "", rows: [...rows] }];
  const groups = new Map<string | null, LibraryRow[]>();
  for (const row of rows) {
    const key = groupKey(catalog, row, by);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const order = groupOrder(catalog, by);
  const place = (key: string) => {
    const at = order.indexOf(key);
    return at < 0 ? order.length : at;
  };
  // Sorting by what the headings say turns them round too; months start at the latest.
  const turned = sort.key === by && sort.descending !== FIRST_DESCENDING[by];
  const way = turned ? -1 : 1;
  return [...groups]
    .map(([key, members]) => ({
      key: key ?? "",
      label: key === null ? WITHOUT[by] : groupLabel(catalog, key, by),
      rows: members,
      last: key === null,
    }))
    .toSorted((a, b) => {
      if (a.last !== b.last) return a.last ? 1 : -1;
      if (by === "changed") return way * (a.key < b.key ? 1 : -1);
      return (
        way *
        (place(a.key) - place(b.key) || a.label.localeCompare(b.label, "en"))
      );
    })
    .map(({ key, label, rows: members }) => ({ key, label, rows: members }));
}

export function libraryResult(
  catalog: Catalog,
  view: LibraryView,
): LibraryResult {
  const { rows, hasWords } = find(catalog, view.query);
  const counts = {
    all: rows.length,
    threat: 0,
    objective: 0,
    signal: 0,
    rule: 0,
  };
  for (const { summary } of rows) counts[summary.type] += 1;
  const shown =
    view.show === "all"
      ? rows
      : rows.filter(({ summary }) => summary.type === view.show);
  const ranked = hasWords && view.sort.key === "best";
  return {
    groups: ranked
      ? groupRows(catalog, shown, { ...view, group: "none" })
      : groupRows(catalog, sortRows(catalog, shown, view.sort), view),
    counts,
    ranked,
  };
}

/** Fields that a menu can filter by: each object has a short list of values for it. */
export const FACET_FIELDS = [
  "stage",
  "technique",
  "actor",
  "surface",
  "platform",
  "criticality",
  "tactic",
  "status",
] as const satisfies readonly SearchField[];
export type FacetField = (typeof FACET_FIELDS)[number] | "detection";

export interface FacetValue {
  /** As a clause writes it. */
  value: string;
  label: string;
  /** Its whole name, where the label is only the end of it. */
  title: string;
  /** Objects the clause would leave in the list, among those the other filters leave. */
  count: number;
  /** How deep under the values above it: a surface's path. */
  depth: number;
}

function facetValuesOf(
  catalog: Catalog,
  { summary, facts }: LibraryRow,
  field: FacetField,
): readonly string[] {
  switch (field) {
    case "detection":
      return [facts.detection];
    case "stage":
      return facts.stages;
    case "tactic":
      return facts.tactics;
    case "actor":
      return facts.actors;
    case "platform":
      return facts.platforms;
    case "criticality":
      return facts.criticality === null ? [] : [facts.criticality];
    case "status":
      return summary.status ? [summary.status.toUpperCase()] : [];
    // A clause takes what lies under it, so the counts do too.
    case "surface":
      return withParents(facts.surfaces);
    case "technique":
      return (
        catalog.search.byId
          .get(summary.uuid.toLowerCase())
          ?.values.techniques.flatMap((id) => {
            const dot = id.indexOf(".");
            return dot < 0 ? id : [id.slice(0, dot), id];
          }) ?? []
      );
  }
}

/** A value's name, and what a menu shows of it: not again what the value above it says. */
function facetName(
  catalog: Catalog,
  field: FacetField,
  value: string,
): Pick<FacetValue, "label" | "title"> {
  switch (field) {
    case "platform": {
      const label = platformLabel(value);
      return { label, title: label };
    }
    case "detection": {
      const label = DETECTION_HEADINGS[value as Detection];
      return { label, title: label };
    }
    case "surface":
      return { label: value.split("::").at(-1)!, title: value };
    case "technique": {
      const term = lookupVocabTerm(catalog.vocab, "att&ck", value);
      if (!term) return { label: value, title: value };
      const name = formatVocabDisplayName(term.name);
      const own = value.includes(".") ? name.split(": ").at(-1)! : name;
      return { label: `${value} ${own}`, title: `${value} ${name}` };
    }
    default:
      return { label: value, title: value };
  }
}

/** Paths with each one's children after it, the fullest first at every depth. */
function asTree(values: FacetValue[]): FacetValue[] {
  const children = new Map<string, FacetValue[]>();
  for (const value of values) {
    const parent = value.value.split("::").slice(0, -1).join("::");
    const siblings = children.get(parent);
    if (siblings) siblings.push(value);
    else children.set(parent, [value]);
  }
  const walk = (parent: string, depth: number): FacetValue[] =>
    (children.get(parent) ?? []).flatMap((value) => [
      { ...value, depth },
      ...walk(value.value, depth + 1),
    ]);
  return walk("", 0);
}

/**
 * The values of a field among the objects the search's other clauses leave, so a menu shows
 * what picking one more would give.
 */
export function facetValues(
  catalog: Catalog,
  { query, show }: Pick<LibraryView, "query" | "show">,
  field: FacetField,
): FacetValue[] {
  const counts = new Map<string, number>();
  for (const row of find(catalog, withoutField(query, field)).rows) {
    if (show !== "all" && row.summary.type !== show) continue;
    for (const value of new Set(facetValuesOf(catalog, row, field))) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const order =
    field === "detection" ||
    field === "stage" ||
    field === "criticality" ||
    field === "tactic"
      ? groupOrder(catalog, field)
      : null;
  const place = (value: string) => {
    const at = order?.indexOf(value) ?? -1;
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  const values = [...counts]
    .map(([value, count]) => ({
      value,
      ...facetName(catalog, field, value),
      count,
      depth: 0,
    }))
    .toSorted(
      (a, b) =>
        place(a.value) - place(b.value) ||
        b.count - a.count ||
        a.label.localeCompare(b.label, "en"),
    );
  return field === "surface" ? asTree(values) : values;
}
