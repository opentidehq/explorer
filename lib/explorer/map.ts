import type { Catalog } from "@/lib/explorer/catalog";
import type { LibraryGroup } from "@/lib/explorer/library";
import { getCausalChain } from "@/lib/graph/corpus-graph";
import type { MapGroup, MapItem } from "@/lib/map/layout";

/** The library's groups as the map places them. */

/** A mark's size by its level, the most pressing first (levels.ts). */
const WEIGHTS = [1.35, 1.25, 1.15, 1, 0.86, 0.74, 0.66];
/** Without a level a mark is as large as a middling one. */
const UNKNOWN = 0.86;

export function mapGroups(
  { corpus }: Catalog,
  groups: readonly LibraryGroup[],
): MapGroup[] {
  return groups.map(({ key, label, rows }) => ({
    key,
    label,
    items: rows.map(({ summary: { uuid }, facts }): MapItem => ({
      id: uuid,
      detection: facts.detection,
      weight:
        facts.criticality === null
          ? UNKNOWN
          : (WEIGHTS[facts.rank] ?? WEIGHTS.at(-1)!),
      links: [
        ...(corpus.outgoing.get(uuid) ?? []).map(({ target }) => target),
        ...(corpus.incoming.get(uuid) ?? []).map(({ source }) => source),
      ],
    })),
  }));
}

export interface MapChain {
  /** The object and all that is linked to it, on the map or not. */
  ids: ReadonlySet<string>;
  links: Array<{ source: string; target: string }>;
}

/** What an object leads to and comes from: its detection, and the threats beside it. */
export function chainOf({ corpus }: Catalog, id: string): MapChain {
  const { nodes, edges } = getCausalChain(corpus, id);
  return {
    ids: nodes,
    links: [...edges].map((edge) => {
      const [source, target] = edge.split("|");
      return { source: source!, target: target! };
    }),
  };
}
