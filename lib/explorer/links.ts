import type { Catalog } from "@/lib/explorer/catalog";
import { inEdges, outEdges } from "@/lib/graph/corpus-graph";
import { objectiveRules, ruleCoverage } from "@/lib/opentide/coverage";
import {
  getType,
  mentionedSignal,
  parents,
  signalObjective,
} from "@/lib/opentide/graph";
import { asArray, asRecord, asText } from "@/lib/opentide/json";
import type { ObjectType } from "@/lib/opentide/types";

/**
 * An object's links, read from where they are written: each card names the field that holds
 * the reference (`objective.threats`, `rule.detection_model`, `threat.chaining`), as the
 * ontology map on opentide.org labels its edges.
 */

export type LinkKind =
  /** A UUID written in a field. */
  | "uuid"
  /** An entry of the object's own file. */
  | "nested"
  /** Followed through another object. */
  | "derived"
  /** Through a signal two objectives share: the cover is partial (RFC 0011). */
  | "partial";

export interface LinkCard {
  key: string;
  otherId: string;
  /** `objective.threats` — the field holding the reference. */
  field: string;
  /** The type the field points at. */
  target: ObjectType;
  kind: LinkKind;
  relation?: string;
  description?: string;
}

export interface LinkGroup {
  key: string;
  title: string;
  cards: LinkCard[];
}

/** The `threat.chaining` entries on `source` that point at `target`. */
function chainingEntries(
  catalog: Catalog,
  source: string,
  target: string,
): Array<{ relation: string; description?: string }> {
  const threat = asRecord(catalog.bundle.flatIndex[source]?.["threat"]);
  const written = asArray(threat?.["chaining"])
    .map(asRecord)
    .filter((link) => catalog.graph.resolve(link?.["vector"]) === target)
    .map((link) => ({
      relation: asText(link?.["relation"]) ?? "",
      description: asText(link?.["description"]),
    }));
  if (written.length) return written;
  // In the bundle's chain index, without an entry on this threat.
  return Object.entries(catalog.bundle.chaining[source] ?? {})
    .filter(([, targets]) => targets.includes(target))
    .map(([relation]) => ({ relation }));
}

/** The groups in the order they show, and their titles. */
const GROUP_TITLES = {
  covers: "covers",
  "part-of": "part of",
  "reused-by": "reused by",
  implements: "implements",
  detects: "detects, through its objective",
  "partly-detects": "partly detects, through a shared signal",
  signals: "signals",
  reuses: "reuses signals",
  "detected-by": "detected by",
  "implemented-by": "implemented by",
  "partly-implemented-by": "partly implemented, through a shared signal, by",
  "chains-to": "chains to",
  "chained-from": "chained from",
} as const;

type GroupKey = keyof typeof GROUP_TITLES;

export function linkGroups(catalog: Catalog, id: string): LinkGroup[] {
  const { graph, corpus } = catalog;
  const type = getType(graph, id);
  if (!type) return [];

  const groups = new Map<GroupKey, LinkCard[]>();
  const add = (key: GroupKey, card: Omit<LinkCard, "key">) => {
    const cards = groups.get(key) ?? [];
    groups.set(key, cards);
    const cardKey = `${key}-${card.otherId}-${card.relation ?? ""}`;
    if (!cards.some((c) => c.key === cardKey)) {
      cards.push({ key: cardKey, ...card });
    }
  };
  /** The threats an objective names, for something that detects them through it. */
  const addThreats = (key: GroupKey, objective: string, kind: LinkKind) => {
    for (const threat of parents(graph, objective)) {
      add(key, {
        otherId: threat,
        field: "objective.threats",
        target: "threat",
        kind,
      });
    }
  };

  for (const edge of outEdges(corpus, id)) {
    const otherId = edge.target;
    if (edge.kind === "chaining") {
      for (const entry of chainingEntries(catalog, id, otherId)) {
        add("chains-to", {
          otherId,
          field: "threat.chaining",
          target: "threat",
          kind: "uuid",
          ...entry,
        });
      }
      continue;
    }
    const otherType = getType(graph, otherId);
    if (otherType === "objective") {
      add("detected-by", {
        otherId,
        field: "objective.threats",
        target: "threat",
        kind: "uuid",
      });
    } else if (otherType === "signal") {
      add(edge.reuse ? "reuses" : "signals", {
        otherId,
        field: type === "signal" ? "signal.parent" : signalField(edge.reuse),
        target: "signal",
        kind: edge.reuse || type === "signal" ? "uuid" : "nested",
      });
    } else if (otherType === "rule") {
      // Drawn under a signal, a rule can name the objective and only mention the signal.
      const named = parents(graph, otherId).includes(id);
      add("implemented-by", {
        otherId,
        field: "rule.detection_model",
        target: named ? type : "objective",
        kind: named ? "uuid" : "derived",
      });
    }
  }

  for (const edge of inEdges(corpus, id)) {
    const otherId = edge.source;
    if (edge.kind === "chaining") {
      for (const entry of chainingEntries(catalog, otherId, id)) {
        add("chained-from", {
          otherId,
          field: "threat.chaining",
          target: "threat",
          kind: "uuid",
          ...entry,
        });
      }
      continue;
    }
    if (type === "objective") {
      add("covers", {
        otherId,
        field: "objective.threats",
        target: "threat",
        kind: "uuid",
      });
    } else if (type === "signal") {
      const parentSignal = getType(graph, otherId) === "signal";
      add(edge.reuse ? "reused-by" : "part-of", {
        otherId,
        field: parentSignal ? "signal.parent" : signalField(edge.reuse),
        target: "signal",
        kind: edge.reuse || parentSignal ? "uuid" : "nested",
      });
    }
  }

  if (type === "signal") {
    const objective = signalObjective(graph, id);
    if (objective) addThreats("detects", objective, "derived");
  }

  if (type === "objective") {
    // A rule on this objective is drawn under the signal its text names.
    for (const rule of objectiveRules(graph, id).direct) {
      if (parents(graph, rule).includes(id)) {
        add("implemented-by", {
          otherId: rule,
          field: "rule.detection_model",
          target: "objective",
          kind: "uuid",
        });
      }
    }
    for (const rule of objectiveRules(graph, id).partial) {
      add("partly-implemented-by", {
        otherId: rule,
        field: "objective.signals[].reuse",
        target: "signal",
        kind: "partial",
      });
    }
  }

  if (type === "rule") {
    for (const model of parents(graph, id)) {
      const target = getType(graph, model)!;
      add("implements", {
        otherId: model,
        field: "rule.detection_model",
        target,
        kind: "uuid",
      });
      const signal =
        target === "objective" ? mentionedSignal(graph, id, model) : null;
      if (signal) {
        add("implements", {
          otherId: signal,
          field: "objective.signals[]",
          target: "signal",
          kind: "derived",
        });
      }
    }
    const coverage = ruleCoverage(graph, id);
    if (coverage) {
      addThreats("detects", coverage.objective, "derived");
      const direct = new Set(coverage.threats);
      for (const { objective, threats } of coverage.indirect) {
        for (const threat of threats) {
          if (direct.has(threat)) continue;
          add("partly-detects", {
            otherId: threat,
            field: "objective.threats",
            target: "threat",
            kind: "partial",
            description: `Through the objective “${catalog.summaries.get(objective)?.name ?? objective}”, which uses one of the same signals.`,
          });
        }
      }
    }
  }

  return (Object.keys(GROUP_TITLES) as GroupKey[]).flatMap((key) => {
    const cards = groups.get(key);
    return cards ? [{ key, title: GROUP_TITLES[key], cards }] : [];
  });
}

function signalField(reuse: boolean | undefined): string {
  return reuse ? "objective.signals[].reuse" : "objective.signals[]";
}

export function linkCount(groups: LinkGroup[]): number {
  return groups.reduce((n, group) => n + group.cards.length, 0);
}
