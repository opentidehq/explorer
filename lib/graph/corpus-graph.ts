import {
  createGraphContext,
  effectiveSignals,
  getType,
  mentionedSignal,
  parents,
  type GraphContext,
} from "@/lib/opentide/graph";
import type { ExplorerBundle, ObjectType } from "@/lib/opentide/types";

/**
 * The corpus as a graph: one node per object, detection edges down the ontology
 * (threat → objective → signal → rule) and chaining edges between threats.
 *
 * Plain data with adjacency indexes, so every view can traverse it without loading the
 * WebGL stack; the graph view turns it into a graphology instance (see graph-layout.ts).
 */

export type GraphEdgeKind = "detection" | "chaining" | "vocab";

export interface CorpusEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  kind: GraphEdgeKind;
  /** An objective using a signal another objective defines: cover across it is partial. */
  reuse?: boolean;
}

export interface CorpusNode {
  id: string;
  label: string;
  type: ObjectType;
  size: number;
}

export interface CorpusGraph {
  nodes: CorpusNode[];
  edges: CorpusEdge[];
  nodeById: Map<string, CorpusNode>;
  /** Edges leaving each node. */
  outgoing: Map<string, CorpusEdge[]>;
  /** Edges arriving at each node. */
  incoming: Map<string, CorpusEdge[]>;
}

export const NODE_SIZE: Record<ObjectType, number> = {
  threat: 7,
  objective: 11,
  signal: 7.5,
  rule: 9,
};

/** FNV-1a with a murmur3 finaliser: well-mixed 32 bits per (text, seed). */
function hash32(text: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministic pseudo-random coordinate in [-1, 1] for an id. Each axis hashes with its own
 * seed, so x and y are independent: seeds on a line would start a force layout degenerate.
 */
export function stableCoord(id: string, axis: number): number {
  return (hash32(id, Math.imul(axis + 1, 0x9e3779b9)) / 0xffffffff) * 2 - 1;
}

function shortenRelation(relation: string): string {
  const parts = relation.split("::");
  return parts[parts.length - 1] ?? relation;
}

const EMPTY: CorpusEdge[] = [];

function indexEdges(edges: CorpusEdge[]) {
  const outgoing = new Map<string, CorpusEdge[]>();
  const incoming = new Map<string, CorpusEdge[]>();
  for (const edge of edges) {
    const out = outgoing.get(edge.source);
    if (out) out.push(edge);
    else outgoing.set(edge.source, [edge]);
    const inc = incoming.get(edge.target);
    if (inc) inc.push(edge);
    else incoming.set(edge.target, [edge]);
  }
  return { outgoing, incoming };
}

export function buildCorpusGraph(
  bundle: ExplorerBundle,
  ctx: GraphContext = createGraphContext(bundle),
): CorpusGraph {
  const nodes = new Map<string, CorpusNode>();
  for (const { uuid, name, type } of bundle.summaries) {
    nodes.set(uuid, { id: uuid, label: name, type, size: NODE_SIZE[type] });
  }

  const edges = new Map<string, CorpusEdge>();
  /** One edge per ordered pair: a second relation joins the first one's label. */
  function addEdge(
    source: string,
    target: string,
    label: string,
    kind: GraphEdgeKind,
    reuse = false,
  ) {
    // A reference to an object the corpus does not have is not an object.
    if (source === target || !nodes.has(source) || !nodes.has(target)) return;
    const id = `${source}|${target}`;
    const existing = edges.get(id);
    if (!existing) {
      edges.set(id, {
        id,
        source,
        target,
        label,
        kind,
        ...(reuse ? { reuse } : {}),
      });
    } else if (!existing.label.split(", ").includes(label)) {
      existing.label = `${existing.label}, ${label}`;
    }
  }

  // Detection edges first, so a chaining link that runs parallel to one joins it.
  for (const { uuid, type } of bundle.summaries) {
    if (type === "objective") {
      for (const threat of parents(ctx, uuid)) {
        addEdge(threat, uuid, "objective", "detection");
      }
      for (const { id, reused } of effectiveSignals(ctx, uuid)) {
        addEdge(uuid, id, reused ? "reuses" : "signal", "detection", reused);
      }
    } else if (type === "signal") {
      for (const parent of parents(ctx, uuid)) {
        addEdge(parent, uuid, "signal", "detection");
      }
    } else if (type === "rule") {
      for (const model of parents(ctx, uuid)) {
        const signal =
          getType(ctx, model) === "signal"
            ? model
            : mentionedSignal(ctx, uuid, model);
        addEdge(
          signal ?? model,
          uuid,
          signal ? "rule" : "detects",
          "detection",
        );
      }
    }
  }

  for (const [source, relations] of Object.entries(bundle.chaining)) {
    for (const [relation, targets] of Object.entries(relations)) {
      for (const target of targets) {
        addEdge(source, target, shortenRelation(relation), "chaining");
      }
    }
  }

  const list = [...edges.values()];
  return {
    nodes: [...nodes.values()],
    edges: list,
    nodeById: nodes,
    ...indexEdges(list),
  };
}

export function outEdges(corpus: CorpusGraph, id: string): CorpusEdge[] {
  return corpus.outgoing.get(id) ?? EMPTY;
}

export function inEdges(corpus: CorpusGraph, id: string): CorpusEdge[] {
  return corpus.incoming.get(id) ?? EMPTY;
}

/**
 * Walk detection edges from each start, against (`up`) or along (`down`) their direction. A
 * reuse edge is reached but not crossed: a rule on a signal does not detect the threats of
 * every objective that borrows it (see `ruleCoverage` for that partial cover).
 */
function walkDetection(
  corpus: CorpusGraph,
  starts: Iterable<string>,
  direction: "up" | "down",
  visit: (edge: CorpusEdge, next: string) => void,
): Set<string> {
  const seen = new Set<string>(starts);
  const borders = new Set<string>();
  const queue = [...seen];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const edges =
      direction === "up" ? inEdges(corpus, id) : outEdges(corpus, id);
    for (const edge of edges) {
      if (edge.kind !== "detection") continue;
      const next = direction === "up" ? edge.source : edge.target;
      visit(edge, next);
      if (seen.has(next)) continue;
      if (edge.reuse) {
        borders.add(next);
        continue;
      }
      seen.add(next);
      queue.push(next);
    }
  }
  for (const id of borders) seen.add(id);
  return seen;
}

export function expandVisibleIds(
  corpus: CorpusGraph,
  seedIds: Set<string>,
  mode: "match-only" | "include-neighbors" | "include-chain",
): Set<string> {
  if (mode === "match-only") return new Set(seedIds);

  if (mode === "include-neighbors") {
    const visible = new Set(seedIds);
    for (const id of seedIds) {
      for (const edge of outEdges(corpus, id)) visible.add(edge.target);
      for (const edge of inEdges(corpus, id)) visible.add(edge.source);
    }
    return visible;
  }

  // Chain mode: everything upstream of a match (what it detects), everything downstream
  // (what implements it), then the threats chained to any of those.
  const visible = new Set<string>();
  for (const id of walkDetection(corpus, seedIds, "up", () => {})) {
    visible.add(id);
  }
  for (const id of walkDetection(corpus, seedIds, "down", () => {})) {
    visible.add(id);
  }
  // A snapshot: threats chained in here must not pull in their own chains.
  const chainSeeds = Array.from(visible);
  for (const id of chainSeeds) {
    for (const edge of outEdges(corpus, id)) {
      if (edge.kind === "chaining") visible.add(edge.target);
    }
    for (const edge of inEdges(corpus, id)) {
      if (edge.kind === "chaining") visible.add(edge.source);
    }
  }
  return visible;
}

export interface CausalChainHighlight {
  nodes: Set<string>;
  edges: Set<string>;
}

/** Detection chain (threat→objective→signal→rule) reachable from a node, both directions. */
export function getDetectionChain(
  corpus: CorpusGraph,
  nodeId: string,
): CausalChainHighlight {
  const edges = new Set<string>();
  const collect = (edge: CorpusEdge) => {
    edges.add(edge.id);
  };
  const nodes = new Set<string>([
    ...walkDetection(corpus, [nodeId], "up", collect),
    ...walkDetection(corpus, [nodeId], "down", collect),
  ]);
  return { nodes, edges };
}

/** Threat-to-threat chaining edges directly adjacent to a node (one hop). */
function getThreatChaining(
  corpus: CorpusGraph,
  nodeId: string,
): CausalChainHighlight {
  const nodes = new Set<string>([nodeId]);
  const edges = new Set<string>();

  for (const edge of outEdges(corpus, nodeId)) {
    if (edge.kind !== "chaining") continue;
    edges.add(edge.id);
    nodes.add(edge.target);
  }
  for (const edge of inEdges(corpus, nodeId)) {
    if (edge.kind !== "chaining") continue;
    edges.add(edge.id);
    nodes.add(edge.source);
  }

  return { nodes, edges };
}

/** Union of detection chain and threat chaining highlights. */
export function getCausalChain(
  corpus: CorpusGraph,
  nodeId: string,
): CausalChainHighlight {
  const detection = getDetectionChain(corpus, nodeId);
  const chaining = getThreatChaining(corpus, nodeId);

  return {
    nodes: new Set([...detection.nodes, ...chaining.nodes]),
    edges: new Set([...detection.edges, ...chaining.edges]),
  };
}
