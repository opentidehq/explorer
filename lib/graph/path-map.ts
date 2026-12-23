import {
  after,
  before,
  nextOf,
  previousOf,
  type AttackOrder,
  type Step,
} from "@/lib/graph/attack-order";

/**
 * Which threats of a set of paths to draw and in which column: those nearest to the threat
 * asked about, as many as can still be read. What is not drawn is counted all the same.
 */

export interface PathMap {
  /** Column per threat: 0 is the one asked about, what leads to it is below zero. */
  columns: ReadonlyMap<string, number>;
  steps: readonly Step[];
  /** Links that lead back, closing a circle. */
  loops: readonly Step[];
  /** Threats of the paths that are left out. */
  left: number;
}

/** Steps from a threat along `lists`, the fewest there are. */
function distances(
  lists: (id: string) => readonly string[],
  from: string,
): Map<string, number> {
  const steps = new Map([[from, 0]]);
  for (const [id, n] of steps) {
    for (const to of lists(id)) if (!steps.has(to)) steps.set(to, n + 1);
  }
  return steps;
}

/** The nearest first, and all that are as near as the last one that fits. */
function nearest(
  far: ReadonlyMap<string, number>,
  most: number,
  always: Iterable<string>,
): Set<string> {
  const chosen = new Set(always);
  const rounds = new Map<number, string[]>();
  for (const [id, n] of far) {
    const round = rounds.get(n);
    if (round) round.push(id);
    else rounds.set(n, [id]);
  }
  for (const n of [...rounds.keys()].toSorted((a, b) => a - b)) {
    const round = rounds.get(n)!;
    // At least what is one step away, however much that is.
    if (n > 1 && chosen.size + round.length > most) break;
    for (const id of round) chosen.add(id);
  }
  return chosen;
}

/**
 * @param order The paths, as `pathsThrough` or `pathsBetween` give them.
 * @param at The threat they go through, or the one they start from.
 * @param to The one they lead to, when they are those between two.
 * @param always Drawn however far: the steps of a path that is followed.
 */
export function pathMap(
  order: AttackOrder,
  at: string,
  to: string | null,
  most: number,
  always: readonly string[] = [],
): PathMap {
  const ahead = distances((id) => nextOf(order, id), at);
  const far = new Map(ahead);
  if (to === null) {
    for (const [id, n] of distances((from) => previousOf(order, from), at)) {
      far.set(id, n);
    }
  } else {
    const back = distances((id) => previousOf(order, id), to);
    // By how long a way round it is.
    const least = back.get(at) ?? 0;
    for (const [id, n] of ahead) far.set(id, n + back.get(id)! - least);
  }
  const known = new Set(order.ids);
  const chosen = nearest(far, most, [
    at,
    ...(to === null ? [] : [to]),
    ...always.filter((step) => known.has(step)),
  ]);

  // As far out as the longest way that is drawn, so that every step runs to the right.
  const columns = new Map([[at, 0]]);
  const late = after(order, at);
  const early = before(order, at);
  for (const id of order.ids) {
    if (!late.has(id) || !chosen.has(id)) continue;
    const from = previousOf(order, id).flatMap((p) => columns.get(p) ?? []);
    columns.set(id, Math.max(0, ...from) + 1);
  }
  for (const id of order.ids.toReversed()) {
    if (!early.has(id) || !chosen.has(id)) continue;
    const from = nextOf(order, id).flatMap((n) => columns.get(n) ?? []);
    columns.set(id, Math.min(0, ...from) - 1);
  }
  const steps: Step[] = [];
  for (const source of columns.keys()) {
    for (const target of nextOf(order, source)) {
      if (columns.has(target)) steps.push({ source, target });
    }
  }
  return {
    columns,
    steps,
    loops: order.loops.filter(
      ({ source, target }) => columns.has(source) && columns.has(target),
    ),
    left: order.ids.length - columns.size,
  };
}
