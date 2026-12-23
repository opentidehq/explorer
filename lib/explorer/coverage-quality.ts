import type { Catalog } from "@/lib/explorer/catalog";
import {
  DATA_STATES,
  dataCounts,
  dataOfSignals,
  hasSignalData,
  type DataCounts,
  type DataState,
} from "@/lib/explorer/coverage-data";
import { coverageModel } from "@/lib/explorer/coverage-models";
import {
  libraryPlatforms,
  objectivesWithoutRule,
  rulePlatforms,
  ruleStatuses,
  rulesNotInProduction,
  rulesWithoutThreat,
  signalsWithoutRule,
} from "@/lib/explorer/coverage-standing";
import { ATTACK_MATRIX_KINDS } from "@/lib/graph/attack-mapping";
import { effectiveSignals, signalObjective } from "@/lib/opentide/graph";

/** What to look at in the detections the library has. Each question has its exact list. */

export const CHECKS = [
  "objectives-without-rule",
  "signals-without-rule",
  "rules-without-threat",
  "rules-not-in-production",
  "single-rule-techniques",
  "single-platform-rules",
  "objectives-short-of-data",
  "rules-by-age",
] as const;
export type CheckName = (typeof CHECKS)[number];

export interface CheckRow {
  /** An object's id, or a technique's. */
  id: string;
  /** What it rests on: the one rule, the one platform, the day. */
  detail:
    | { kind: "rule"; id: string }
    | { kind: "platform"; name: string }
    /** `partial`: a shared signal covers part of it already. */
    | { kind: "data"; counts: DataCounts; partial?: boolean }
    /** Whether a signal has its data, and the objective it is written in. */
    | { kind: "signal"; state: DataState; objective: string | null }
    /** Each platform it is for, with the status there. */
    | {
        kind: "status";
        platforms: Array<{ name: string; status: string | null }>;
      }
    | { kind: "day"; day: string | null }
    | null;
}

export interface CheckResult {
  name: CheckName;
  /** What the rows are. */
  of: "objective" | "signal" | "rule" | "technique";
  rows: CheckRow[];
  /** How many there are to look at, the rows among them. */
  total: number;
}

/** How much of its data some signals have, from 0 to 1. */
function dataShare({ ready, partial, missing, unknown }: DataCounts): number {
  const total = ready + partial + missing + unknown;
  return total ? (ready + partial / 2) / total : 0;
}

/** Objectives no rule meets, those that have their data first: a rule can be written for them. */
function withoutRule(catalog: Catalog): CheckRow[] {
  const { ids, partial } = objectivesWithoutRule(catalog);
  return ids
    .map((id) => {
      const signals = effectiveSignals(catalog.graph, id);
      const counts = dataCounts(
        catalog,
        signals.map((signal) => signal.id),
      );
      return {
        id,
        detail: { kind: "data" as const, counts, partial: partial.has(id) },
      };
    })
    .toSorted(
      (a, b) => dataShare(b.detail.counts) - dataShare(a.detail.counts),
    );
}

/** Signals no rule implements, those that have their data first. */
function unimplemented(catalog: Catalog): CheckRow[] {
  const data = dataOfSignals(catalog);
  return signalsWithoutRule(catalog)
    .map((id) => ({
      id,
      detail: {
        kind: "signal" as const,
        state: data.get(id)?.state ?? "unknown",
        objective: signalObjective(catalog.graph, id),
      },
    }))
    .toSorted(
      (a, b) =>
        DATA_STATES.indexOf(a.detail.state) -
        DATA_STATES.indexOf(b.detail.state),
    );
}

const plain = (id: string): CheckRow => ({ id, detail: null });

/** Techniques that exactly one rule looks for, among those a rule looks for. */
function singleRuleTechniques(catalog: Catalog): CheckResult {
  const rows: CheckRow[] = [];
  let total = 0;
  for (const kind of ATTACK_MATRIX_KINDS) {
    for (const [id, technique] of coverageModel(catalog, kind).techniqueById) {
      const rules = technique.objects.filter(({ role }) => role === "rule");
      if (!rules.length) continue;
      total += 1;
      if (rules.length === 1) {
        rows.push({ id, detail: { kind: "rule", id: rules[0]!.id } });
      }
    }
  }
  return {
    name: "single-rule-techniques",
    of: "technique",
    rows: rows.toSorted((a, b) => (a.id < b.id ? -1 : 1)),
    total,
  };
}

/** Objectives with a signal whose data is not complete, those that miss the most first. */
function shortOfData(catalog: Catalog): CheckResult {
  const objectives = catalog.byType.objective;
  const rows = objectives.flatMap(({ uuid }) => {
    const signals = effectiveSignals(catalog.graph, uuid);
    const counts = dataCounts(
      catalog,
      signals.map(({ id }) => id),
    );
    return counts.partial || counts.missing
      ? { id: uuid, detail: { kind: "data" as const, counts } }
      : [];
  });
  return {
    name: "objectives-short-of-data",
    of: "objective",
    rows: rows.toSorted(
      (a, b) => dataShare(a.detail.counts) - dataShare(b.detail.counts),
    ),
    total: objectives.length,
  };
}

function find(catalog: Catalog, name: CheckName): CheckResult | null {
  const { objective, signal, rule } = catalog.byType;
  switch (name) {
    case "objectives-without-rule":
      return {
        name,
        of: "objective",
        rows: withoutRule(catalog),
        total: objective.length,
      };
    case "signals-without-rule":
      return {
        name,
        of: "signal",
        rows: unimplemented(catalog),
        total: signal.length,
      };
    case "rules-without-threat":
      return {
        name,
        of: "rule",
        rows: rulesWithoutThreat(catalog).map(plain),
        total: rule.length,
      };
    case "rules-not-in-production":
      return {
        name,
        of: "rule",
        rows: rulesNotInProduction(catalog).map((id) => ({
          id,
          detail: { kind: "status", platforms: ruleStatuses(catalog, id) },
        })),
        total: rule.length,
      };
    case "single-rule-techniques":
      return singleRuleTechniques(catalog);
    case "single-platform-rules": {
      // With one platform in the library, every rule is on it: nothing to ask.
      if (libraryPlatforms(catalog).length < 2) return null;
      return {
        name,
        of: "rule",
        rows: rule.flatMap(({ uuid }) => {
          const platforms = rulePlatforms(catalog, uuid);
          return platforms.length === 1
            ? {
                id: uuid,
                detail: { kind: "platform" as const, name: platforms[0]! },
              }
            : [];
        }),
        total: rule.length,
      };
    }
    case "objectives-short-of-data":
      return hasSignalData(catalog) ? shortOfData(catalog) : null;
    case "rules-by-age": {
      const dayOf = (id: string) => catalog.facts.get(id)?.changed ?? null;
      if (!rule.some(({ uuid }) => dayOf(uuid))) return null;
      return {
        name,
        of: "rule",
        // One without a date comes first: nobody can say how old it is.
        rows: rule
          .map(({ uuid }) => ({
            id: uuid,
            detail: { kind: "day" as const, day: dayOf(uuid) },
          }))
          .toSorted((a, b) =>
            (a.detail.day ?? "").localeCompare(b.detail.day ?? ""),
          ),
        total: rule.length,
      };
    }
  }
}

const results = new WeakMap<Catalog, readonly CheckResult[]>();

/** Every question the library's data can answer. Computed once. */
export function coverageChecks(catalog: Catalog): readonly CheckResult[] {
  let all = results.get(catalog);
  if (!all) {
    all = CHECKS.flatMap((name) => find(catalog, name) ?? []);
    results.set(catalog, all);
  }
  return all;
}
