import { detectingRules, detectionOf } from "@/lib/explorer/detection";
import { LEVELS } from "@/lib/explorer/levels";
import {
  resolveObjectTechniques,
  TACTIC_NAMES,
  techniqueTactics,
} from "@/lib/graph/attack-mapping";
import { getThreatKillchain } from "@/lib/graph/killchain";
import {
  getType,
  parents,
  signalObjective,
  type GraphContext,
} from "@/lib/opentide/graph";
import { asRecord, asStrings, asText } from "@/lib/opentide/json";
import { platformId } from "@/lib/opentide/platforms";
import type { BundleObjectSummary, ExplorerBundle } from "@/lib/opentide/types";
import {
  formatActorFallbackLabel,
  formatVocabDisplayName,
  lookupVocabTerm,
  type VocabIndex,
} from "@/lib/opentide/vocab";
import type { DocumentFacts } from "@/lib/search/engine";

/**
 * What the library is listed, grouped, sorted and filtered by, for every object. A threat
 * states its kill chain step, its surface and its actors; what detects it takes them from it,
 * and the threat takes the platforms of the rules that detect it. So each filter means
 * something on each list: the rules against an actor, the threats a platform detects.
 */
export interface ObjectFacts extends DocumentFacts {
  /** Where it stands among the levels, 0 the most pressing; past the last when it has none. */
  rank: number;
  /** The day it last changed, `2026-06-18`; null when the file does not say. */
  changed: string | null;
}

const LEVEL_BY_NAME = new Map(
  LEVELS.map((level, rank) => [level.toLowerCase(), { level, rank }]),
);

/** The threats an object is about: itself, or those its objective names. */
export function threatsOf(graph: GraphContext, id: string): readonly string[] {
  switch (getType(graph, id)) {
    case "threat":
      return [id];
    case "objective":
      return parents(graph, id);
    case "signal": {
      const objective = signalObjective(graph, id);
      return objective ? parents(graph, objective) : [];
    }
    case "rule":
      return [
        ...new Set(
          parents(graph, id).flatMap((model) => threatsOf(graph, model)),
        ),
      ];
    default:
      return [];
  }
}

/** The kill chain's steps in its order, as the vocabulary lists them. */
export function killChainSteps(vocab: VocabIndex): string[] {
  return [
    ...new Set(Object.values(vocab.killchain ?? {}).map((term) => term.name)),
  ];
}

function byOrder(order: readonly string[]): (a: string, b: string) => number {
  const place = (name: string) => {
    const at = order.indexOf(name);
    return at < 0 ? order.length : at;
  };
  return (a, b) => place(a) - place(b) || a.localeCompare(b);
}

/** Each value once, the most frequent first. */
function byFrequency(
  values: readonly string[],
  order: (a: string, b: string) => number,
): string[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .toSorted((a, b) => b[1] - a[1] || order(a[0], b[0]))
    .map(([value]) => value);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}/;

function changedOn(body: Record<string, unknown> | undefined): string | null {
  const metadata = asRecord(body?.["metadata"]);
  for (const key of ["modified", "created"]) {
    const day = DAY_RE.exec(asText(metadata?.[key]) ?? "")?.[0];
    if (day) return day;
  }
  return null;
}

function levelOf(
  body: Record<string, unknown> | undefined,
): string | undefined {
  return (
    asText(body?.["criticality"]) ??
    asText(asRecord(body?.["objective"])?.["priority"]) ??
    asText(body?.["severity"]) ??
    asText(asRecord(body?.["response"])?.["alert_severity"])
  );
}

function actorName(vocab: VocabIndex, id: string): string {
  const term = lookupVocabTerm(vocab, "actors", id);
  return term
    ? formatVocabDisplayName(term.name)
    : formatActorFallbackLabel(id);
}

/**
 * A surface's path without blank steps: a tree of surfaces is walked down from the empty
 * path, so none can be a surface itself.
 */
function surfacePath(written: string): string[] {
  const path = written.split("::").flatMap((step) => step.trim() || []);
  return path.length ? [path.join("::")] : [];
}

/** The facts of every object, by its id. */
export function buildFacts(
  bundle: ExplorerBundle,
  graph: GraphContext,
  vocab: VocabIndex,
): Map<string, ObjectFacts> {
  const { flatIndex } = bundle;
  const byStep = byOrder(killChainSteps(vocab));
  const byTactic = byOrder(TACTIC_NAMES);
  const summaries = new Map(bundle.summaries.map((s) => [s.uuid, s]));
  const actors = new Map<string, string>();

  const factsOf = (summary: BundleObjectSummary): ObjectFacts => {
    const id = summary.uuid;
    const threats = threatsOf(graph, id);
    const distinct = (read: (threat: string) => string[]) => [
      ...new Set(threats.flatMap(read)),
    ];
    const written = levelOf(flatIndex[id])?.trim();
    const level = written && LEVEL_BY_NAME.get(written.toLowerCase());
    const dated = changedOn(flatIndex[id]);
    // A signal is written in its objective's file and has no dates of its own.
    const owner = dated === null ? signalObjective(graph, id) : null;
    return {
      detection: detectionOf(graph, id),
      stages: distinct((threat) => {
        const step = getThreatKillchain(flatIndex[threat]);
        if (!step) return [];
        return [lookupVocabTerm(vocab, "killchain", step)?.name ?? step];
      }).toSorted(byStep),
      tactics: byFrequency(
        resolveObjectTechniques(graph, summary).flatMap((technique) =>
          techniqueTactics(vocab, technique),
        ),
        byTactic,
      ),
      surfaces: distinct((threat) =>
        asStrings(asRecord(flatIndex[threat]?.["threat"])?.["surface"]).flatMap(
          surfacePath,
        ),
      ),
      criticality: (level ? level.level : written) ?? null,
      rank: level ? level.rank : LEVELS.length + (written ? 0 : 1),
      actors: distinct((threat) =>
        (summaries.get(threat)?.actors ?? []).flatMap((actor) => {
          if (!actor.trim()) return [];
          let name = actors.get(actor);
          if (!name) actors.set(actor, (name = actorName(vocab, actor)));
          return name;
        }),
      ),
      platforms: [
        ...new Set(
          detectingRules(graph, id).flatMap((rule) =>
            (summaries.get(rule)?.platforms ?? []).map(platformId),
          ),
        ),
      ],
      changed: dated ?? (owner ? changedOn(flatIndex[owner]) : null),
    };
  };
  return new Map(bundle.summaries.map((s) => [s.uuid, factsOf(s)]));
}
