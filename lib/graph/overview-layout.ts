import { forceLayout, type ForceCluster } from "@/lib/graph/force";
import { boundsOf } from "@/lib/graph/geometry";

/**
 * Every cluster of the library on one sheet: each drawn by itself, then set side by side.
 * Runs in a worker (overview.worker.ts), so it takes and gives plain arrays.
 */

export interface OverviewInput {
  clusters: ForceCluster[];
  /** Width over height of the sheet to fill. */
  aspect: number;
}

/** Per cluster the middles of its boxes (`x0, y0, x1, y1, …`) and the room it takes. */
export interface OverviewPlaces {
  clusters: Array<{
    places: Float32Array;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
  width: number;
  height: number;
}

/** The sheet is filled in squares of this size. */
const CELL = 34;
/** Clusters that are fitted in between the others; the many small ones after them go in rows. */
const FITTED = 60;
const APART = 2 * CELL;

export interface Shape {
  width: number;
  height: number;
  /** The boxes in it, by their top left corner, from its own. */
  boxes: ReadonlyArray<{ x: number; y: number; width: number; height: number }>;
}

interface Place {
  x: number;
  y: number;
}

export interface Packed {
  at: Place[];
  width: number;
  height: number;
}

/** The squares a shape covers, and those right around it, as pairs of column and row. */
function squaresOf({ boxes }: Shape): Array<[number, number]> {
  const squares = new Map<string, [number, number]>();
  for (const { x, y, width, height } of boxes) {
    const right = Math.floor((x + width) / CELL);
    const bottom = Math.floor((y + height) / CELL);
    for (let column = Math.floor(x / CELL); column <= right; column += 1) {
      for (let row = Math.floor(y / CELL); row <= bottom; row += 1) {
        squares.set(`${column}:${row}`, [column, row]);
      }
    }
  }
  return [...squares.values()];
}

/** Columns and rows can be below zero: they stand left of the first shape or over it. */
const key = (column: number, row: number) =>
  (column + 5000) * 20_000 + row + 5000;

/**
 * Shapes on one sheet, the largest first: each where it makes the whole grow least, also in
 * the bays that a larger one leaves.
 */
export function packed(shapes: readonly Shape[], aspect: number): Packed {
  const [first, ...rest] = shapes;
  if (!first) return { at: [], width: 0, height: 0 };
  const taken = new Set<number>();
  const at: Place[] = [];
  let left = 0;
  let top = 0;
  let right = first.width;
  let bottom = first.height;
  const put = (
    squares: ReadonlyArray<[number, number]>,
    c: number,
    r: number,
  ) => {
    for (const [column, row] of squares) {
      // With a margin of one square, so that two clusters do not read as one.
      for (let dc = -1; dc <= 1; dc += 1) {
        for (let dr = -1; dr <= 1; dr += 1) {
          taken.add(key(column + c + dc, row + r + dr));
        }
      }
    }
  };
  put(squaresOf(first), 0, 0);
  at.push({ x: 0, y: 0 });
  for (const shape of rest.slice(0, FITTED)) {
    const squares = squaresOf(shape);
    const columns = Math.ceil(shape.width / CELL);
    const rows = Math.ceil(shape.height / CELL);
    let best: { c: number; r: number; cost: number } | null = null;
    const from = Math.floor(left / CELL) - columns - 1;
    const to = Math.ceil(right / CELL) + 1;
    const middleX = (left + right) / 2;
    const middleY = (top + bottom) / 2;
    for (let c = from; c <= to; c += 1) {
      for (
        let r = Math.floor(top / CELL) - rows - 1;
        r <= Math.ceil(bottom / CELL) + 1;
        r += 1
      ) {
        const x = c * CELL;
        const y = r * CELL;
        const width = Math.max(right, x + shape.width) - Math.min(left, x);
        const height = Math.max(bottom, y + shape.height) - Math.min(top, y);
        const cost =
          Math.max(width / aspect, height) * 10 +
          Math.hypot(
            (x + shape.width / 2 - middleX) / aspect,
            y + shape.height / 2 - middleY,
          ) *
            0.5;
        if (best && cost >= best.cost) continue;
        if (
          squares.some(([column, row]) => taken.has(key(column + c, row + r)))
        ) {
          continue;
        }
        best = { c, r, cost };
      }
    }
    const { c, r } = best!;
    put(squares, c, r);
    at.push({ x: c * CELL, y: r * CELL });
    left = Math.min(left, c * CELL);
    top = Math.min(top, r * CELL);
    right = Math.max(right, c * CELL + shape.width);
    bottom = Math.max(bottom, r * CELL + shape.height);
  }

  let x = left;
  let y = bottom + APART;
  let high = 0;
  // What is left makes the sheet as wide as its shape asks for, and fills rows of that.
  const area = rest
    .slice(FITTED)
    .reduce(
      (sum, { width, height }) => sum + (width + APART) * (height + APART),
      0,
    );
  const wide = Math.max(
    right,
    left + Math.sqrt((area + (right - left) * (bottom - top)) * aspect),
  );
  for (const shape of rest.slice(FITTED)) {
    if (x > left && x + shape.width > wide) {
      x = left;
      y += high + APART;
      high = 0;
    }
    at.push({ x, y });
    high = Math.max(high, shape.height);
    right = Math.max(right, x + shape.width);
    bottom = Math.max(bottom, y + shape.height);
    x += shape.width + APART;
  }
  return {
    at: at.map((place) => ({ x: place.x - left, y: place.y - top })),
    width: right - left,
    height: bottom - top,
  };
}

export function overviewLayout({
  clusters,
  aspect,
}: OverviewInput): OverviewPlaces {
  const drawn = clusters.map((cluster) => {
    const places = forceLayout(cluster);
    const boxes = Array.from(cluster.widths, (width, i) => {
      const height = cluster.heights[i]!;
      return {
        x: places[2 * i]! - width / 2,
        y: places[2 * i + 1]! - height / 2,
        width,
        height,
      };
    });
    const { x, y, width, height } = boundsOf(boxes);
    return {
      places,
      left: x,
      top: y,
      width,
      height,
      boxes: boxes.map((box) => ({ ...box, x: box.x - x, y: box.y - y })),
    };
  });
  const sheet = packed(drawn, aspect);
  return {
    clusters: drawn.map(({ places, left, top, width, height }, i) => {
      const { x, y } = sheet.at[i]!;
      for (let at = 0; at < places.length; at += 2) {
        places[at]! += x - left;
        places[at + 1]! += y - top;
      }
      return { places, x, y, width, height };
    }),
    width: sheet.width,
    height: sheet.height,
  };
}
