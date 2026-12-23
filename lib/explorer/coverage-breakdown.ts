import type { Catalog } from "@/lib/explorer/catalog";
import {
  isDetected,
  noCounts,
  STANDINGS,
  standingOn,
  threatStandings,
  type Standing,
  type StandingCounts,
  type ThreatStanding,
} from "@/lib/explorer/coverage-standing";
import { killChainSteps } from "@/lib/explorer/facts";
import { LEVELS } from "@/lib/explorer/levels";
import type { ColumnSort, Dimension } from "@/lib/explorer/route";
import { TACTIC_NAMES } from "@/lib/graph/attack-mapping";
import { platformLabel } from "@/lib/opentide/platforms";
import { withParents } from "@/lib/search/token-catalog";

/**
 * The threats by kill chain step, tactic, actor, surface, platform or criticality, and how
 * detection stands for each value; or by two of them at once. A threat with two tactics
 * counts under both.
 *
 * A platform is not something a threat has: every threat is in every platform's row, and the
 * row says what that platform's own rules detect.
 */

/** The value of a threat that states none, in a list's key: no vocabulary has it. */
export const NO_VALUE = "-";

/** What a threat has of a dimension, a surface's parents with it; empty for none stated. */
export function valuesOf(
  { facts }: ThreatStanding,
  by: Exclude<Dimension, "platform">,
): readonly string[] {
  switch (by) {
    case "stage":
      return facts.stages;
    case "tactic":
      return facts.tactics;
    case "actor":
      return facts.actors;
    case "surface":
      return [...new Set(withParents(facts.surfaces))];
    case "criticality":
      return facts.criticality === null ? [] : [facts.criticality];
  }
}

/** The platforms the library has a rule for, the one with the most rules first. */
export function libraryPlatforms(catalog: Catalog): string[] {
  return catalog.overview.platforms.map(({ name }) => name);
}

export interface BreakdownRow {
  /** As a clause writes it, or NO_VALUE. */
  value: string;
  label: string;
  /** Its whole name, where the label is only the end of it. */
  title: string;
  /** How deep under the values above it: a surface's path. */
  depth: number;
  /** Values under this one. */
  children: number;
  threats: number;
  counts: StandingCounts;
}

const WITHOUT: Record<Dimension, string> = {
  stage: "No kill chain step",
  tactic: "No tactic",
  actor: "No actor named",
  surface: "No surface",
  platform: "",
  criticality: "No criticality",
};

export function valueLabel(by: Dimension, value: string): string {
  if (value === NO_VALUE) return WITHOUT[by];
  if (by === "platform") return platformLabel(value);
  return by === "surface" ? value.split("::").at(-1)! : value;
}

/** The order a dimension has of its own; the others go by size. */
function ownOrder(catalog: Catalog, by: Dimension): readonly string[] | null {
  switch (by) {
    case "stage":
      return killChainSteps(catalog.vocab);
    case "tactic":
      return TACTIC_NAMES;
    case "criticality":
      return LEVELS;
    default:
      return null;
  }
}

/** Detected threats of a row, partial cover left out. */
export function detectedOf(counts: StandingCounts): number {
  return counts.rule + counts.production;
}

export const BREAKDOWN_COLUMNS = [
  "name",
  "threats",
  "share",
  "production",
  "rule",
  "objective",
  "none",
] as const;
export type BreakdownColumn = (typeof BREAKDOWN_COLUMNS)[number];

/** What a column of the table counts. Partial cover stands with the objectives, marked. */
export function columnValue(
  { threats, counts }: BreakdownRow,
  key: Exclude<BreakdownColumn, "name">,
): number {
  switch (key) {
    case "threats":
      return threats;
    case "share":
      return threats ? detectedOf(counts) / threats : 0;
    case "objective":
      return counts.objective + counts.partial;
    default:
      return counts[key];
  }
}

const breakdowns = new WeakMap<Catalog, Map<Dimension, BreakdownRow[]>>();

function build(catalog: Catalog, by: Dimension): BreakdownRow[] {
  const rows = new Map<string, BreakdownRow>();
  const count = (value: string, standing: Standing) => {
    let row = rows.get(value);
    if (!row) {
      row = {
        value,
        label: valueLabel(by, value),
        title: value === NO_VALUE ? WITHOUT[by] : value,
        depth: by === "surface" ? value.split("::").length - 1 : 0,
        children: 0,
        threats: 0,
        counts: noCounts(),
      };
      if (by === "platform") row.title = row.label;
      rows.set(value, row);
    }
    row.threats += 1;
    row.counts[standing] += 1;
  };
  const platforms = by === "platform" ? libraryPlatforms(catalog) : [];
  for (const threat of threatStandings(catalog)) {
    if (by === "platform") {
      for (const platform of platforms) {
        count(platform, standingOn(threat, platform));
      }
      continue;
    }
    const values = valuesOf(threat, by);
    if (!values.length) count(NO_VALUE, threat.standing);
    for (const value of values) count(value, threat.standing);
  }
  if (by === "surface") {
    for (const { value } of rows.values()) {
      const parent = rows.get(parentOf(value));
      if (parent) parent.children += 1;
    }
  }
  return [...rows.values()];
}

const parentOf = (value: string) => value.split("::").slice(0, -1).join("::");

/** One row per value, in the dimension's own order. Counted once per dimension. */
export function breakdown(
  catalog: Catalog,
  by: Dimension,
): readonly BreakdownRow[] {
  let kept = breakdowns.get(catalog);
  if (!kept) breakdowns.set(catalog, (kept = new Map()));
  let rows = kept.get(by);
  if (!rows) {
    rows = sortBreakdown(catalog, build(catalog, by), by, null);
    kept.set(by, rows);
  }
  return rows;
}

/** Rows in an order, children after what they are under; what has no value comes last. */
export function sortBreakdown(
  catalog: Catalog,
  rows: readonly BreakdownRow[],
  by: Dimension,
  sort: ColumnSort | null,
): BreakdownRow[] {
  const order = ownOrder(catalog, by);
  const place = new Map(order?.map((value, i) => [value, i]));
  const standard = (a: BreakdownRow, b: BreakdownRow) =>
    (place.get(a.value) ?? place.size) - (place.get(b.value) ?? place.size) ||
    b.threats - a.threats ||
    detectedOf(b.counts) - detectedOf(a.counts) ||
    a.label.localeCompare(b.label, "en");
  const key = BREAKDOWN_COLUMNS.find((column) => column === sort?.key);
  const way = sort?.descending ? -1 : 1;
  const compare = (a: BreakdownRow, b: BreakdownRow) => {
    const none = Number(a.value === NO_VALUE) - Number(b.value === NO_VALUE);
    if (none || !key) return none || standard(a, b);
    const chosen =
      key === "name"
        ? a.label.localeCompare(b.label, "en")
        : columnValue(a, key) - columnValue(b, key);
    return way * chosen || standard(a, b);
  };
  if (by !== "surface") return rows.toSorted(compare);
  const children = new Map<string, BreakdownRow[]>();
  for (const row of rows) {
    const parent = row.value === NO_VALUE ? "" : parentOf(row.value);
    const siblings = children.get(parent);
    if (siblings) siblings.push(row);
    else children.set(parent, [row]);
  }
  const walk = (parent: string): BreakdownRow[] =>
    (children.get(parent) ?? [])
      .toSorted(compare)
      .flatMap((row) => [row, ...(row.children ? walk(row.value) : [])]);
  return walk("");
}

/** The rows in sight: those of a surface show once the surface is opened. */
export function unfolded(
  rows: readonly BreakdownRow[],
  open: ReadonlySet<string>,
): BreakdownRow[] {
  return rows.filter(({ value, depth }) => {
    const parts = value.split("::");
    for (let i = 1; i <= depth; i += 1) {
      if (!open.has(parts.slice(0, i).join("::"))) return false;
    }
    return true;
  });
}

/* Two dimensions at once ------------------------------------------------------------------ */

export interface CrossCell {
  threats: number;
  detected: number;
}

export interface CrossTable {
  columns: readonly BreakdownRow[];
  /** By row value, then by column value; a pair no threat has is absent. */
  cells: ReadonlyMap<string, ReadonlyMap<string, CrossCell>>;
}

const EMPTY: ReadonlyMap<string, CrossCell> = new Map();

export function cellsOf(
  { cells }: CrossTable,
  value: string,
): ReadonlyMap<string, CrossCell> {
  return cells.get(value) ?? EMPTY;
}

const crosses = new WeakMap<Catalog, Map<string, CrossTable>>();

/**
 * Threats per pair of values, and how many of them are detected. With a platform on one side,
 * detected means by that platform's rules. The columns are the values with nothing above
 * them: a surface's children are rows only.
 */
export function crossTable(
  catalog: Catalog,
  by: Dimension,
  across: Dimension,
): CrossTable {
  let kept = crosses.get(catalog);
  if (!kept) crosses.set(catalog, (kept = new Map()));
  const key = `${by} ${across}`;
  let table = kept.get(key);
  if (table) return table;

  const platforms = libraryPlatforms(catalog);
  const read = (threat: ThreatStanding, dimension: Dimension) => {
    if (dimension === "platform") return platforms;
    const values = valuesOf(threat, dimension);
    return values.length ? values : [NO_VALUE];
  };
  const cells = new Map<string, Map<string, CrossCell>>();
  for (const threat of threatStandings(catalog)) {
    const columns = read(threat, across).filter(
      (value) => across !== "surface" || !value.includes("::"),
    );
    for (const value of read(threat, by)) {
      let row = cells.get(value);
      if (!row) cells.set(value, (row = new Map()));
      for (const column of columns) {
        let cell = row.get(column);
        if (!cell) row.set(column, (cell = { threats: 0, detected: 0 }));
        cell.threats += 1;
        const platform =
          by === "platform" ? value : across === "platform" ? column : null;
        const standing = platform
          ? standingOn(threat, platform)
          : threat.standing;
        if (isDetected(standing)) cell.detected += 1;
      }
    }
  }
  table = {
    columns: breakdown(catalog, across).filter(({ depth }) => depth === 0),
    cells,
  };
  kept.set(key, table);
  return table;
}

/** Rows for a bar: only the standings a row has, the furthest first. */
export function barParts(
  counts: StandingCounts,
): Array<{ standing: Standing; count: number }> {
  return STANDINGS.toReversed().flatMap((standing) =>
    counts[standing] ? { standing, count: counts[standing] } : [],
  );
}
