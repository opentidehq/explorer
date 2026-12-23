import type { Catalog } from "@/lib/explorer/catalog";
import { asArray, asRecord, asText } from "@/lib/opentide/json";
import type { ObjectType } from "@/lib/opentide/types";

/**
 * The library's links as the graph reads them: every link points one way, the way an attack
 * runs or the way detection answers it, whichever of the two objects wrote it down.
 */

export const RELATIONS = [
  /** Source happens before target. */
  "precedes",
  /** Source makes target easier. */
  "enables",
  /** Source is a more specific form of target. */
  "form",
  /** The two support each other; the direction says nothing. */
  "with",
  /** Threat → objective → signal → rule. */
  "detected",
  /** An objective → a signal another objective defines: cover through it is partial. */
  "partial",
] as const;
export type Relation = (typeof RELATIONS)[number];

/** The relations that give an attack its direction: its paths follow these. */
export const ORDER_RELATIONS: ReadonlySet<Relation> = new Set([
  "precedes",
  "enables",
]);

export const RELATION_LABELS: Record<Relation, string> = {
  precedes: "Precedes",
  enables: "Enables",
  form: "Is a form of",
  with: "Goes with",
  detected: "Is detected by",
  partial: "Partly detects",
};

/** One link between two objects, with every relation written for it in this direction. */
export interface GraphLink {
  id: string;
  source: string;
  target: string;
  /** In the order of `RELATIONS`: the first one shown decides how it is drawn. */
  relations: readonly Relation[];
}

export interface RelationGraph {
  links: readonly GraphLink[];
  /** Links by either of their ends. */
  of: ReadonlyMap<string, readonly GraphLink[]>;
}

const NONE: readonly never[] = [];

export function linksOf(
  graph: RelationGraph,
  id: string,
): readonly GraphLink[] {
  return graph.of.get(id) ?? NONE;
}

export function otherEnd(link: GraphLink, id: string): string {
  return link.source === id ? link.target : link.source;
}

/**
 * What a chaining relation says, read from the threat that writes it (`chaining_relations`).
 * `turned`: the threat it points at is the source.
 */
const CHAINING = new Map<string, { relation: Relation; turned: boolean }>([
  ["precedes", { relation: "precedes", turned: false }],
  ["preceeds", { relation: "precedes", turned: false }],
  ["succeeds", { relation: "precedes", turned: true }],
  ["enabled", { relation: "enables", turned: false }],
  ["enabling", { relation: "enables", turned: true }],
  ["implements", { relation: "form", turned: false }],
  ["implemented", { relation: "form", turned: true }],
]);

/** What a chaining relation says, by its last part, for the threat that writes it. */
export function readChaining(written: string): {
  relation: Relation;
  turned: boolean;
} {
  const name = written.split("::").pop()?.trim().toLowerCase() ?? "";
  // A relation this explorer does not know still links the two.
  return CHAINING.get(name) ?? { relation: "with", turned: false };
}

export function buildRelationGraph({
  bundle,
  corpus,
}: Pick<Catalog, "bundle" | "corpus">): RelationGraph {
  const links = new Map<string, { link: GraphLink; relations: Relation[] }>();
  const add = (from: string, to: string, relation: Relation) => {
    if (from === to || !corpus.nodeById.has(from) || !corpus.nodeById.has(to)) {
      return;
    }
    // A link without a direction is one link, whichever side writes it.
    const [source, target] =
      relation === "with" && from > to ? [to, from] : [from, to];
    const id = `${source}|${target}`;
    const known = links.get(id);
    if (known) {
      if (!known.relations.includes(relation)) known.relations.push(relation);
      return;
    }
    const relations = [relation];
    links.set(id, { link: { id, source, target, relations }, relations });
  };

  for (const { source, target, kind, reuse } of corpus.edges) {
    if (kind === "detection") {
      add(source, target, reuse ? "partial" : "detected");
    }
  }
  for (const [writer, relations] of Object.entries(bundle.chaining)) {
    for (const [written, targets] of Object.entries(relations)) {
      const { relation, turned } = readChaining(written);
      for (const target of targets) {
        if (turned) add(target, writer, relation);
        else add(writer, target, relation);
      }
    }
  }

  const of = new Map<string, GraphLink[]>();
  const index = (id: string, link: GraphLink) => {
    const list = of.get(id);
    if (list) list.push(link);
    else of.set(id, [link]);
  };
  const list: GraphLink[] = [];
  for (const { link, relations } of links.values()) {
    relations.sort((a, b) => RELATIONS.indexOf(a) - RELATIONS.indexOf(b));
    list.push(link);
    index(link.source, link);
    index(link.target, link);
  }
  return { links: list, of };
}

const graphs = new WeakMap<Catalog, RelationGraph>();

export function relationGraph(catalog: Catalog): RelationGraph {
  let graph = graphs.get(catalog);
  if (!graph) graphs.set(catalog, (graph = buildRelationGraph(catalog)));
  return graph;
}

/* In words ------------------------------------------------------------------------------- */

/**
 * The link as it reads from one of its ends: `Spearphishing Link` **precedes** `Valid
 * Credentials`, which **comes after** it.
 */
export function relationWords(
  relation: Relation,
  direction: "out" | "in",
  types: { source: ObjectType; target: ObjectType },
): string {
  const out = direction === "out";
  switch (relation) {
    case "precedes":
      return out ? "precedes" : "comes after";
    case "enables":
      return out ? "enables" : "is enabled by";
    case "form":
      return out ? "is a form of" : "has the form";
    case "with":
      return "goes with";
    case "partial":
      return out ? "reuses the signal" : "is reused by";
    case "detected":
      if (types.target === "rule") {
        return out ? "is implemented by" : "implements";
      }
      if (types.source === "threat") {
        return out ? "is watched by" : "watches for";
      }
      if (types.source === "signal") {
        return out ? "is the parent signal of" : "is under the signal";
      }
      return out ? "looks for the signal" : "is a signal of";
  }
}

export interface LinkNote {
  /** The threat whose file says so. */
  writer: string;
  /** As it is written: `support::enabled`. */
  written: string;
  description?: string;
}

/** What the two threats' files say about the link between them, in their authors' words. */
export function linkNotes(
  { bundle, graph }: Pick<Catalog, "bundle" | "graph">,
  { source, target }: Pick<GraphLink, "source" | "target">,
): LinkNote[] {
  const notes: LinkNote[] = [];
  for (const [writer, other] of [
    [source, target],
    [target, source],
  ] as const) {
    const threat = asRecord(bundle.flatIndex[writer]?.["threat"]);
    for (const entry of asArray(threat?.["chaining"]).map(asRecord)) {
      if (!entry || graph.resolve(entry["vector"]) !== other) continue;
      const written = asText(entry["relation"]) ?? "";
      const description = asText(entry["description"])?.trim();
      // Both files can say the same words; they read once.
      if (
        notes.some(
          (note) =>
            note.description === description && note.written === written,
        )
      ) {
        continue;
      }
      notes.push({ writer, written, ...(description ? { description } : {}) });
    }
  }
  return notes;
}
