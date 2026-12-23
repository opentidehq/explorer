import { objectiveRules } from "@/lib/opentide/coverage";
import {
  effectiveSignals,
  parents,
  signalObjective,
  type GraphContext,
} from "@/lib/opentide/graph";
import type { BundleObjectSummary, ObjectType } from "@/lib/opentide/types";

export interface ListViewItem {
  id: string;
  name: string;
  type: ObjectType;
}

export interface ListViewObjectiveRow {
  objective: ListViewItem;
  threatIds: string[];
  /** The signals it uses: those it defines and those it reuses. */
  signalIds: string[];
  /** Rules on the objective or a signal it defines. */
  ruleIds: string[];
  /** Rules of other objectives that share a signal with it: partial cover, to be labelled so. */
  partialRuleIds: string[];
}

/** A signal shown on its own: in view while the objective that holds it is not. */
export interface ListViewLooseSignal extends ListViewItem {
  objectiveId: string | null;
}

export interface ListViewModel {
  threats: ListViewItem[];
  objectives: ListViewObjectiveRow[];
  /** Visible signals whose objective is out of view. */
  looseSignals: ListViewLooseSignal[];
  /** Every visible rule, whether or not an objective in view leads to it. */
  rules: ListViewItem[];
}

function sortByName<T extends { name: string }>(items: T[]): T[] {
  return [...items].toSorted((a, b) => a.name.localeCompare(b.name));
}

function toItem(summary: BundleObjectSummary): ListViewItem {
  return { id: summary.uuid, name: summary.name, type: summary.type };
}

function visibleSummaries(
  summaries: BundleObjectSummary[],
  visibleIds: Set<string>,
  type: BundleObjectSummary["type"],
): BundleObjectSummary[] {
  return summaries.filter((s) => s.type === type && visibleIds.has(s.uuid));
}

/**
 * Build the sorted three-column model of the visible objects. Every
 * visible object has a place: rules stand on their own (one may implement a signal whose
 * objective is out of view), and so do signals whose objective is out of view.
 */
export function buildListViewModel(
  ctx: GraphContext,
  summaries: BundleObjectSummary[],
  visibleIds: Set<string>,
): ListViewModel {
  const threats = sortByName(
    visibleSummaries(summaries, visibleIds, "threat").map(toItem),
  );
  const objectiveSummaries = sortByName(
    visibleSummaries(summaries, visibleIds, "objective"),
  );

  const objectives: ListViewObjectiveRow[] = [];
  const nestedSignals = new Set<string>();

  const visible = (ids: readonly string[]) =>
    ids.filter((id) => visibleIds.has(id));

  for (const summary of objectiveSummaries) {
    const threatIds = visible(parents(ctx, summary.uuid));
    const signalIds = visible(
      effectiveSignals(ctx, summary.uuid).map(({ id }) => id),
    );
    const rulesOf = objectiveRules(ctx, summary.uuid);
    const ruleIds = visible(rulesOf.direct);
    const partialRuleIds = visible(rulesOf.partial);

    for (const signalId of signalIds) nestedSignals.add(signalId);

    objectives.push({
      objective: toItem(summary),
      threatIds,
      signalIds,
      ruleIds,
      partialRuleIds,
    });
  }

  const looseSignals = sortByName(
    visibleSummaries(summaries, visibleIds, "signal")
      .filter((s) => !nestedSignals.has(s.uuid))
      .map((s) => ({
        ...toItem(s),
        objectiveId: signalObjective(ctx, s.uuid),
      })),
  );

  const rules = sortByName(
    visibleSummaries(summaries, visibleIds, "rule").map(toItem),
  );

  return { threats, objectives, looseSignals, rules };
}
