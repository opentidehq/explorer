import type { Catalog } from "@/lib/explorer/catalog";
import { coverageModel } from "@/lib/explorer/coverage-models";
import {
  dataCounts,
  signalsForThreat,
  type DataCounts,
} from "@/lib/explorer/coverage-data";
import {
  isDetected,
  threatStandings,
  type ThreatStanding,
} from "@/lib/explorer/coverage-standing";
import { LEVELS } from "@/lib/explorer/levels";
import {
  FACTORS,
  type ColumnSort,
  type Factor,
  type NextShow,
} from "@/lib/explorer/route";
import {
  ATTACK_MATRIX_KINDS,
  resolveObjectTechniques,
} from "@/lib/graph/attack-mapping";
import { inEdges, outEdges } from "@/lib/graph/corpus-graph";

/**
 * What to work on next: the threats no rule looks for, by a score made of plain facts. Each
 * factor gives 0 to 10 points, 10 for the most any threat of the library has, and the score is
 * their sum. No factor weighs more than another; the reader leaves out what does not matter.
 */

export const POINTS = 10;

export interface NextRow {
  threat: ThreatStanding;
  name: string;
  /** Each factor's fact, as a number to compare by. */
  values: Record<Factor, number>;
  /** Each factor's points, 0 to 10. */
  points: Record<Factor, number>;
  /** Threats chained to it, either way. */
  chained: readonly string[];
  /** Its techniques that no objective, signal or rule is about. */
  techniques: readonly string[];
  /** Whether the signals of its objectives have their data; null without a signal. */
  data: DataCounts | null;
}

/** The threats chained to one, before or after it, each once. */
export function chainedThreats(catalog: Catalog, id: string): string[] {
  const { corpus } = catalog;
  const others = new Set<string>();
  for (const { kind, target } of outEdges(corpus, id)) {
    if (kind === "chaining") others.add(target);
  }
  for (const { kind, source } of inEdges(corpus, id)) {
    if (kind === "chaining") others.add(source);
  }
  return [...others];
}

const undetectedTechniques = new WeakMap<Catalog, ReadonlySet<string>>();

/** The techniques the library names and nothing in it detects: the gaps of the matrix. */
function gapTechniques(catalog: Catalog): ReadonlySet<string> {
  let gaps = undetectedTechniques.get(catalog);
  if (!gaps) {
    const found = new Set<string>();
    for (const kind of ATTACK_MATRIX_KINDS) {
      const { techniqueById } = coverageModel(catalog, kind);
      for (const [id, { objects, detections }] of techniqueById) {
        if (objects.length && !detections) found.add(id);
      }
    }
    undetectedTechniques.set(catalog, (gaps = found));
  }
  return gaps;
}

/** The lowest level is 0, the highest as many steps up as there are. */
const levelValue = (rank: number) => Math.max(0, LEVELS.length - 1 - rank);

const ranked = new WeakMap<Catalog, readonly NextRow[]>();

/** Every threat no rule looks for, with its facts and points. Computed once, in no order. */
export function nextRows(catalog: Catalog): readonly NextRow[] {
  const known = ranked.get(catalog);
  if (known) return known;
  const gaps = gapTechniques(catalog);
  // The highest of the whole library, so a filter never changes a threat's score.
  const highest: Record<Factor, number> = {
    criticality: 0,
    chain: 0,
    actors: 0,
    techniques: 0,
    data: 0,
  };
  const all = threatStandings(catalog).map((threat) => {
    const { id, facts } = threat;
    const summary = catalog.summaries.get(id)!;
    const chained = chainedThreats(catalog, id);
    const techniques = resolveObjectTechniques(catalog.graph, summary).filter(
      (technique) => gaps.has(technique),
    );
    const signals = signalsForThreat(catalog, id);
    const data = signals.length ? dataCounts(catalog, signals) : null;
    const values = {
      criticality: levelValue(facts.rank),
      chain: chained.length,
      actors: facts.actors.length,
      techniques: techniques.length,
      data: data ? (data.ready + data.partial / 2) / signals.length : 0,
    };
    for (const factor of FACTORS) {
      highest[factor] = Math.max(highest[factor], values[factor]);
    }
    return { threat, name: summary.name, values, chained, techniques, data };
  });
  const rows = all
    .filter(({ threat }) => !isDetected(threat.standing))
    .map((row): NextRow => {
      const points = {} as Record<Factor, number>;
      for (const factor of FACTORS) {
        points[factor] = highest[factor]
          ? (POINTS * row.values[factor]) / highest[factor]
          : 0;
      }
      return { ...row, points };
    });
  ranked.set(catalog, rows);
  return rows;
}

/** Factors that tell the library's threats apart: a library without chains has none to count. */
export function factorsOf(catalog: Catalog): Factor[] {
  return FACTORS.filter((factor) =>
    nextRows(catalog).some(({ values }) => values[factor] > 0),
  );
}

export function scoreOf(
  { points }: Pick<NextRow, "points">,
  factors: readonly Factor[],
): number {
  return factors.reduce((sum, factor) => sum + points[factor], 0);
}

export function showsNext(show: NextShow, { threat }: NextRow): boolean {
  switch (show) {
    case "all":
      return true;
    case "none":
      return threat.standing === "none";
    case "objective":
      return threat.standing !== "none";
  }
}

export interface ScoredRow extends NextRow {
  score: number;
  /** Its place by score among the threats shown; ties share a place. */
  rank: number;
}

const tie = (a: NextRow, b: NextRow) =>
  b.values.criticality - a.values.criticality ||
  a.name.localeCompare(b.name, "en");

/**
 * The threats to work on, the highest score first or by a column. Ties go to the more
 * critical threat, then by name.
 */
export function rankNext(
  catalog: Catalog,
  factors: readonly Factor[],
  show: NextShow,
  sort: ColumnSort | null,
): ScoredRow[] {
  const rows = nextRows(catalog)
    .filter((row) => showsNext(show, row))
    .map((row) => ({ ...row, score: scoreOf(row, factors), rank: 0 }))
    .toSorted((a, b) => b.score - a.score || tie(a, b));
  rows.forEach((row, i) => {
    const before = rows[i - 1];
    row.rank = before && before.score === row.score ? before.rank : i + 1;
  });
  if (!sort || (sort.key === "score" && sort.descending)) return rows;
  const way = sort.descending ? -1 : 1;
  const factor = FACTORS.find((key) => key === sort.key);
  if (!factor && sort.key !== "name" && sort.key !== "score") return rows;
  return rows.toSorted((a, b) => {
    const chosen = factor
      ? a.values[factor] - b.values[factor]
      : sort.key === "name"
        ? a.name.localeCompare(b.name, "en")
        : a.score - b.score;
    return way * chosen || b.score - a.score || tie(a, b);
  });
}
