import {
  attackOrder,
  previousOf,
  type AttackOrder,
} from "@/lib/graph/attack-order";
import { drawnAs } from "@/lib/graph/around";
import type { ForceCluster } from "@/lib/graph/force";
import type { Catalog } from "@/lib/explorer/catalog";
import {
  groupOrder,
  valueLabel,
  NO_VALUE,
} from "@/lib/explorer/coverage-breakdown";
import type { ObjectFacts } from "@/lib/explorer/facts";
import type { GraphGroup } from "@/lib/explorer/route";
import type { OverviewPlaces } from "@/lib/graph/overview-layout";
import {
  linksOf,
  ORDER_RELATIONS,
  otherEnd,
  type GraphLink,
  type Relation,
  type RelationGraph,
} from "@/lib/graph/relations";

/**
 * The library in clusters: the objects with the same tactic, surface or other value, or
 * everything that is linked, however far.
 */

export interface OverviewCluster {
  /** What its objects have in common; null for one that only links hold together. */
  value: { key: string; label: string } | null;
  /** The one with the most links first: a cluster without a value goes by its name. */
  ids: readonly string[];
  /** Every object with the value, those that stand in another cluster too. */
  having: readonly string[];
  /** The links between its own objects. */
  links: readonly GraphLink[];
}

export interface OverviewModel {
  /** In the order of their values, or the largest first. */
  clusters: readonly OverviewCluster[];
  /** Every link that is shown, also from one cluster to another. */
  links: readonly GraphLink[];
  /** Objects that stand nowhere, by name: without a link, where links are what groups. */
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
      const own = [...members].toSorted(
        (a, b) => degree.get(b)! - degree.get(a)!,
      );
      clusters.push({ value: null, ids: own, having: own, links: [...links] });
    }
  }
  clusters.sort((a, b) => b.ids.length - a.ids.length);
  return {
    clusters,
    links: clusters.flatMap(({ links }) => links),
    alone,
    degree,
  };
}

/** A surface down to its second step, `OS::Windows`: the first says too little. */
const surfaceGroup = (path: string) => path.split("::").slice(0, 2).join("::");

/** An object's values, the one it stands under first. */
function valuesFor(
  facts: ObjectFacts | undefined,
  by: Exclude<GraphGroup, "links">,
): readonly string[] {
  switch (by) {
    // The tactic most of its techniques have is the first already.
    case "tactic":
      return facts?.tactics ?? [];
    case "stage":
      return facts?.stages ?? [];
    case "criticality":
      return facts?.criticality ? [facts.criticality] : [];
    case "surface": {
      const counts = new Map<string, number>();
      for (const path of facts?.surfaces ?? []) {
        const group = surfaceGroup(path);
        counts.set(group, (counts.get(group) ?? 0) + 1);
      }
      // Where two have as many, the one its file names first.
      return [...counts]
        .toSorted((a, b) => b[1] - a[1])
        .map(([group]) => group);
    }
  }
}

function put<T>(lists: Map<string, T[]>, value: string, item: T): void {
  const list = lists.get(value);
  if (list) list.push(item);
  else lists.set(value, [item]);
}

/**
 * The library by a value its objects have. Each object is drawn once, so one with several
 * values stands under its first, and `having` tells of the others.
 */
export function groupedOverview(
  catalog: Catalog,
  graph: RelationGraph,
  ids: readonly string[],
  shows: (relation: Relation) => boolean,
  by: Exclude<GraphGroup, "links">,
): OverviewModel {
  const wanted = new Set(ids);
  const degree = new Map(ids.map((id) => [id, 0]));
  const links = graph.links.filter(
    (link) =>
      wanted.has(link.source) &&
      wanted.has(link.target) &&
      drawnAs(link, shows) !== null,
  );
  for (const { source, target } of links) {
    degree.set(source, degree.get(source)! + 1);
    degree.set(target, degree.get(target)! + 1);
  }
  const home = new Map<string, string>();
  const members = new Map<string, string[]>();
  const having = new Map<string, string[]>();
  for (const id of ids) {
    const values = valuesFor(catalog.facts.get(id), by);
    const first = values[0] ?? NO_VALUE;
    home.set(id, first);
    put(members, first, id);
    for (const value of values.length ? values : [NO_VALUE]) {
      put(having, value, id);
    }
  }
  const inside = new Map<string, GraphLink[]>();
  for (const link of links) {
    const value = home.get(link.source)!;
    if (value === home.get(link.target)) put(inside, value, link);
  }
  const order = groupOrder(catalog, by);
  const place = new Map(order?.map((value, i) => [value, i]));
  const placeOf = (value: string) =>
    value === NO_VALUE
      ? Number.POSITIVE_INFINITY
      : (place.get(value) ?? place.size);
  return {
    clusters: [...members]
      .toSorted(([a, own], [b, others]) => {
        const [first, second] = [placeOf(a), placeOf(b)];
        if (first !== second) return first - second;
        return others.length - own.length || a.localeCompare(b, "en");
      })
      .map(([key, own]) => ({
        value: {
          key,
          label:
            by === "surface" && key !== NO_VALUE
              ? key.replaceAll("::", " › ")
              : valueLabel(by, key),
        },
        ids: own.toSorted((a, b) => degree.get(b)! - degree.get(a)!),
        having: having.get(key)!,
        links: inside.get(key) ?? [],
      })),
    links,
    alone: [],
    degree,
  };
}

/** What a cluster goes by: its value, or its most linked object. */
export function clusterName(
  { value, ids }: OverviewCluster,
  nameOf: (id: string) => string,
): string {
  return value ? value.label : `Around ${nameOf(ids[0]!)}`;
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
