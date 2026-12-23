import { describe, expect, it } from "vitest";
import {
  boundsOf,
  contains,
  curveBetween,
  distanceTo,
  overlaps,
  pointsOn,
  treeCurve,
  type Box,
} from "@/lib/graph/geometry";
import { layeredLayout, levelWith } from "@/lib/graph/layered";
import { spaceOut } from "@/lib/graph/spacing";
import { linesOf } from "@/lib/graph/text";
import { walkFrom } from "@/lib/graph/walk";

const box = (x: number, y: number, width = 100, height = 40): Box => ({
  x,
  y,
  width,
  height,
});

describe("spacing a column", () => {
  const item = (wish: number, weight = 1) => ({ wish, height: 20, weight });

  it("leaves what does not overlap where it wants to be", () => {
    expect(spaceOut([item(0), item(100)], 10)).toEqual([0, 100]);
  });

  it("pushes apart what does, each as far as the other", () => {
    expect(spaceOut([item(50), item(50)], 10)).toEqual([35, 65]);
  });

  it("moves the light ones out of the way of a heavy one", () => {
    const [above, heavy, below] = spaceOut(
      [item(0), item(0, 1e6), item(0)],
      10,
    );
    expect(heavy).toBeCloseTo(0, 2);
    expect(above).toBeCloseTo(-30, 2);
    expect(below).toBeCloseTo(30, 2);
  });

  it("keeps the order it is given, whatever they wish", () => {
    const middles = spaceOut([item(90), item(10), item(50), item(0)], 5);
    for (let i = 1; i < middles.length; i += 1) {
      expect(middles[i]! - middles[i - 1]!).toBeGreaterThanOrEqual(25 - 1e-9);
    }
    expect(spaceOut([], 5)).toEqual([]);
  });
});

describe("lines between boxes", () => {
  it("leave on the side the attack goes and arrive on the other", () => {
    const curve = curveBetween(box(0, 0), box(200, 100));
    expect(curve.slice(0, 2)).toEqual([100, 20]);
    expect(curve.slice(-2)).toEqual([200, 120]);
  });

  it("run back to a box on the left, and turn round to one in the same column", () => {
    const back = curveBetween(box(200, 0), box(0, 0));
    expect([back[0], back.at(-2)]).toEqual([200, 100]);
    const turn = curveBetween(box(0, 0), box(0, 200));
    expect([turn[0], turn.at(-2)]).toEqual([100, 100]);
    expect(Math.max(...pointsOn(turn).map(({ x }) => x))).toBeGreaterThan(100);
  });

  it("are found by the pointer near them, and not from afar", () => {
    const curve = curveBetween(box(0, 0), box(200, 0));
    expect(distanceTo(curve, { x: 150, y: 24 })).toBeCloseTo(4, 0);
    expect(distanceTo(curve, { x: 150, y: 220 })).toBeGreaterThan(150);
  });

  it("tie a form to what it is a form of down their left side", () => {
    const xs = pointsOn(treeCurve(box(0, 0), box(18, 60))).map(({ x }) => x);
    expect(Math.min(...xs)).toBeLessThan(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(18);
  });
});

describe("boxes", () => {
  it("overlap when they share room, not when they touch", () => {
    expect(overlaps(box(0, 0), box(90, 30))).toBe(true);
    expect(overlaps(box(0, 0), box(200, 0))).toBe(false);
  });

  it("are held by the bounds of all of them", () => {
    const all = boundsOf([box(-50, 0), box(200, 100)]);
    expect(all).toEqual({ x: -50, y: 0, width: 350, height: 140 });
    expect(contains(all, box(200, 100))).toBe(true);
    expect(contains(box(200, 100), all)).toBe(false);
  });
});

describe("the layered layout", () => {
  const sizes = { width: 100, gapX: 50, gapY: 10 };
  const link = (pair: string) => {
    const [source, target] = pair.split(">") as [string, string];
    return { id: pair, source, target };
  };
  const nodes = (columns: Record<string, number>) =>
    Object.entries(columns).map(([id, column]) => ({ id, column, height: 40 }));

  it("puts each column to the right of the one before, without overlaps", () => {
    const { boxes, bounds } = layeredLayout(
      nodes({ a: 0, b: 1, c: 1, d: 1, e: 2 }),
      ["a>b", "a>c", "a>d", "b>e", "d>e"].map(link),
      sizes,
    );
    expect(boxes.get("b")!.x - boxes.get("a")!.x).toBe(150);
    const list = [...boxes.values()];
    list.forEach((one, i) => {
      for (const other of list.slice(i + 1)) {
        expect(overlaps(one, other)).toBe(false);
      }
      expect(contains(bounds, one)).toBe(true);
    });
  });

  it("uncrosses what need not cross", () => {
    const { boxes } = layeredLayout(
      nodes({ a: 0, b: 0, c: 0, x: 1, y: 1, z: 1 }),
      ["a>z", "b>y", "c>x"].map(link),
      sizes,
    );
    const above = (one: string, other: string) =>
      Math.sign(boxes.get(one)!.y - boxes.get(other)!.y);
    expect(above("a", "b")).toBe(above("z", "y"));
    expect(above("b", "c")).toBe(above("y", "x"));
  });

  it("leads a long link past the boxes of the columns between", () => {
    const { boxes, via } = layeredLayout(
      nodes({ a: 0, b: 1, c: 1, d: 2 }),
      ["a>b", "a>c", "b>d", "c>d", "a>d"].map(link),
      sizes,
    );
    const [passing] = via.get("a>d")!;
    for (const id of ["b", "c"]) {
      const { y, height } = boxes.get(id)!;
      expect(passing!.y < y || passing!.y > y + height).toBe(true);
    }
  });

  it("is the same every time", () => {
    const draw = () =>
      layeredLayout(
        nodes({ a: 0, b: 1, c: 1, d: 2, e: 2, f: 2 }),
        ["a>b", "a>c", "b>d", "c>d", "c>e", "b>f", "a>f"].map(link),
        sizes,
      );
    expect([...draw().boxes]).toEqual([...draw().boxes]);
  });

  it("moves as a whole to have one box where it is wanted", () => {
    const layout = layeredLayout(
      nodes({ a: 0, b: 1 }),
      ["a>b"].map(link),
      sizes,
    );
    const level = levelWith(layout, "b");
    const { y, height } = level.boxes.get("b")!;
    expect(y + height / 2).toBeCloseTo(0);
  });
});

describe("the lines a name takes", () => {
  /** Ten to a letter. */
  const measure = (text: string) => text.length * 10;

  it("breaks between words and after hyphens", () => {
    expect(linesOf("one two three", 200, measure)).toBe(1);
    expect(linesOf("one two three", 80, measure)).toBe(2);
    expect(linesOf("by-the-book", 70, measure)).toBe(2);
  });

  it("lets the space at the end of a line hang over", () => {
    expect(linesOf("one two", 30, measure)).toBe(2);
  });

  it("breaks a word that is longer than a line", () => {
    expect(linesOf("abcdefghij", 40, measure)).toBe(3);
    expect(linesOf("abcdefghij kl", 40, measure)).toBe(4);
  });
});

describe("walking with the arrows", () => {
  const boxes = new Map([
    ["centre", box(200, 100)],
    ["near", box(400, 100)],
    ["linked", box(400, 300)],
    ["above", box(200, 0)],
    ["left", box(0, 100)],
  ]);
  const linked = new Set(["linked", "left"]);

  it("goes to a linked box first, and to the nearest where none is linked", () => {
    expect(walkFrom(boxes, linked, "centre", "right")).toBe("linked");
    expect(walkFrom(boxes, new Set(), "centre", "right")).toBe("near");
    expect(walkFrom(boxes, linked, "centre", "left")).toBe("left");
  });

  it("goes up and down in the column, linked or not", () => {
    expect(walkFrom(boxes, linked, "centre", "up")).toBe("above");
    expect(walkFrom(boxes, linked, "centre", "down")).toBeNull();
    expect(walkFrom(boxes, linked, "near", "down")).toBe("linked");
  });

  it("stays where it is when there is nowhere to go", () => {
    expect(walkFrom(boxes, linked, "left", "left")).toBeNull();
    expect(walkFrom(boxes, linked, "nobody", "left")).toBeNull();
  });

  it("follows links every way where there are no columns", () => {
    expect(walkFrom(boxes, linked, "centre", "down", true)).toBe("linked");
  });
});
