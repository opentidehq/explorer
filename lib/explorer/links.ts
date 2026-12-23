import type { Catalog } from "@/lib/explorer/catalog";
import { inEdges, outEdges } from "@/lib/graph/corpus-graph";
import { objectiveRules, ruleCoverage } from "@/lib/opentide/coverage";
import {
  effectiveSignals,
  getType,
  mentionedSignal,
  parents,
  signalObjective,
} from "@/lib/opentide/graph";
import { asArray, asRecord, asStrings, asText } from "@/lib/opentide/json";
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

/* The object among its neighbours -------------------------------------------------------- */

/** Where the other threat of a chaining link stands, seen from the one being read. */
export type ChainRole = "before" | "after" | "form" | "variant" | "with";

/**
 * By the relation's last part, for the threat that writes it (`chaining_relations`): what it
 * `precedes` or makes easier (`enabled`) comes after it; it is a form of what it `implements`.
 */
const CHAIN_ROLES = new Map<string, ChainRole>([
  ["precedes", "after"],
  ["preceeds", "after"],
  ["succeeds", "before"],
  ["enabled", "after"],
  ["enabling", "before"],
  ["implements", "form"],
  ["implemented", "variant"],
]);

const OPPOSITE: Record<ChainRole, ChainRole> = {
  before: "after",
  after: "before",
  form: "variant",
  variant: "form",
  with: "with",
};

export function chainRole(
  relation: string | undefined,
  direction: "out" | "in",
): ChainRole {
  const name = relation?.split("::").pop()?.trim().toLowerCase() ?? "";
  // A relation this explorer does not know still links the two.
  const role = CHAIN_ROLES.get(name) ?? "with";
  return direction === "out" ? role : OPPOSITE[role];
}

/** One stretch of the chain an object is part of, in the order it is read. */
export interface ChainStep {
  key: string;
  title: string;
  /** What the title cannot say: that cover is partial, or that there is nothing. */
  note?: string;
  /** Where the links are written: `objective.threats`. */
  fields: string[];
  /** The object being read stands here. */
  self?: boolean;
  partial?: boolean;
  cards: LinkCard[];
}

const PARTIAL_NOTE =
  "Partial: they share a signal with another objective, so they catch only what that signal sees.";

const CHAIN_TITLES: Record<ChainRole, string> = {
  before: "Before it",
  after: "After it",
  form: "A form of",
  variant: "Its forms",
  with: "Goes with",
};

function byName(catalog: Catalog, cards: LinkCard[]): LinkCard[] {
  const name = ({ otherId }: LinkCard) =>
    catalog.summaries.get(otherId)?.name ?? otherId;
  return cards.toSorted((a, b) => name(a).localeCompare(name(b)));
}

/** A link no field writes itself: it follows from the links between. */
const derived = (
  otherId: string,
  field: string,
  target: ObjectType,
): LinkCard => ({
  key: `derived-${otherId}`,
  otherId,
  field,
  target,
  kind: "derived",
});

/**
 * Everything linked to an object as one chain: what comes before it, what it is, what
 * watches for it (threat → objective → signals → rules), what comes after.
 */
export function chainSteps(catalog: Catalog, id: string): ChainStep[] {
  const { graph } = catalog;
  const type = getType(graph, id);
  if (!type) return [];
  const groups = new Map(linkGroups(catalog, id).map((g) => [g.key, g.cards]));
  const of = (...keys: GroupKey[]) => keys.flatMap((k) => groups.get(k) ?? []);
  const ofType = (cards: LinkCard[], wanted: ObjectType) =>
    cards.filter((card) => getType(graph, card.otherId) === wanted);

  const steps: ChainStep[] = [];
  const add = (
    key: string,
    title: string,
    cards: LinkCard[],
    extra: Partial<ChainStep> = {},
  ) => {
    if (!cards.length && !extra.self && !extra.note) return;
    steps.push({
      key,
      title,
      cards,
      fields: [...new Set(cards.map((card) => card.field))],
      ...extra,
    });
  };
  const self = () => add("self", `This ${type}`, [], { self: true });
  /** The rules on these objectives, and those that only share a signal with one. */
  const rulesOf = (objectives: readonly string[]) => {
    const direct = new Set<string>();
    const partial = new Set<string>();
    for (const objective of objectives) {
      const rules = objectiveRules(graph, objective);
      for (const rule of rules.direct) direct.add(rule);
      for (const rule of rules.partial) partial.add(rule);
    }
    return {
      direct: [...direct].map((rule) =>
        derived(rule, "rule.detection_model", "objective"),
      ),
      partial: [...partial]
        .filter((rule) => !direct.has(rule))
        .map((rule): LinkCard => ({
          ...derived(rule, "objective.signals[].reuse", "signal"),
          kind: "partial",
        })),
    };
  };

  if (type === "threat") {
    const roles = new Map<ChainRole, LinkCard[]>();
    const place = (cards: LinkCard[], direction: "out" | "in") => {
      for (const card of cards) {
        const role = chainRole(card.relation, direction);
        const list = roles.get(role) ?? [];
        roles.set(role, list);
        const known = list.find(({ otherId }) => otherId === card.otherId);
        if (!known) list.push({ ...card, key: `${direction}-${card.key}` });
        // Both threats can write the link; one of them may be the one that says why.
        else if (!known.description) known.description = card.description;
      }
    };
    place(of("chains-to"), "out");
    place(of("chained-from"), "in");
    const chained = (role: ChainRole) =>
      add(role, CHAIN_TITLES[role], byName(catalog, roles.get(role) ?? []));

    const objectives = of("detected-by");
    const ids = objectives.map((card) => card.otherId);
    const rules = rulesOf(ids);
    chained("before");
    self();
    add(
      "objectives",
      "Watched by",
      objectives,
      objectives.length ? {} : { note: "Nothing. No objective names it." },
    );
    if (objectives.length) {
      add(
        "signals",
        "Signals to look for",
        [
          ...new Set(
            ids.flatMap((objective) =>
              effectiveSignals(graph, objective).map((signal) => signal.id),
            ),
          ),
        ].map((signal) => derived(signal, "objective.signals[]", "signal")),
      );
      add(
        "rules",
        "Detected by",
        rules.direct,
        rules.direct.length ? {} : { note: "No rule yet." },
      );
    }
    add("partial-rules", "Partly detected by", rules.partial, {
      partial: true,
      note: rules.partial.length ? PARTIAL_NOTE : undefined,
    });
    chained("after");
    chained("form");
    chained("variant");
    chained("with");
    return steps;
  }

  const detects = of("covers", "detects");
  add("threats", detects.length === 1 ? "Threat" : "Threats", detects, {
    note: detects.length ? undefined : "No threat of this library is named.",
  });

  if (type === "objective") {
    self();
    add("signals", "Its signals", of("signals"));
    add("reuses", "Signals it reuses from other objectives", of("reuses"));
    const named = of("implemented-by");
    // A rule on one of its signals implements the objective in part, and is its own.
    const rules = [
      ...named,
      ...rulesOf([id]).direct.filter(
        ({ otherId }) => !named.some((card) => card.otherId === otherId),
      ),
    ];
    add(
      "rules",
      "Rules that implement it",
      rules,
      rules.length ? {} : { note: "None yet." },
    );
    add(
      "partial-rules",
      "Rules that cover part of it",
      of("partly-implemented-by"),
      {
        partial: true,
        note: groups.has("partly-implemented-by") ? PARTIAL_NOTE : undefined,
      },
    );
    return steps;
  }

  if (type === "signal") {
    const owners = of("part-of");
    add("objective", "Part of", ofType(owners, "objective"));
    add("parent", "Parent signal", ofType(owners, "signal"));
    self();
    add("children", "Signals under it", of("signals"));
    const rules = of("implemented-by");
    const named = new Set(rules.map((card) => card.otherId));
    add("rules", "Rules that implement it", rules);
    const objective = signalObjective(graph, id);
    // A rule on the whole objective covers this signal too; one on another signal does not.
    const others = objective
      ? rulesOf([objective]).direct.filter(({ otherId }) => {
          const scope = ruleCoverage(graph, otherId)?.scope;
          return !named.has(otherId) && (!scope || scope === id);
        })
      : [];
    add("objective-rules", "Rules on its whole objective", others);
    if (!rules.length && !others.length) {
      add("no-rules", "Rules", [], { note: "None yet." });
    }
    add("reused-by", "Reused by", of("reused-by"), {
      note: groups.has("reused-by")
        ? "Partial: a rule on this signal covers only this part of them."
        : undefined,
    });
    return steps;
  }

  const models = of("implements");
  add("objective", "Implements", ofType(models, "objective"));
  add("signal", "The signal it looks for", ofType(models, "signal"));
  self();
  add("partial-threats", "Partly detects", of("partly-detects"), {
    partial: true,
    note: groups.has("partly-detects")
      ? "Partial: through a signal another objective shares, not its own."
      : undefined,
  });
  return steps;
}

/** The number of objects around this one, for the tab. */
export function linkedCount(steps: readonly ChainStep[]): number {
  return new Set(steps.flatMap(({ cards }) => cards.map((c) => c.otherId)))
    .size;
}

/** References written on the object that name nothing in this library, with their field. */
export function danglingReferences(
  catalog: Catalog,
  id: string,
): Array<{ field: string; reference: string }> {
  const { graph } = catalog;
  const body = graph.flatIndex[id];
  const type = getType(graph, id);
  const objective = asRecord(body?.["objective"]);
  const written: Array<[string, unknown[]]> =
    type === "threat"
      ? [
          [
            "threat.chaining",
            asArray(asRecord(body?.["threat"])?.["chaining"]).map(
              (link) => asRecord(link)?.["vector"],
            ),
          ],
        ]
      : type === "objective"
        ? [
            ["objective.threats", asStrings(objective?.["threats"])],
            [
              "objective.signals[].reuse",
              asArray(objective?.["signals"]).map(
                (signal) => asRecord(signal)?.["reuse"],
              ),
            ],
          ]
        : type === "rule"
          ? [["rule.detection_model", asStrings(body?.["detection_model"])]]
          : [];
  return written.flatMap(([field, references]) =>
    references.flatMap((reference) => {
      const text = asText(reference);
      return text && !graph.resolve(text) ? [{ field, reference: text }] : [];
    }),
  );
}
