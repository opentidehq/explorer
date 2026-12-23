import { normalizeExplorerBundle } from "@/lib/data/catalog";
import { buildCorpusGraph, type CorpusGraph } from "@/lib/graph/corpus-graph";
import {
  attackCoverage,
  resolveObjectTechniques,
  type AttackCoverage,
} from "@/lib/graph/attack-mapping";
import { getThreatKillchain } from "@/lib/graph/killchain";
import { threatsWithRules } from "@/lib/opentide/coverage";
import { enrichBundle } from "@/lib/opentide/enrich-bundle";
import {
  createGraphContext,
  childs,
  type GraphContext,
} from "@/lib/opentide/graph";
import {
  buildFacts,
  killChainSteps,
  type ObjectFacts,
} from "@/lib/explorer/facts";
import { encodePath } from "@/lib/opentide/safe-href";
import { platformId, platformLabel } from "@/lib/opentide/platforms";
import {
  OBJECT_TYPES,
  type BundleObjectSummary,
  type ExplorerBundle,
  type ObjectType,
  type RawExplorerBundle,
} from "@/lib/opentide/types";
import {
  formatVocabDisplayName,
  lookupVocabTerm,
  type VocabIndex,
} from "@/lib/opentide/vocab";
import type { VisibilityExport } from "@/lib/opentide/visibility";
import {
  buildSearchDocuments,
  createSearchIndex,
  type SearchIndex,
} from "@/lib/search/engine";
import {
  buildTokenVocabulary,
  enrichTokenVocabulary,
  type TokenVocabulary,
} from "@/lib/search/token-catalog";

/**
 * Everything the explorer derives once from the bundle and vocabulary. `corpus`, `search`,
 * `tokens`, `facts` and `overview` are built when first read, so opening the explorer does not
 * wait for all of them.
 */
export interface Catalog {
  bundle: ExplorerBundle;
  vocab: VocabIndex;
  graph: GraphContext;
  corpus: CorpusGraph;
  search: SearchIndex;
  tokens: TokenVocabulary;
  summaries: Map<string, BundleObjectSummary>;
  /** What each object is listed, grouped and filtered by. */
  facts: ReadonlyMap<string, ObjectFacts>;
  /** Summaries per type, by name. */
  byType: Record<ObjectType, BundleObjectSummary[]>;
  overview: CatalogOverview;
  /** The corpus's visibility export, when it published one; without it the Visibility view shows only what the signals need. */
  visibility: VisibilityExport | null;
}

export interface CatalogOverview {
  counts: Record<ObjectType, number>;
  /** Threats an objective names. */
  coveredThreats: number;
  /** Threats with a rule on an objective that names them; partial cover does not count. */
  threatsWithRules: number;
  /** ATT&CK coverage per matrix the library touches, the fullest first. */
  attack: AttackCoverage[];
  /** Platforms rules deploy to: `name` is the identifier, `label` the product. */
  platforms: Array<{
    name: string;
    label: string;
    rules: number;
    production: number;
  }>;
  killchain: Array<{ stage: string; count: number }>;
  chainingLinks: number;
  mostChained: Array<{ id: string; name: string; degree: number }>;
}

function emptyByType<T>(make: () => T): Record<ObjectType, T> {
  return {
    threat: make(),
    objective: make(),
    signal: make(),
    rule: make(),
  };
}

function buildOverview(
  bundle: ExplorerBundle,
  graph: GraphContext,
  corpus: CorpusGraph,
  vocab: VocabIndex,
  byType: Record<ObjectType, BundleObjectSummary[]>,
): CatalogOverview {
  const counts = emptyByType(() => 0);
  for (const type of OBJECT_TYPES) counts[type] = byType[type].length;

  let coveredThreats = 0;
  const killchain = new Map<string, number>();
  for (const threat of byType.threat) {
    if (childs(graph, threat.uuid).length) coveredThreats += 1;
    const stage = getThreatKillchain(bundle.flatIndex[threat.uuid]);
    if (stage) killchain.set(stage, (killchain.get(stage) ?? 0) + 1);
  }

  const platforms = new Map<string, { rules: number; production: number }>();
  for (const deployments of Object.values(
    bundle.stagingIndex?.deployments ?? {},
  )) {
    for (const [name, status] of Object.entries(deployments)) {
      const platform = platformId(name);
      const entry = platforms.get(platform) ?? { rules: 0, production: 0 };
      entry.rules += 1;
      if (status.toUpperCase() === "PRODUCTION") entry.production += 1;
      platforms.set(platform, entry);
    }
  }

  let chainingLinks = 0;
  const degree = new Map<string, number>();
  for (const edge of corpus.edges) {
    if (edge.kind !== "chaining") continue;
    chainingLinks += 1;
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  return {
    counts,
    coveredThreats,
    threatsWithRules: threatsWithRules(graph).size,
    attack: attackCoverage(graph, bundle.summaries, vocab),
    platforms: [...platforms.entries()]
      .map(([name, value]) => ({ name, label: platformLabel(name), ...value }))
      .toSorted((a, b) => b.rules - a.rules || a.name.localeCompare(b.name)),
    killchain: [...killchain.entries()]
      .map(([stage, count]) => ({ stage, count }))
      .toSorted((a, b) => b.count - a.count || a.stage.localeCompare(b.stage)),
    chainingLinks,
    mostChained: [...degree.entries()]
      .map(([id, value]) => ({
        id,
        name: corpus.nodeById.get(id)?.label ?? id,
        degree: value,
      }))
      .toSorted((a, b) => b.degree - a.degree || a.name.localeCompare(b.name))
      .slice(0, 5),
  };
}

/** What `make` returns, made at the first call. */
function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
}

export function buildCatalog(
  raw: RawExplorerBundle | ExplorerBundle,
  vocab: VocabIndex,
  visibility: VisibilityExport | null = null,
): Catalog {
  const bundle = enrichBundle(normalizeExplorerBundle(raw));
  const graph = createGraphContext(bundle);

  const byType = emptyByType<BundleObjectSummary[]>(() => []);
  for (const summary of bundle.summaries) byType[summary.type].push(summary);
  for (const type of OBJECT_TYPES) {
    byType[type].sort((a, b) => a.name.localeCompare(b.name));
  }

  const corpus = once(() => buildCorpusGraph(bundle, graph));
  const facts = once(() => buildFacts(bundle, graph, vocab));
  const search = once(() =>
    createSearchIndex(
      buildSearchDocuments(bundle, {
        techniquesOf: (summary) => resolveObjectTechniques(graph, summary),
        factsOf: (summary) => facts().get(summary.uuid),
        actorNames: (actor) => {
          const term = lookupVocabTerm(vocab, "actors", actor);
          return term
            ? [formatVocabDisplayName(term.name), ...(term.aliases ?? [])]
            : [];
        },
      }),
    ),
  );
  const tokens = once(() =>
    enrichTokenVocabulary(
      buildTokenVocabulary(
        bundle,
        [...facts().values()],
        killChainSteps(vocab),
      ),
      vocab,
    ),
  );
  const overview = once(() =>
    buildOverview(bundle, graph, corpus(), vocab, byType),
  );

  return {
    bundle,
    vocab,
    graph,
    get corpus() {
      return corpus();
    },
    get search() {
      return search();
    },
    get tokens() {
      return tokens();
    },
    get facts() {
      return facts();
    },
    summaries: new Map(bundle.summaries.map((s) => [s.uuid, s])),
    byType,
    get overview() {
      return overview();
    },
    visibility,
  };
}

/** ATT&CK technique display name from the vocabulary, or the id. */
export function techniqueName(vocab: VocabIndex, id: string): string {
  const term = lookupVocabTerm(vocab, "att&ck", id);
  return term ? formatVocabDisplayName(term.name) : id;
}

/** The technique's page. The id is the corpus's text, so it is encoded, not trusted. */
export function techniqueUrl(id: string): string {
  const path = encodePath(id.replaceAll(".", "/"));
  return `https://attack.mitre.org/techniques/${path}/`;
}
