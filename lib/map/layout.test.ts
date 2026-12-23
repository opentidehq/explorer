import { describe, expect, it } from "vitest";
import {
  mapLayout,
  OTHERS,
  type MapGroup,
  type MapLayout,
} from "@/lib/map/layout";

const size = {
  width: 1440,
  height: 770,
  measure: (text: string) => text.length * 7,
};

/** `counts` marks in each group, each linked to the one at its place in the next. */
function groups(...counts: number[]): MapGroup[] {
  return counts.map((count, g) => ({
    key: `g${g}`,
    label: `Group ${g}`,
    items: Array.from({ length: count }, (_, i) => ({
      id: `${g}.${i}`,
      detection: "none" as const,
      weight: 0.7 + (i % 4) * 0.2,
      links: [`${g + 1}.${i}`, `${g - 1}.${i}`],
    })),
  }));
}

function expectInside({ marks, height }: MapLayout, width: number) {
  for (const { x, y, radius } of marks) {
    expect(x - radius).toBeGreaterThanOrEqual(0);
    expect(x + radius).toBeLessThanOrEqual(width);
    expect(y - radius).toBeGreaterThanOrEqual(0);
    expect(y + radius).toBeLessThanOrEqual(height);
  }
}

describe("mapLayout", () => {
  it("places every mark in a window too low for its headings", () => {
    const { marks } = mapLayout(groups(5, 8, 3), { ...size, height: 40 });
    expect(marks).toHaveLength(16);
    expect(
      marks.every(({ x, y, radius }) =>
        [x, y, radius].every((n) => Number.isFinite(n)),
      ),
    ).toBe(true);
  });

  it("names every mark when there are few", () => {
    const layout = mapLayout(groups(5, 8, 3), size);
    expect(layout.names).toHaveLength(16);
    expect(layout.headings.map(({ label, count }) => [label, count])).toEqual([
      ["Group 0", 5],
      ["Group 1", 8],
      ["Group 2", 3],
    ]);
    expectInside(layout, size.width);
  });

  it("runs many small groups on from column to column, still named", () => {
    const layout = mapLayout(groups(...Array(15).fill(4)), size);
    expect(layout.names).toHaveLength(60);
    expect(layout.headings).toHaveLength(15);
    expectInside(layout, size.width);
    // No two rows on top of each other.
    const places = layout.names.map(({ x, y }) => `${x} ${y}`);
    expect(new Set(places).size).toBe(60);
  });

  it("floats many marks in a column for each group, in the groups' order", () => {
    const layout = mapLayout(groups(80, 20, 120), size);
    expect(layout.names).toEqual([]);
    expect(layout.marks).toHaveLength(220);
    expectInside(layout, size.width);
    const middle = (g: number) => {
      const xs = layout.marks
        .filter(({ id }) => id.startsWith(`${g}.`))
        .map(({ x }) => x);
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(middle(0)).toBeLessThan(middle(1));
    expect(middle(1)).toBeLessThan(middle(2));
  });

  it("keeps the headings of narrow columns apart", () => {
    const { headings } = mapLayout(groups(...Array(16).fill(12)), size);
    for (const height of new Set(headings.map(({ y }) => y))) {
      const line = headings.filter(({ y }) => y === height);
      for (let i = 1; i < line.length; i += 1) {
        expect(line[i]!.x - line[i - 1]!.x).toBeGreaterThanOrEqual(
          size.measure("Group 0 12"),
        );
      }
    }
  });

  it("gathers the smallest of too many groups in one column", () => {
    const { headings, marks } = mapLayout(
      groups(40, ...Array(60).fill(2), 30),
      size,
    );
    expect(marks).toHaveLength(190);
    expect(headings.length).toBeLessThan(26);
    expect(headings.at(-1)?.key).toBe(OTHERS);
    expect(headings.map(({ label }) => label)).toContain("Group 61");
  });

  it("stacks bands on a narrow screen, as tall as they need", () => {
    const layout = mapLayout(groups(200, 50, 300), {
      ...size,
      width: 390,
      height: 600,
    });
    expect(layout.vertical).toBe(true);
    expect(layout.height).toBeGreaterThan(600);
    expectInside(layout, 390);
    const few = mapLayout(groups(3, 2), { ...size, width: 390 });
    expect(few.names).toHaveLength(5);
  });

  it("is empty for nothing, and takes one", () => {
    expect(mapLayout([], size)).toMatchObject({ marks: [], headings: [] });
    expect(mapLayout(groups(0, 1), size).marks).toHaveLength(1);
  });
});
