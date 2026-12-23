import type { Catalog } from "@/lib/explorer/catalog";
import { detectionOf } from "@/lib/explorer/detection";
import { killChainSteps } from "@/lib/explorer/facts";
import {
  attackOrder,
  countPaths,
  type AttackOrder,
  type PathCounts,
} from "@/lib/graph/attack-order";
import {
  ORDER_RELATIONS,
  relationGraph,
  type Relation,
} from "@/lib/graph/relations";
import type { GraphView } from "@/lib/explorer/route";

/** The library's attack paths, over the links that are shown. */
export interface LibraryPaths {
  order: AttackOrder;
  counts: PathCounts;
  /** Whether a threat stops an attack: `GraphView.caught` says what does. */
  caught: (id: string) => boolean;
}

export function catches(
  { graph }: Pick<Catalog, "graph">,
  by: GraphView["caught"],
): (id: string) => boolean {
  return by === "rule"
    ? (id) => detectionOf(graph, id) === "rule"
    : (id) => detectionOf(graph, id) !== "none";
}

const orders = new WeakMap<Catalog, Map<string, AttackOrder>>();
const paths = new WeakMap<AttackOrder, Map<string, LibraryPaths>>();

/** The order of the library's attacks: early steps of the kill chain first, then by name. */
function libraryOrder(
  catalog: Catalog,
  relations: readonly Relation[],
): AttackOrder {
  let known = orders.get(catalog);
  if (!known) orders.set(catalog, (known = new Map()));
  const key = relations.join();
  let order = known.get(key);
  if (!order) {
    const steps = new Map(
      killChainSteps(catalog.vocab).map((step, i) => [step, i]),
    );
    const stage = (id: string) =>
      steps.get(catalog.facts.get(id)?.stages[0] ?? "") ?? steps.size;
    const name = (id: string) => catalog.summaries.get(id)?.name ?? id;
    order = attackOrder(
      relationGraph(catalog).links.filter((link) =>
        link.relations.some((relation) => relations.includes(relation)),
      ),
      (a, b) =>
        stage(a) - stage(b) ||
        name(a).localeCompare(name(b)) ||
        (a < b ? -1 : 1),
    );
    known.set(key, order);
  }
  return order;
}

export function libraryPaths(
  catalog: Catalog,
  { hide, caught: by }: Pick<GraphView, "hide" | "caught">,
): LibraryPaths {
  const order = libraryOrder(
    catalog,
    [...ORDER_RELATIONS].filter((relation) => !hide.includes(relation)),
  );
  let known = paths.get(order);
  if (!known) paths.set(order, (known = new Map()));
  let found = known.get(by);
  if (!found) {
    const caught = catches(catalog, by);
    found = { order, counts: countPaths(order, caught), caught };
    known.set(by, found);
  }
  return found;
}

/** The objects that short ids name, in their order; one that names none or two is left out. */
export function resolveShort(
  ids: Iterable<string>,
  short: readonly string[],
): string[] {
  if (!short.length) return [];
  const found = new Map<string, string | null>(short.map((s) => [s, null]));
  const twice = new Set<string>();
  for (const id of ids) {
    const plain = id.toLowerCase().replaceAll("-", "");
    for (const [start, known] of found) {
      if (!plain.startsWith(start)) continue;
      if (known) twice.add(start);
      found.set(start, id);
    }
  }
  return short.flatMap((start) => {
    const id = found.get(start);
    return id && !twice.has(start) ? [id] : [];
  });
}

/** A number of paths as it is worth reading: their exact count stops mattering early. */
export function countLabel(n: number): string {
  if (n < 1e6) return n.toLocaleString("en");
  if (n < 1e9) return `${Math.floor(n / 1e6).toLocaleString("en")} million`;
  return "over a billion";
}
