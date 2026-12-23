import type { Point } from "@/lib/graph/geometry";

/**
 * Clusters with a value in common, each a disc under its name, in rows that read like text:
 * so the tactics follow each other as an attack does.
 */

export interface Disc extends Point {
  radius: number;
  /** Of the disc, or of its name where that is wider. */
  width: number;
  /** Over the disc, for its name. */
  head: number;
}

export interface Discs {
  discs: Disc[];
  /** Per disc the middles of its marks, in the order they were given. */
  places: Point[][];
}

const NEAREST = 1.2;
const FARTHEST = 0.05;
const APART = 26;
const EDGE = 26;
/** Between a mark and the next one out, where they are few and far. */
const STEP = 34;
/** Marks that turn by this never line up in spokes. */
const TURN = Math.PI * (3 - Math.sqrt(5));

const radiusFor = (count: number) =>
  EDGE + STEP * Math.sqrt(Math.max(0, count - 0.5));

/** Around the middle in a spiral, the first inmost, all with about the same room. */
function spiral(count: number, { x, y }: Point): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const far = count === 1 ? 0 : STEP * Math.sqrt(i + 0.5);
    return {
      x: x + far * Math.cos(i * TURN),
      y: y + far * Math.sin(i * TURN),
    };
  });
}

interface Row {
  items: number[];
  width: number;
  height: number;
}

function rowsWithin(
  wide: number,
  widths: readonly number[],
  radii: readonly number[],
  head: number,
): Row[] {
  const rows: Row[] = [];
  widths.forEach((width, i) => {
    const row = rows.at(-1);
    const height = 2 * radii[i]! + head;
    if (row && row.width + APART + width <= wide) {
      row.items.push(i);
      row.width += APART + width;
      row.height = Math.max(row.height, height);
    } else rows.push({ items: [i], width, height });
  });
  return rows;
}

const sheetOf = (rows: readonly Row[]) => ({
  width: Math.max(...rows.map(({ width }) => width)),
  height: rows.reduce((sum, { height }) => sum + height + APART, -APART),
});

/** A cluster to place; its name does not grow or shrink with the drawing. */
export interface DiscGroup {
  /** How many marks it has. */
  count: number;
  /** The room of its name, on the screen. */
  name: { width: number; height: number };
}

/** The best rows if the sheet is seen at `zoom`, and the zoom at which it just fits. */
function rowsAt(
  groups: readonly DiscGroup[],
  size: { width: number; height: number },
  zoom: number,
) {
  const aspect = size.width / size.height;
  const head = Math.max(...groups.map(({ name }) => name.height)) / zoom;
  const radii = groups.map(({ count }) => radiusFor(count));
  const widths = groups.map(({ name }, i) =>
    Math.max(name.width / zoom, 2 * radii[i]!),
  );
  // Each row can only end after a disc, so few widths make a difference: the one that shows
  // the sheet largest is taken.
  let best: Row[] = [];
  let least = Number.POSITIVE_INFINITY;
  const narrowest = Math.max(...widths);
  const widest = widths.reduce((sum, width) => sum + width + APART, 0);
  for (let step = 0; step <= 60; step += 1) {
    const rows = rowsWithin(
      narrowest + ((widest - narrowest) * step) / 60,
      widths,
      radii,
      head,
    );
    const { width, height } = sheetOf(rows);
    const high = Math.max(width / aspect, height);
    if (high < least) {
      least = high;
      best = rows;
    }
  }
  return { rows: best, radii, widths, head, fits: size.height / least };
}

/** @param size The sheet to fill, on the screen. */
export function discLayout(
  groups: readonly DiscGroup[],
  size: { width: number; height: number },
): Discs {
  if (!groups.length) return { discs: [], places: [] };
  // The further away it is seen, the more room the names take in it: the nearest that fits.
  let zoom = NEAREST;
  let found = rowsAt(groups, size, zoom);
  while (found.fits < zoom && zoom > FARTHEST) {
    zoom *= 0.94;
    found = rowsAt(groups, size, zoom);
  }
  const { rows, radii, widths, head } = found;
  const { width: sheet } = sheetOf(rows);
  const discs: Disc[] = [];
  let top = 0;
  for (const { items, width, height } of rows) {
    // What a row leaves free goes between its discs, and not all to its end.
    const gap = APART + Math.min(80, (sheet - width) / (items.length + 1));
    let x = (sheet - width - (gap - APART) * (items.length - 1)) / 2;
    for (const i of items) {
      discs[i] = {
        x: x + widths[i]! / 2,
        y: top + head + (height - head) / 2,
        radius: radii[i]!,
        width: widths[i]!,
        head,
      };
      x += widths[i]! + gap;
    }
    top += height + APART;
  }
  return {
    discs,
    places: groups.map(({ count }, i) => spiral(count, discs[i]!)),
  };
}
