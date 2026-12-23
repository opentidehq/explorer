import { describe, expect, it } from "vitest";
import { discLayout } from "@/lib/graph/discs";

const groups = [40, 1, 12, 3, 60, 25, 2].map((count) => ({
  count,
  name: { width: 120, height: 24 },
}));
const WIDE = { width: 1100, height: 700 };
const TALL = { width: 366, height: 780 };
const far = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe("clusters as discs", () => {
  it.each([WIDE, TALL])(
    "keep apart, names included, in $width by $height",
    (size) => {
      const { discs } = discLayout(groups, size);
      // Seen so that all of it is in sight, a name is as wide as it is written.
      const right = Math.max(...discs.map(({ x, width }) => x + width / 2));
      const left = Math.min(...discs.map(({ x, width }) => x - width / 2));
      const down = Math.max(...discs.map(({ y, radius }) => y + radius));
      const zoom = Math.min(size.width / (right - left), size.height / down);
      const name = Math.min(...discs.map(({ width }) => width));
      expect(name * zoom).toBeGreaterThanOrEqual(120);
      expect(discs[0]!.head * zoom).toBeGreaterThanOrEqual(24);
      const boxes = discs.map(({ x, y, radius, width, head }) => ({
        left: x - width / 2,
        right: x + width / 2,
        top: y - radius - head,
        bottom: y + radius,
      }));
      boxes.forEach((a, i) => {
        for (const b of boxes.slice(i + 1)) {
          expect(
            a.right <= b.left ||
              b.right <= a.left ||
              a.bottom <= b.top ||
              b.bottom <= a.top,
          ).toBe(true);
        }
      });
    },
  );

  it("read in their order, from left to right and down", () => {
    const { discs } = discLayout(groups, WIDE);
    for (let i = 1; i < discs.length; i += 1) {
      const [before, here] = [discs[i - 1]!, discs[i]!];
      expect(here.x > before.x || here.y > before.y).toBe(true);
    }
    expect(new Set(discs.map(({ y }) => y)).size).toBeGreaterThan(1);
  });

  it("hold their marks, none on another, the first inmost", () => {
    const { discs, places } = discLayout(groups, WIDE);
    places.forEach((marks, i) => {
      const { radius } = discs[i]!;
      expect(marks).toHaveLength(groups[i]!.count);
      marks.forEach((mark, at) => {
        expect(far(mark, discs[i]!)).toBeLessThan(radius - 11);
        expect(far(mark, discs[i]!)).toBeGreaterThanOrEqual(
          far(marks[0]!, discs[i]!) - 0.001,
        );
        for (const other of marks.slice(at + 1)) {
          expect(far(mark, other)).toBeGreaterThan(24);
        }
      });
    });
  });

  it("have nothing to place in an empty library", () => {
    expect(discLayout([], WIDE)).toEqual({ discs: [], places: [] });
  });
});
