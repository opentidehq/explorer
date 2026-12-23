import { describe, expect, it } from "vitest";
import {
  between,
  centred,
  fitted,
  inSight,
  kept,
  legible,
  revealing,
  toDrawing,
  toScreen,
  zoomed,
} from "@/lib/graph/viewport";

const SIZE = { width: 1000, height: 600 };
const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});

describe("the view on a drawing", () => {
  it("goes from the screen to the drawing and back", () => {
    const view = { x: 40, y: -20, zoom: 2 };
    const point = { x: 13, y: 7 };
    expect(toDrawing(view, toScreen(view, point))).toEqual(point);
    expect(inSight(view, SIZE)).toEqual(box(-20, 10, 500, 300));
  });

  it("zooms around the pointer, within its limits", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const at = { x: 300, y: 200 };
    const range = { min: 0.5, max: 2 };
    const near = zoomed(view, 1.5, at, range);
    expect(toDrawing(near, at)).toEqual(toDrawing(view, at));
    expect(zoomed(view, 100, at, range).zoom).toBe(2);
    expect(zoomed(view, 0.01, at, range).zoom).toBe(0.5);
  });

  it("fits all of it in the middle, with room for what hangs over its edges", () => {
    const all = box(0, 0, 2000, 400);
    const view = fitted(all, SIZE, { min: 0.1, max: 1 }, { x: 100, y: 0 });
    expect(view.zoom).toBeCloseTo(0.4);
    expect(toScreen(view, { x: 1000, y: 200 })).toEqual({ x: 500, y: 300 });
    expect(fitted(box(0, 0, 10, 10), SIZE, { min: 0.1, max: 1 }).zoom).toBe(1);
  });

  it("stays legible: what does not fit runs over the edge, around what matters", () => {
    const wide = box(0, 0, 5000, 300);
    const own = box(2400, 100, 200, 40);
    const view = legible(wide, own, SIZE, 0.8);
    expect(view.zoom).toBe(0.8);
    expect(toScreen(view, { x: 2500, y: 120 }).x).toBeCloseTo(500);
    // All of its height fits, so that is in the middle.
    expect(toScreen(view, { x: 0, y: 150 }).y).toBeCloseTo(300);
    // Read from its start while what matters is well in sight there,
    const first = legible(wide, box(700, 100, 200, 40), SIZE, 0.8);
    expect(toScreen(first, { x: 0, y: 0 }).x).toBeCloseTo(32);
    // and at its end there is no use in showing what is beyond.
    const last = legible(wide, box(4800, 100, 200, 40), SIZE, 0.8);
    expect(toScreen(last, { x: 5000, y: 0 }).x).toBeCloseTo(1000 - 32);
  });

  it("moves no further than it takes to show a box", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    expect(revealing(view, box(100, 100, 50, 50), SIZE)).toEqual(view);
    expect(revealing(view, box(1200, 100, 100, 50), SIZE)).toEqual({
      x: -340,
      y: 0,
      zoom: 1,
    });
  });

  it("cannot be dragged away from the drawing altogether", () => {
    const view = kept(
      { x: 9999, y: -9999, zoom: 1 },
      box(0, 0, 300, 300),
      SIZE,
    );
    expect(view.x).toBe(920);
    expect(view.y).toBe(-220);
  });

  it("glides from one place to another", () => {
    const from = centred({ x: 0, y: 0 }, SIZE, 1);
    const to = centred({ x: 100, y: 0 }, SIZE, 2);
    expect(between(from, to, 0)).toEqual(from);
    expect(between(from, to, 1)).toEqual(to);
    expect(between(from, to, 0.5).zoom).toBe(1.5);
  });
});
