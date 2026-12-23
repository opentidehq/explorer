import type { Catalog } from "@/lib/explorer/catalog";
import { dataOfSignals } from "@/lib/explorer/coverage-data";
import { detectingRules } from "@/lib/explorer/detection";
import { threatsOf } from "@/lib/explorer/facts";
import {
  resolveObjectTechniques,
  TACTIC_NAMES,
} from "@/lib/graph/attack-mapping";
import { ruleCoverage } from "@/lib/opentide/coverage";
import { signalObjective } from "@/lib/opentide/graph";
import { telemetryRows, type TelemetryRow } from "@/lib/opentide/visibility";

/**
 * What depends on each log source: if it stops, the rules that use it go blind, and so does
 * what they detect. An objective or a signal that only names it is counted with what needs it,
 * and detects nothing by itself.
 */
export interface SourceImpact {
  row: TelemetryRow;
  /** Rules of the library that use it. */
  rules: string[];
  signals: string[];
  /** Objectives that name it, and those of its rules. */
  objectives: string[];
  /** Techniques its rules look for. */
  techniques: string[];
  /** Threats its rules look for. */
  threats: string[];
  /** Those of the threats whose every rule uses it: nothing would detect them. */
  blind: string[];
  /** Threats its signals and objectives are for, with no rule that uses it. */
  waiting: string[];
}

const distinct = (ids: Iterable<string>) => [...new Set(ids)];

function impactOf(catalog: Catalog, row: TelemetryRow): SourceImpact {
  const { graph, summaries } = catalog;
  const known = (ids: Iterable<string>) =>
    distinct(ids).filter((id) => summaries.has(id));
  const rules = known(row.rules);
  const signals = known(row.signals);
  const covers = rules.flatMap((id) => ruleCoverage(graph, id) ?? []);
  const threats = distinct(covers.flatMap((cover) => cover.threats));
  const uses = new Set(rules);
  const objectives = known([
    ...row.objectives,
    ...covers.map(({ objective }) => objective),
    ...signals.flatMap((id) => signalObjective(graph, id) ?? []),
  ]);
  const detected = new Set(threats);
  return {
    row,
    rules,
    signals,
    objectives,
    techniques: distinct(
      rules.flatMap((id) => resolveObjectTechniques(graph, summaries.get(id)!)),
    ),
    threats,
    blind: threats.filter((id) =>
      detectingRules(graph, id).every((rule) => uses.has(rule)),
    ),
    waiting: distinct(
      known(row.objectives).flatMap((id) => threatsOf(graph, id)),
    ).filter((id) => !detected.has(id)),
  };
}

const impacts = new WeakMap<Catalog, readonly SourceImpact[]>();

/** Whether two names are of one log: they are compared whatever their case. */
const isLog = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The rows of the export, with the logs signals name in it; without an export, only those
 * the signals name. Nothing says of such a log whether the corpus has it.
 */
function sourceRows(catalog: Catalog): TelemetryRow[] {
  if (catalog.visibility) {
    // Of a log no one declared, the export names the objectives alone.
    const signals = [...dataOfSignals(catalog).values()];
    return telemetryRows(catalog.visibility).map((row) =>
      row.status === "named"
        ? {
            ...row,
            signals: signals.flatMap(({ id, sources }) =>
              sources.some(({ name }) => isLog(name, row.name)) ? id : [],
            ),
          }
        : row,
    );
  }
  const rows = new Map<string, TelemetryRow>();
  for (const { id, sources } of dataOfSignals(catalog).values()) {
    const objective = signalObjective(catalog.graph, id);
    for (const { name } of sources) {
      let row = rows.get(name.toLowerCase());
      if (!row) {
        row = {
          key: `:${name}`,
          system: "",
          name,
          status: "named",
          source: null,
          rules: [],
          signals: [],
          objectives: [],
          systemDeclares: false,
        };
        rows.set(name.toLowerCase(), row);
      }
      row.signals.push(id);
      if (objective && !row.objectives.includes(objective)) {
        row.objectives.push(objective);
      }
    }
  }
  return [...rows.values()];
}

/** Every log source and what depends on it. Computed once. */
export function sourceImpacts(catalog: Catalog): readonly SourceImpact[] {
  let all = impacts.get(catalog);
  if (!all) {
    all = sourceRows(catalog).map((row) => impactOf(catalog, row));
    impacts.set(catalog, all);
  }
  return all;
}

export function sourceImpact(
  catalog: Catalog,
  key: string,
): SourceImpact | undefined {
  return sourceImpacts(catalog).find(({ row }) => row.key === key);
}

export function rulesOfSource(catalog: Catalog, key: string): string[] {
  return sourceImpact(catalog, key)?.rules ?? [];
}

export function signalsOfSource(catalog: Catalog, key: string): string[] {
  return sourceImpact(catalog, key)?.signals ?? [];
}

export interface SourceTactics {
  impact: SourceImpact;
  /** Rules and signals that use it, per tactic they serve. */
  cells: ReadonlyMap<string, { rules: number; signals: number }>;
}

const matrices = new WeakMap<
  Catalog,
  { tactics: string[]; rows: SourceTactics[] }
>();

/** Log sources by ATT&CK tactic: what a log is needed for. Only the tactics one serves. */
export function sourceTactics(catalog: Catalog): {
  tactics: string[];
  rows: SourceTactics[];
} {
  let matrix = matrices.get(catalog);
  if (!matrix) {
    const served = new Set<string>();
    const rows = sourceImpacts(catalog).flatMap((impact): SourceTactics[] => {
      const cells = new Map<string, { rules: number; signals: number }>();
      for (const kind of ["rules", "signals"] as const) {
        for (const id of impact[kind]) {
          for (const tactic of catalog.facts.get(id)?.tactics ?? []) {
            served.add(tactic);
            const cell = cells.get(tactic) ?? { rules: 0, signals: 0 };
            cell[kind] += 1;
            cells.set(tactic, cell);
          }
        }
      }
      return cells.size ? [{ impact, cells }] : [];
    });
    matrix = {
      tactics: [
        ...TACTIC_NAMES.filter((tactic) => served.has(tactic)),
        ...[...served].filter((tactic) => !TACTIC_NAMES.includes(tactic)),
      ],
      rows,
    };
    matrices.set(catalog, matrix);
  }
  return matrix;
}
