import type { Catalog } from "@/lib/explorer/catalog";
import { detectionOf } from "@/lib/explorer/detection";
import { childs, effectiveSignals } from "@/lib/opentide/graph";
import { asRecord, asStrings, asText } from "@/lib/opentide/json";

/**
 * The data detection needs, as signals state it: `data.availability` (is it collected),
 * `data.logsources` (which logs, by name) and `data.requirements` (in words). With a
 * visibility export the names are held against the log sources the corpus declares.
 */

/**
 * - `ready`: the signal says its data is complete, and no log it names is undeclared.
 * - `partial`: partial, or only some of the logs it names are declared.
 * - `missing`: not available, or none of the logs it names is declared.
 * - `unknown`: the signal does not say.
 */
export const DATA_STATES = ["ready", "partial", "missing", "unknown"] as const;
export type DataState = (typeof DATA_STATES)[number];

export interface SignalData {
  id: string;
  /** As the signal writes it: `Complete`, `Not Available`. */
  availability: string | null;
  requirements: string | null;
  /** The logs it names, and whether the corpus declares each; null when it cannot be told. */
  sources: Array<{ name: string; declared: boolean | null }>;
  state: DataState;
}

const STATES_WRITTEN = new Map<string, DataState>([
  ["complete", "ready"],
  ["partial", "partial"],
  ["not available", "missing"],
  ["unavailable", "missing"],
]);

/** The names the corpus declares, in lower case; null when it declares nothing. */
function declaredNames({ visibility }: Catalog): ReadonlySet<string> | null {
  return visibility?.present && visibility.logsources.length
    ? new Set(visibility.logsources.map(({ name }) => name.toLowerCase()))
    : null;
}

/** The worse of what the signal says and what its logs say. */
function stateOf(
  availability: string | null,
  sources: SignalData["sources"],
): DataState {
  const said =
    STATES_WRITTEN.get(availability?.trim().toLowerCase() ?? "") ?? "unknown";
  const told = sources.filter(({ declared }) => declared !== null);
  if (!told.length) return said;
  const declared = told.filter((source) => source.declared).length;
  const logs: DataState =
    declared === told.length ? "ready" : declared ? "partial" : "missing";
  if (said === "unknown") return logs;
  return DATA_STATES.indexOf(logs) > DATA_STATES.indexOf(said) ? logs : said;
}

const signalData = new WeakMap<Catalog, ReadonlyMap<string, SignalData>>();

/** What each signal says of its data, by its id. Computed once. */
export function dataOfSignals(
  catalog: Catalog,
): ReadonlyMap<string, SignalData> {
  let all = signalData.get(catalog);
  if (!all) {
    const declared = declaredNames(catalog);
    all = new Map(
      catalog.byType.signal.map(({ uuid: id }) => {
        const data = asRecord(catalog.bundle.flatIndex[id]?.["data"]);
        const availability = asText(data?.["availability"])?.trim() ?? null;
        const names = new Set(
          asStrings(data?.["logsources"]).flatMap((name) => name.trim() || []),
        );
        const sources = [...names].map((name) => ({
          name,
          declared: declared ? declared.has(name.toLowerCase()) : null,
        }));
        return [
          id,
          {
            id,
            availability,
            requirements: asText(data?.["requirements"])?.trim() ?? null,
            sources,
            state: stateOf(availability, sources),
          },
        ];
      }),
    );
    signalData.set(catalog, all);
  }
  return all;
}

/** Whether any signal says something of its data. */
export function hasSignalData(catalog: Catalog): boolean {
  for (const data of dataOfSignals(catalog).values()) {
    if (data.availability || data.requirements || data.sources.length) {
      return true;
    }
  }
  return false;
}

/** Whether there is a word on logs to show: an export, or what the signals need. */
export function hasVisibility(catalog: Catalog): boolean {
  return catalog.visibility !== null || hasSignalData(catalog);
}

export type DataCounts = Record<DataState, number>;

/** How many of some signals have their data, by state. */
export function dataCounts(
  catalog: Catalog,
  signals: Iterable<string>,
): DataCounts {
  const all = dataOfSignals(catalog);
  const counts: DataCounts = { ready: 0, partial: 0, missing: 0, unknown: 0 };
  for (const id of signals) counts[all.get(id)?.state ?? "unknown"] += 1;
  return counts;
}

/** The signals that would detect a threat: those of every objective that names it. */
export function signalsForThreat(catalog: Catalog, threat: string): string[] {
  return [
    ...new Set(
      childs(catalog.graph, threat).flatMap((objective) =>
        effectiveSignals(catalog.graph, objective).map(({ id }) => id),
      ),
    ),
  ];
}

/** Whether detection could be built for a threat no rule looks for, as far as its data goes. */
export interface ThreatNeed {
  id: string;
  signals: readonly string[];
  /** Its signals by whether they have their data. */
  counts: DataCounts;
  /** The best any of its signals has: one with its data is one to build. Null without a signal. */
  state: DataState | null;
}

const threatNeeds = new WeakMap<Catalog, readonly ThreatNeed[]>();

export function undetectedNeeds(catalog: Catalog): readonly ThreatNeed[] {
  let needs = threatNeeds.get(catalog);
  if (!needs) {
    needs = catalog.byType.threat.flatMap(({ uuid: id }) => {
      if (detectionOf(catalog.graph, id) === "rule") return [];
      const signals = signalsForThreat(catalog, id);
      const counts = dataCounts(catalog, signals);
      return {
        id,
        signals,
        counts,
        state: DATA_STATES.find((state) => counts[state]) ?? null,
      };
    });
    threatNeeds.set(catalog, needs);
  }
  return needs;
}
