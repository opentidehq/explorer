import { normalizeExplorerBundle } from "@/lib/data/catalog";
import { buildCorpusGraph, type CorpusGraph } from "@/lib/graph/corpus-graph";
import {
  attackCoverage,
  resolveObjectTechniques,
  type AttackCoverage,
} from "@/lib/graph/attack-mapping";
import { enrichBundle } from "@/lib/opentide/enrich-bundle";
import { createGraphContext, type GraphContext } from "@/lib/opentide/graph";
import {
  buildFacts,
  killChainSteps,
  type ObjectFacts,
} from "@/lib/explorer/facts";
import { encodePath } from "@/lib/opentide/safe-href";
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
 * `tokens`, `facts` and `attack` are built when first read, so opening the explorer does not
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
  /** ATT&CK coverage per matrix the library touches, the fullest first. */
  attack: AttackCoverage[];
  /** The corpus's visibility export, when it published one; without it the Visibility view shows only what the signals need. */
  visibility: VisibilityExport | null;
}

function emptyByType<T>(make: () => T): Record<ObjectType, T> {
  return {
    threat: make(),
    objective: make(),
    signal: make(),
    rule: make(),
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
  const attack = once(() => attackCoverage(graph, bundle.summaries, vocab));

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
    get attack() {
      return attack();
    },
    visibility,
  };
}

/** An object's name, or its id where the library has none for it. */
export function nameOf(
  { summaries }: Pick<Catalog, "summaries">,
  id: string,
): string {
  return summaries.get(id)?.name || id;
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
