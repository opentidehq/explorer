import { describe, expect, it } from "vitest";
import {
  after,
  attackOrder,
  before,
  bestPlaces,
  circleOf,
  countPaths,
  listPaths,
  nextOf,
  pathsBetween,
  pathsThrough,
  previousOf,
  type AttackOrder,
  type Step,
} from "@/lib/graph/attack-order";

const steps = (text: string): Step[] =>
  text
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [source, target] = pair.split(">") as [string, string];
      return { source, target };
    });
const orderOf = (text: string) =>
  attackOrder(steps(text), (a, b) => a.localeCompare(b));
const never = () => false;

/** Every path, one after the other: what the counts must agree with. */
function allPaths(order: AttackOrder): string[][] {
  const paths: string[][] = [];
  const go = (path: string[]) => {
    const next = nextOf(order, path.at(-1)!);
    if (!next.length) paths.push(path);
    for (const id of next) go([...path, id]);
  };
  for (const id of order.ids) if (!previousOf(order, id).length) go([id]);
  return paths;
}

/** Libraries as they come: links every way, circles too. The same ones each time. */
function random(seed: number, ids: number, links: number): Step[] {
  let state = seed;
  const next = (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
  return Array.from({ length: links }, () => ({
    source: `n${next(ids)}`,
    target: `n${next(ids)}`,
  }));
}

describe("the order of an attack", () => {
  it("puts every threat after all that lead to it", () => {
    const order = orderOf("a>b b>d a>c c>d d>e");
    for (const [source, targets] of order.next) {
      for (const target of targets) {
        expect(order.ids.indexOf(source)).toBeLessThan(
          order.ids.indexOf(target),
        );
      }
    }
    expect(order.loops).toEqual([]);
  });

  it("sets apart the link that closes a circle, and names the circle", () => {
    const order = orderOf("a>b b>c c>b c>d");
    expect(order.loops).toEqual([{ source: "c", target: "b" }]);
    expect(circleOf(order, order.loops[0]!)).toEqual(["b", "c"]);
    expect(allPaths(order)).toEqual([["a", "b", "c", "d"]]);
  });

  it("starts a circle that nothing leads into at the first of it", () => {
    const order = orderOf("b>c c>a a>b");
    expect(order.ids).toEqual(["a", "b", "c"]);
    expect(circleOf(order, order.loops[0]!)).toEqual(["a", "b", "c"]);
  });

  it("closes a circle with each link it leaves out, however they are tangled", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const order = attackOrder(random(seed, 14, 34), (a, b) =>
        a.localeCompare(b),
      );
      for (const loop of order.loops) {
        const circle = circleOf(order, loop);
        expect(circle[0]).toBe(loop.target);
        expect(circle.at(-1)).toBe(loop.source);
      }
    }
  });

  it("follows a chain far longer than the call stack", () => {
    const long = Array.from({ length: 50_000 }, (_, i) => ({
      source: `n${i}`,
      target: `n${i + 1}`,
    }));
    const order = attackOrder(long, () => 0);
    expect(order.ids).toHaveLength(50_001);
    expect(countPaths(order, never).total).toBe(1);
  });
});

describe("the paths of a threat", () => {
  const order = orderOf("a>b b>c a>c c>d x>c c>y z>y");

  it("knows what leads to it and what follows", () => {
    expect([...before(order, "c")].toSorted()).toEqual(["a", "b", "x"]);
    expect([...after(order, "c")].toSorted()).toEqual(["d", "y"]);
  });

  it("are all that go through it, and none that go around it", () => {
    const through = pathsThrough(orderOf("a>b b>c a>c"), "b");
    expect(allPaths(through)).toEqual([["a", "b", "c"]]);
    expect(allPaths(pathsThrough(order, "c"))).toHaveLength(6);
  });

  it("lead from one threat to another, or there are none", () => {
    expect(allPaths(pathsBetween(order, "a", "y")!)).toEqual([
      ["a", "b", "c", "y"],
      ["a", "c", "y"],
    ]);
    expect(pathsBetween(order, "y", "a")).toBeNull();
    expect(pathsBetween(order, "a", "z")).toBeNull();
  });
});

describe("counting paths", () => {
  it("agrees with the paths themselves", () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const order = attackOrder(random(seed, 12, 22), (a, b) =>
        a.localeCompare(b),
      );
      const caught = (id: string) => id === "n3" || id === "n7";
      const paths = allPaths(order);
      const open = paths.filter((path) => !path.some(caught));
      const counts = countPaths(order, caught);
      expect(counts.total).toBe(paths.length);
      expect(counts.open).toBe(open.length);
      for (const id of order.ids) {
        expect(counts.through(id)).toBe(
          paths.filter((path) => path.includes(id)).length,
        );
        expect(counts.openThrough(id)).toBe(
          open.filter((path) => path.includes(id)).length,
        );
        expect(counts.firstCaughtAt(id)).toBe(
          paths.filter((path) => path.find(caught) === id).length,
        );
      }
      const joins = (path: string[], { source, target }: Step) =>
        path.some((id, i) => id === source && path[i + 1] === target);
      for (const [source, targets] of order.next) {
        for (const target of targets) {
          expect(counts.isOpen({ source, target })).toBe(
            open.some((path) => joins(path, { source, target })),
          );
          expect(counts.isCatch({ source, target })).toBe(
            paths.some(
              (path) =>
                joins(path, { source, target }) && path.find(caught) === target,
            ),
          );
        }
      }
    }
  });

  it("does not run out of numbers", () => {
    // Doubles a thousand times over: no such count can be written down.
    const layers = Array.from({ length: 1200 }, (_, i) => [
      { source: `a${i}`, target: `b${i}` },
      { source: `a${i}`, target: `c${i}` },
      { source: `b${i}`, target: `a${i + 1}` },
      { source: `c${i}`, target: `a${i + 1}` },
    ]).flat();
    const order = attackOrder(layers, () => 0);
    const counts = countPaths(order, (id) => id === "a0");
    expect(counts.total).toBeGreaterThan(1e300);
    expect(counts.openThrough("a600")).toBe(0);
    expect(listPaths(order, never, 3)).toHaveLength(3);
  });
});

describe("where a rule would catch most", () => {
  it("takes the threat most open paths go through, then what is left", () => {
    // Through m go four paths, through n one, and k is caught already.
    const order = orderOf("a>m b>m m>c m>d x>n n>y p>k k>q");
    const caught = (id: string) => id === "k";
    expect(countPaths(order, caught)).toMatchObject({ total: 6, open: 5 });
    expect(bestPlaces(order, caught, 5)).toEqual([
      { id: "m", adds: 4, leaves: 1 },
      { id: "x", adds: 1, leaves: 0 },
    ]);
    expect(bestPlaces(order, caught, 1)).toHaveLength(1);
  });

  it("passes over what is not on offer", () => {
    const order = orderOf("a>m m>b");
    expect(
      bestPlaces(order, never, 1, (id) => id !== "a" && id !== "m"),
    ).toEqual([{ id: "b", adds: 1, leaves: 0 }]);
  });
});

describe("one path after another", () => {
  it("lists those nothing catches first, the shortest first in both", () => {
    const order = orderOf("a>b b>c a>c c>d a>k k>d");
    expect(listPaths(order, (id) => id === "k", 10)).toEqual([
      { ids: ["a", "c", "d"], caughtAt: null },
      { ids: ["a", "b", "c", "d"], caughtAt: null },
      { ids: ["a", "k", "d"], caughtAt: 1 },
    ]);
  });

  it("marks where a path is caught first", () => {
    const order = orderOf("a>b b>c c>d");
    expect(
      listPaths(order, (id) => id === "b" || id === "d", 10)[0]!.caughtAt,
    ).toBe(1);
  });

  it("gives every path once, and as many as asked for", () => {
    for (let seed = 1; seed <= 15; seed += 1) {
      const order = attackOrder(random(seed, 12, 22), (a, b) =>
        a.localeCompare(b),
      );
      const caught = (id: string) => id === "n2" || id === "n5";
      const listed = listPaths(order, caught, 10_000);
      expect(listed.map(({ ids }) => ids.join()).toSorted()).toEqual(
        allPaths(order)
          .map((ids) => ids.join())
          .toSorted(),
      );
      const states = listed.map(({ caughtAt }) => caughtAt !== null);
      expect(states).toEqual(states.toSorted((a, b) => +a - +b));
      expect(listPaths(order, caught, 2)).toEqual(listed.slice(0, 2));
    }
  });
});
