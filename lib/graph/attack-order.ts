/**
 * The order of an attack: which threats lead to which, and the paths through them.
 *
 * Authors write circles (gathering data gives credentials, credentials gather more data), so
 * the links are first put in an order without them: a walk from the threats nothing leads to
 * drops the links that lead back to a threat it is already past. Those are kept apart as
 * `loops`; each one closes a circle, since there is always a way from its target to its
 * source. Every count and every path here follows the links that are left, so no path meets
 * the same threat twice and nothing here can run without end.
 */

export interface Step {
  source: string;
  target: string;
}

export interface AttackOrder {
  /** Each threat after all that lead to it. */
  readonly ids: readonly string[];
  readonly next: ReadonlyMap<string, readonly string[]>;
  readonly previous: ReadonlyMap<string, readonly string[]>;
  readonly loops: readonly Step[];
}

const NONE: readonly string[] = [];

export function nextOf(order: AttackOrder, id: string): readonly string[] {
  return order.next.get(id) ?? NONE;
}

export function previousOf(order: AttackOrder, id: string): readonly string[] {
  return order.previous.get(id) ?? NONE;
}

function append(lists: Map<string, string[]>, from: string, to: string): void {
  const list = lists.get(from);
  if (list) list.push(to);
  else lists.set(from, [to]);
}

/**
 * @param compare Where to start, and which way to go first: it decides which link of a circle
 * is the one that leads back.
 */
export function attackOrder(
  steps: Iterable<Step>,
  compare: (a: string, b: string) => number,
): AttackOrder {
  const wanted = new Map<string, Set<string>>();
  const reached = new Set<string>();
  for (const { source, target } of steps) {
    if (source === target) continue;
    const targets = wanted.get(source);
    if (targets) targets.add(target);
    else wanted.set(source, new Set([target]));
    reached.add(target);
  }
  const all = [...new Set([...wanted.keys(), ...reached])].toSorted(compare);
  const following = (id: string) =>
    [...(wanted.get(id) ?? [])].toSorted(compare);

  const next = new Map<string, string[]>();
  const previous = new Map<string, string[]>();
  const loops: Step[] = [];
  const done: string[] = [];
  const state = new Map<string, "open" | "done">();
  // Not recursive: a chain can be longer than the browser's call stack.
  const stack: Array<{ id: string; left: string[] }> = [];
  const enter = (id: string) => {
    state.set(id, "open");
    stack.push({ id, left: following(id).toReversed() });
  };
  for (const start of [
    ...all.filter((id) => !reached.has(id)),
    // What is left are circles that nothing leads into.
    ...all.filter((id) => reached.has(id)),
  ]) {
    if (state.has(start)) continue;
    enter(start);
    while (stack.length) {
      const { id, left } = stack.at(-1)!;
      const to = left.pop();
      if (to === undefined) {
        state.set(id, "done");
        done.push(id);
        stack.pop();
      } else if (state.get(to) === "open") {
        loops.push({ source: id, target: to });
      } else {
        append(next, id, to);
        append(previous, to, id);
        if (!state.has(to)) enter(to);
      }
    }
  }
  return { ids: done.toReversed(), next, previous, loops };
}

/** Everything on a way from (`next`) or to (`previous`) a threat, without itself. */
function reach(
  lists: ReadonlyMap<string, readonly string[]>,
  id: string,
): Set<string> {
  const seen = new Set([id]);
  for (const at of seen) {
    for (const to of lists.get(at) ?? NONE) seen.add(to);
  }
  seen.delete(id);
  return seen;
}

export function before(order: AttackOrder, id: string): Set<string> {
  return reach(order.previous, id);
}

export function after(order: AttackOrder, id: string): Set<string> {
  return reach(order.next, id);
}

/** The order with only the steps `keep` agrees to, and the threats those join. */
function narrowed(
  order: AttackOrder,
  ids: ReadonlySet<string>,
  keep: (step: Step) => boolean,
): AttackOrder {
  const next = new Map<string, string[]>();
  const previous = new Map<string, string[]>();
  for (const source of ids) {
    for (const target of nextOf(order, source)) {
      if (!ids.has(target) || !keep({ source, target })) continue;
      append(next, source, target);
      append(previous, target, source);
    }
  }
  return {
    ids: order.ids.filter((id) => ids.has(id)),
    next,
    previous,
    loops: order.loops.filter(
      ({ source, target }) => ids.has(source) && ids.has(target),
    ),
  };
}

/** Every path that goes through a threat, and nothing that goes around it. */
export function pathsThrough(order: AttackOrder, id: string): AttackOrder {
  const early = before(order, id);
  const late = after(order, id);
  return narrowed(
    order,
    new Set([...early, id, ...late]),
    ({ source, target }) => !(early.has(source) && late.has(target)),
  );
}

/** Every path from one threat to another; null when none leads there. */
export function pathsBetween(
  order: AttackOrder,
  from: string,
  to: string,
): AttackOrder | null {
  const late = after(order, from);
  if (!late.has(to)) return null;
  const early = before(order, to);
  return narrowed(
    order,
    new Set([from, ...[...late].filter((id) => early.has(id)), to]),
    () => true,
  );
}

/** The circle a loop closes: from its target the shortest way round to its source. */
export function circleOf(order: AttackOrder, loop: Step): string[] {
  const from = new Map<string, string | null>([[loop.target, null]]);
  for (const [id] of from) {
    if (id === loop.source) break;
    for (const to of nextOf(order, id)) if (!from.has(to)) from.set(to, id);
  }
  const circle: string[] = [];
  let at: string | null | undefined = loop.source;
  while (at) {
    circle.push(at);
    at = from.get(at);
  }
  return circle.toReversed();
}

/* Counting ------------------------------------------------------------------------------- */

/**
 * A path runs from a threat nothing leads to, to one that leads nowhere. `open` ones meet no
 * threat that is caught on their way.
 */
export interface PathCounts {
  total: number;
  open: number;
  /** Paths through a threat. */
  through: (id: string) => number;
  /** Open paths through a threat: what a rule for it would catch that nothing does now. */
  openThrough: (id: string) => number;
  /** Paths that are caught at a threat and not before it. */
  firstCaughtAt: (id: string) => number;
  /** Whether a step is part of a path nothing catches. */
  isOpen: (step: Step) => boolean;
  /** Whether a path that nothing has caught so far is caught by this step. */
  isCatch: (step: Step) => boolean;
}

/** The number of ways to each threat from a start, or from each to an end. */
function ways(
  ids: readonly string[],
  lists: ReadonlyMap<string, readonly string[]>,
  skip?: (id: string) => boolean,
): Map<string, number> {
  const count = new Map<string, number>();
  for (const id of ids) {
    const from = lists.get(id) ?? NONE;
    let n = 0;
    if (!skip?.(id)) {
      n = from.length ? from.reduce((sum, at) => sum + count.get(at)!, 0) : 1;
    }
    count.set(id, n);
  }
  return count;
}

/** Ways to a threat times ways on from it. Neither is asked for where the other has none. */
function waysAt(
  to: ReadonlyMap<string, number>,
  from: ReadonlyMap<string, number>,
  source: string,
  target = source,
): number {
  const there = to.get(source) ?? 0;
  const onward = from.get(target) ?? 0;
  return there && onward ? there * onward : 0;
}

export function countPaths(
  order: AttackOrder,
  caught: (id: string) => boolean,
): PathCounts {
  const backwards = order.ids.toReversed();
  const to = ways(order.ids, order.previous);
  const from = ways(backwards, order.next);
  const openTo = ways(order.ids, order.previous, caught);
  const openFrom = ways(backwards, order.next, caught);
  const sum = (counts: Map<string, number>) =>
    order.ids.reduce(
      (n, id) => (previousOf(order, id).length ? n : n + counts.get(id)!),
      0,
    );
  return {
    total: sum(from),
    open: sum(openFrom),
    through: (id) => waysAt(to, from, id),
    openThrough: (id) => waysAt(openTo, openFrom, id),
    firstCaughtAt(id) {
      if (!caught(id)) return 0;
      const early = previousOf(order, id);
      const uncaught = early.reduce((n, at) => n + openTo.get(at)!, 0);
      const there = early.length ? uncaught : 1;
      return there && there * from.get(id)!;
    },
    isOpen: ({ source, target }) =>
      waysAt(openTo, openFrom, source, target) > 0,
    isCatch: ({ source, target }) => caught(target) && openTo.get(source)! > 0,
  };
}

export interface Place {
  id: string;
  /** Open paths a rule here would catch, those of the places before it taken off. */
  adds: number;
  /** Open paths that these places leave, this one included. */
  leaves: number;
}

/**
 * Where rules would catch most: the threat most open paths go through, then the one most of
 * what is left goes through, and so on.
 */
export function bestPlaces(
  order: AttackOrder,
  caught: (id: string) => boolean,
  limit: number,
  /** Threats that are not on offer. */
  offered: (id: string) => boolean = () => true,
): Place[] {
  const places: Place[] = [];
  const taken = new Set<string>();
  const covered = (id: string) => taken.has(id) || caught(id);
  while (places.length < limit) {
    const counts = countPaths(order, covered);
    let best: string | null = null;
    for (const id of order.ids) {
      if (
        offered(id) &&
        counts.openThrough(id) > (best ? counts.openThrough(best) : 0)
      ) {
        best = id;
      }
    }
    if (!best) break;
    taken.add(best);
    const adds = counts.openThrough(best);
    places.push({ id: best, adds, leaves: counts.open - adds });
  }
  return places;
}

/* One path after another ------------------------------------------------------------------ */

export interface AttackPath {
  ids: readonly string[];
  /** Where on the path a rule first catches it; null when none does. */
  caughtAt: number | null;
}

interface Partial {
  id: string;
  caught: boolean;
  before: Partial | null;
  steps: number;
  /** Its length once it takes the shortest way to an end. */
  length: number;
  /** Of two that are equal in all else, the one that was met first. */
  turn: number;
}

/** A heap of the unfinished paths: the shortest on top, of equal ones the furthest along. */
class Heap {
  private readonly items: Partial[] = [];

  private static sooner(a: Partial, b: Partial): boolean {
    if (a.length !== b.length) return a.length < b.length;
    // The furthest along first: one path is finished before the next is begun, or millions
    // of equal ones would all be half done.
    if (a.steps !== b.steps) return a.steps > b.steps;
    return a.turn < b.turn;
  }

  push(item: Partial): void {
    const { items } = this;
    let at = items.push(item) - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!Heap.sooner(item, items[parent]!)) break;
      items[at] = items[parent]!;
      at = parent;
    }
    items[at] = item;
  }

  pop(): Partial | undefined {
    const { items } = this;
    const top = items[0];
    const last = items.pop();
    if (!items.length || !last) return top;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= items.length) break;
      if (
        child + 1 < items.length &&
        Heap.sooner(items[child + 1]!, items[child]!)
      ) {
        child += 1;
      }
      if (!Heap.sooner(items[child]!, last)) break;
      items[at] = items[child]!;
      at = child;
    }
    items[at] = last;
    return top;
  }
}

/**
 * The paths themselves: first those nothing catches, then the others, the shortest first in
 * both. Only as many as asked for are worked out, however many there are.
 */
export function listPaths(
  order: AttackOrder,
  caught: (id: string) => boolean,
  limit: number,
): AttackPath[] {
  const paths: AttackPath[] = [];
  for (const wanted of [false, true]) {
    // Steps left to an end, for a path that is caught so far and one that is not.
    const left = {
      caught: new Map<string, number>(),
      open: new Map<string, number>(),
    };
    for (const id of order.ids.toReversed()) {
      const next = nextOf(order, id);
      const shortest = (from: Map<string, number>) =>
        next.length
          ? 1 + Math.min(...next.map((to) => from.get(to)!))
          : Number.POSITIVE_INFINITY;
      const end = next.length ? Number.POSITIVE_INFINITY : 0;
      left.caught.set(id, Math.min(end, shortest(left.caught)));
      left.open.set(
        id,
        caught(id)
          ? wanted
            ? left.caught.get(id)!
            : Number.POSITIVE_INFINITY
          : next.length
            ? shortest(left.open)
            : wanted
              ? Number.POSITIVE_INFINITY
              : 0,
      );
    }
    const heap = new Heap();
    let turn = 0;
    const go = (id: string, from: Partial | null) => {
      const was = from?.caught ?? false;
      const rest = (was ? left.caught : left.open).get(id)!;
      if (rest === Number.POSITIVE_INFINITY) return;
      const steps = from ? from.steps + 1 : 0;
      turn += 1;
      heap.push({
        id,
        caught: was || caught(id),
        before: from,
        steps,
        length: steps + rest,
        turn,
      });
    };
    for (const id of order.ids) if (!previousOf(order, id).length) go(id, null);
    while (paths.length < limit) {
      const path = heap.pop();
      if (!path) break;
      const next = nextOf(order, path.id);
      if (next.length) {
        for (const id of next) go(id, path);
        continue;
      }
      const ids: string[] = [];
      for (let at: Partial | null = path; at; at = at.before) ids.push(at.id);
      ids.reverse();
      const caughtAt = ids.findIndex(caught);
      paths.push({ ids, caughtAt: caughtAt < 0 ? null : caughtAt });
    }
  }
  return paths;
}
