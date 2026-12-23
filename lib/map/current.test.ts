import { describe, expect, it } from "vitest";
import { currentAround } from "@/lib/map/current";

const size = { width: 800, height: 400, vertical: false };

describe("currentAround", () => {
  it("runs from one side to the other", () => {
    const { points, lines, steps } = currentAround([], size);
    expect(points).toHaveLength(lines * steps * 2);
    expect(points[0]).toBeLessThan(0);
    expect(points[(steps - 1) * 2]).toBeGreaterThan(800);
  });

  it("goes round a mark and not through it", () => {
    const mark = { x: 400, y: 200, radius: 30 };
    const through = (points: Float32Array) => {
      let count = 0;
      for (let i = 0; i < points.length; i += 2) {
        const away = Math.hypot(points[i]! - 400, points[i + 1]! - 200);
        if (away < mark.radius * 0.8) count += 1;
      }
      return count;
    };
    expect(through(currentAround([mark], size).points)).toBeLessThan(
      through(currentAround([], size).points) / 2,
    );
  });

  it("runs down a narrow map, and ignores marks outside it", () => {
    const { points, steps } = currentAround(
      [{ x: -5000, y: 90_000, radius: 9 }],
      { width: 390, height: 3000, vertical: true },
    );
    expect(points[(steps - 1) * 2 + 1]).toBeGreaterThan(3000);
    expect(points.every(Number.isFinite)).toBe(true);
  });
});
