import {
  attackOrder,
  previousOf,
  type AttackOrder,
} from "@/lib/graph/attack-order";
import { drawnAs } from "@/lib/graph/around";
import type { ForceCluster } from "@/lib/graph/force";
import type { OverviewPlaces } from "@/lib/graph/overview-layout";
import {
  linksOf,
  ORDER_RELATIONS,
  otherEnd,
  type GraphLink,
  type Relation,
  type RelationGraph,
} from "@/lib/graph/relations";

/** The library as clusters: everything that is linked, however far, stands together. */

export interface OverviewCluster {
  /** The one with the most links first: the cluster goes by its name. */
  ids: readonly string[];
  links: readonly GraphLink[];
}

export interface OverviewModel {
  /** The largest first. */
  clusters: readonly OverviewCluster[];
  /** Objects without a link that is shown, by name. */
  alone: readonly string[];
  /** Links per object. */
  degree: ReadonlyMap<string, number>;
}

export function overviewModel(
  graph: RelationGraph,
  /** The objects shown, by name. */
  ids: readonly string[],
  shows: (relation: Relation) => boolean,
): OverviewModel {
  const wanted = new Set(ids);
  const seen = new Set<string>();
  const degree = new Map<string, number>();
  const clusters: OverviewCluster[] = [];
  const alone: string[] = [];
  const linksAt = (id: string) =>
    linksOf(graph, id).filter(
      (link) => wanted.has(otherEnd(link, id)) && drawnAs(link, shows),
    );
  for (const start of ids) {
    if (seen.has(start)) continue;
    const members = new Set([start]);
    const links = new Set<GraphLink>();
    for (const id of members) {
      seen.add(id);
      const own = linksAt(id);
      degree.set(id, own.length);
      for (const link of own) {
        links.add(link);
        members.add(otherEnd(link, id));
      }
    }
    if (members.size === 1) alone.push(start);
    else {
      clusters.push({
        ids: [...members].toSorted((a, b) => degree.get(b)! - degree.get(a)!),
        links: [...links],
      });
    }
  }
  clusters.sort((a, b) => b.ids.length - a.ids.length);
  return { clusters, alone, degree };
}

/** The room a name takes under its mark, at most two lines of it. */
export interface NameRoom {
  width: number;
  height: number;
}

/** A cluster as the layout takes it. */
export function clusterInput(
  { ids, links }: OverviewCluster,
  roomOf: (id: string) => NameRoom,
): ForceCluster {
  const index = new Map(ids.map((id, i) => [id, i]));
  const rooms = ids.map(roomOf);
  const ordered = links.map(({ relations }) =>
    relations.some((relation) => ORDER_RELATIONS.has(relation)),
  );
  // A link that leads back must not pull its target to the right of its source.
  const order: AttackOrder = attackOrder(
    links.filter((_, i) => ordered[i]),
    (a, b) => index.get(a)! - index.get(b)!,
  );
  const back = new Set(
    order.loops.map(({ source, target }) => `${source}|${target}`),
  );
  const ranks = new Map<string, number>();
  for (const id of order.ids) {
    ranks.set(
      id,
      previousOf(order, id).reduce(
        (rank, from) => Math.max(rank, ranks.get(from)! + 1),
        0,
      ),
    );
  }
  return {
    widths: Float32Array.from(rooms, ({ width }) => width),
    heights: Float32Array.from(rooms, ({ height }) => height),
    ranks: Float32Array.from(ids, (id) => ranks.get(id) ?? 0),
    links: Uint32Array.from(
      links.flatMap(({ source, target }) => [
        index.get(source)!,
        index.get(target)!,
      ]),
    ),
    ordered: Uint8Array.from(links, ({ id }, i) =>
      ordered[i] && !back.has(id) ? 1 : 0,
    ),
  };
}

/** The layout's answer by id: the middle of each mark. */
export function placesById(
  { clusters }: OverviewModel,
  layout: OverviewPlaces,
): Map<string, { x: number; y: number }> {
  const places = new Map<string, { x: number; y: number }>();
  clusters.forEach(({ ids }, c) => {
    const { places: at } = layout.clusters[c]!;
    ids.forEach((id, i) => {
      places.set(id, { x: at[2 * i]!, y: at[2 * i + 1]! });
    });
  });
  return places;
}
