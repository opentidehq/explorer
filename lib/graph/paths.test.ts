import { describe, expect, it } from "vitest";
import { countLabel, libraryPaths, resolveShort } from "@/lib/graph/analysis";
import {
  attackOrder,
  pathsBetween,
  pathsThrough,
} from "@/lib/graph/attack-order";
import { chained, idOf } from "@/lib/graph/graph-fixtures";
import { pathMap } from "@/lib/graph/path-map";
import { shortId } from "@/lib/explorer/route";

describe("the attack paths of a library", () => {
  const catalog = chained(
    ["t1", "t2", "t3", "t4", "t5"],
    ["t1 > t2", "t2 => t3", "t3 > t4", "t4 > t2", "t1 -| t5"],
    {
      o1: { threats: ["t2"] },
      o2: { threats: ["t3"], signals: { s1: ["r1"] } },
    },
  );
  const shown = { hide: [], caught: "rule" } as const;

  it("follow what precedes and what enables, and nothing else", () => {
    const { order, counts } = libraryPaths(catalog, shown);
    expect(order.ids).toEqual(["t1", "t2", "t3", "t4"].map(idOf));
    expect(order.loops).toEqual([{ source: idOf("t4"), target: idOf("t2") }]);
    expect(counts.total).toBe(1);
  });

  it("are caught where the reader says: at a rule, or at an objective already", () => {
    const at = (caught: "rule" | "objective") =>
      ["t1", "t2", "t3", "t4"].filter((name) =>
        libraryPaths(catalog, { hide: [], caught }).caught(idOf(name)),
      );
    expect(at("rule")).toEqual(["t3"]);
    expect(at("objective")).toEqual(["t2", "t3"]);
  });

  it("break where a relation is turned off, and are worked out once", () => {
    const without = libraryPaths(catalog, { ...shown, hide: ["enables"] });
    // Without that link there is no circle either, and what closed it is a path.
    expect(without.order.loops).toEqual([]);
    expect(without.counts.total).toBe(2);
    expect(without.order.next.get(idOf("t2"))).toBeUndefined();
    expect(libraryPaths(catalog, shown)).toBe(libraryPaths(catalog, shown));
  });
});

describe("an id cut short in an address", () => {
  it("names its object, unless it names two or none", () => {
    const ids = [idOf("t1"), idOf("t2"), `${idOf("t2").slice(0, 9)}ffff`];
    expect(resolveShort(ids, [shortId(idOf("t1"))])).toEqual([idOf("t1")]);
    expect(resolveShort(ids, [shortId(idOf("t2")), "00000000"])).toEqual([]);
  });
});

describe("a number of paths", () => {
  it("is written out as long as that says something", () => {
    expect([4664, 2.6e6, 3e12, 1e301].map(countLabel)).toEqual([
      "4,664",
      "2 million",
      "over a billion",
      "over a billion",
    ]);
  });
});

describe("which threats of the paths are drawn", () => {
  const order = attackOrder(
    ["a>b", "b>c", "a>c", "c>d", "d>e", "e>f", "x>c", "f>c"].map((pair) => {
      const [source, target] = pair.split(">") as [string, string];
      return { source, target };
    }),
    (a, b) => a.localeCompare(b),
  );

  it("each in a column by its longest way, so that every step runs to the right", () => {
    const { columns, steps, loops, left } = pathMap(
      pathsThrough(order, "c"),
      "c",
      null,
      50,
    );
    expect(Object.fromEntries(columns)).toEqual({
      a: -2,
      b: -1,
      x: -1,
      c: 0,
      d: 1,
      e: 2,
      f: 3,
    });
    for (const { source, target } of steps) {
      expect(columns.get(source)!).toBeLessThan(columns.get(target)!);
    }
    expect(loops).toEqual([{ source: "f", target: "c" }]);
    expect(left).toBe(0);
  });

  it("the nearest when there are too many, and the others are counted", () => {
    const { columns, left } = pathMap(pathsThrough(order, "c"), "c", null, 4);
    expect([...columns.keys()].toSorted()).toEqual(["a", "b", "c", "d", "x"]);
    expect(left).toBe(2);
  });

  it("always those of the path that is followed, and both ends", () => {
    const followed = ["a", "b", "c", "d", "e", "f"];
    const all = pathMap(pathsThrough(order, "c"), "c", null, 3, followed);
    for (const id of followed) expect(all.columns.has(id)).toBe(true);
    const between = pathMap(pathsBetween(order, "a", "f")!, "a", "f", 2);
    expect(between.columns.has("a") && between.columns.has("f")).toBe(true);
  });
});
