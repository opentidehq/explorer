import { boundsOf, middleY, type Box, type Point } from "@/lib/graph/geometry";
import { spaceOut } from "@/lib/graph/spacing";

/**
 * A layered drawing: boxes in columns, links running to the right, as few crossings as a few
 * sweeps can find. The same input always gives the same picture.
 */

export interface LayeredNode {
  id: string;
  column: number;
  height: number;
}

export interface LayeredLink {
  id: string;
  source: string;
  target: string;
}

export interface LayeredLayout {
  boxes: Map<string, Box>;
  /** Places on the way of a link that passes other columns, by its id. */
  via: Map<string, Point[]>;
  bounds: Box;
}

export interface LayeredSizes {
  width: number;
  /** Between columns, and between the boxes of one. */
  gapX: number;
  gapY: number;
}

/** A box, or the place where a long link passes a column. */
interface Cell {
  /** Null for a place on a link's way. */
  id: string | null;
  height: number;
  left: Cell[];
  right: Cell[];
  at: number;
  y: number;
}

/** What a passing link takes up between two boxes. */
const PASSING = 6;
const SWEEPS = 24;
const SETTLING = 30;

/** Pairs of links between two neighbouring columns that cross. */
function crossingsBetween(column: readonly Cell[], count: number): number {
  // Links in the order they leave; each crosses the earlier ones that arrive below it.
  const tree = Array.from({ length: count + 1 }, () => 0);
  let seen = 0;
  let crossings = 0;
  for (const cell of column) {
    const ends = cell.right.map(({ at }) => at);
    for (const end of ends) {
      let upTo = 0;
      for (let i = end + 1; i > 0; i -= i & -i) upTo += tree[i]!;
      crossings += seen - upTo;
    }
    for (const end of ends) {
      for (let i = end + 1; i <= count; i += i & -i) tree[i]! += 1;
      seen += 1;
    }
  }
  return crossings;
}

function crossingsIn(columns: readonly Cell[][]): number {
  let sum = 0;
  for (let i = 0; i + 1 < columns.length; i += 1) {
    sum += crossingsBetween(columns[i]!, columns[i + 1]!.length);
  }
  return sum;
}

function number(column: Cell[]): void {
  column.forEach((cell, at) => {
    cell.at = at;
  });
}

/** Each cell to the average place of its neighbours on one side; one without any stays. */
function sortBy(column: Cell[], side: "left" | "right"): void {
  const wish = new Map(
    column.map((cell) => {
      const others = cell[side];
      return [
        cell,
        others.length
          ? others.reduce((sum, { at }) => sum + at, 0) / others.length
          : null,
      ];
    }),
  );
  const moving = column.filter((cell) => wish.get(cell) !== null);
  moving.sort((a, b) => wish.get(a)! - wish.get(b)! || a.at - b.at);
  let next = 0;
  for (let i = 0; i < column.length; i += 1) {
    if (wish.get(column[i]!) !== null) {
      column[i] = moving[next]!;
      next += 1;
    }
  }
  number(column);
}

/** How many links of `a` cross those of `b` while `a` is above, less those when it is below. */
function gain(a: Cell, b: Cell): number {
  let net = 0;
  for (const side of ["left", "right"] as const) {
    for (const { at: from } of a[side]) {
      for (const { at: to } of b[side]) net += Math.sign(from - to);
    }
  }
  return net;
}

/** Neighbours trade places while that takes a crossing away. */
function trade(columns: readonly Cell[][]): void {
  for (let round = 0; round < 4; round += 1) {
    let better = false;
    for (const column of columns) {
      for (let i = 0; i + 1 < column.length; i += 1) {
        const a = column[i]!;
        const b = column[i + 1]!;
        if (gain(a, b) <= 0) continue;
        column[i] = b;
        column[i + 1] = a;
        b.at = i;
        a.at = i + 1;
        better = true;
      }
    }
    if (!better) return;
  }
}

/** Trading compares every link of two cells with every other: too many for a large drawing. */
const TRADED = 400;

function reduceCrossings(columns: Cell[][]): void {
  const small = columns.reduce((n, column) => n + column.length, 0) <= TRADED;
  let best = crossingsIn(columns);
  let kept = columns.map((column) => [...column]);
  for (let sweep = 0; sweep < SWEEPS && best > 0; sweep += 1) {
    if (sweep % 2 === 0) {
      for (let i = 1; i < columns.length; i += 1) sortBy(columns[i]!, "left");
    } else {
      for (let i = columns.length - 2; i >= 0; i -= 1) {
        sortBy(columns[i]!, "right");
      }
    }
    if (small) trade(columns);
    const now = crossingsIn(columns);
    if (now < best) {
      best = now;
      kept = columns.map((column) => [...column]);
    }
  }
  kept.forEach((column, i) => {
    columns[i] = column;
    number(column);
  });
}

/** Long links straight, boxes level with what they are linked to. */
function settle(columns: readonly Cell[][], gap: number): void {
  for (const column of columns) {
    spaceOut(
      column.map(({ height }) => ({ wish: 0, height, weight: 1 })),
      gap,
    ).forEach((y, i) => {
      column[i]!.y = y;
    });
  }
  for (let round = 0; round < SETTLING; round += 1) {
    const order = round % 2 === 0 ? columns : columns.toReversed();
    for (const column of order) {
      const places = spaceOut(
        column.map(({ id, height, y, left, right }) => {
          let sum = 0;
          let weight = 0;
          for (const other of [...left, ...right]) {
            // Two places on one link's way: a kink there helps nobody.
            const pull = id === null && other.id === null ? 8 : 1;
            sum += other.y * pull;
            weight += pull;
          }
          return {
            wish: weight ? sum / weight : y,
            height,
            weight: weight || 0.1,
          };
        }),
        gap,
      );
      places.forEach((y, i) => {
        column[i]!.y = y;
      });
    }
  }
}

/** Links that do not run to the right are left to the caller, who knows what they mean. */
export function layeredLayout(
  nodes: readonly LayeredNode[],
  links: readonly LayeredLink[],
  { width, gapX, gapY }: LayeredSizes,
): LayeredLayout {
  const numbers = [...new Set(nodes.map(({ column }) => column))].toSorted(
    (a, b) => a - b,
  );
  const first = numbers[0] ?? 0;
  const columns: Cell[][] = Array.from(
    { length: (numbers.at(-1) ?? 0) - first + 1 },
    () => [],
  );
  const put = (column: number, id: string | null, height: number): Cell => {
    const cells = columns[column - first]!;
    const cell: Cell = {
      id,
      height,
      left: [],
      right: [],
      at: cells.length,
      y: 0,
    };
    cells.push(cell);
    return cell;
  };
  const cells = new Map<string, { cell: Cell; column: number }>();
  for (const { id, column, height } of nodes) {
    cells.set(id, { cell: put(column, id, height), column });
  }
  const passing = new Map<string, Array<{ cell: Cell; column: number }>>();
  for (const { id, source, target } of links) {
    const from = cells.get(source);
    const to = cells.get(target);
    if (!from || !to || from.column >= to.column) continue;
    const way: Array<{ cell: Cell; column: number }> = [];
    let last = from.cell;
    for (let column = from.column + 1; column < to.column; column += 1) {
      const cell = put(column, null, PASSING);
      last.right.push(cell);
      cell.left.push(last);
      way.push({ cell, column });
      last = cell;
    }
    last.right.push(to.cell);
    to.cell.left.push(last);
    if (way.length) passing.set(id, way);
  }

  reduceCrossings(columns);
  settle(columns, gapY);

  const left = (column: number) => column * (width + gapX);
  const boxes = new Map<string, Box>();
  for (const [id, { cell, column }] of cells) {
    boxes.set(id, {
      x: left(column),
      y: cell.y - cell.height / 2,
      width,
      height: cell.height,
    });
  }
  const via = new Map<string, Point[]>();
  for (const [id, way] of passing) {
    via.set(
      id,
      way.flatMap(({ cell, column }) => [
        { x: left(column), y: cell.y },
        { x: left(column) + width, y: cell.y },
      ]),
    );
  }
  return { boxes, via, bounds: boundsOf(boxes.values()) };
}

/** The layout moved so that the middle of one box is at a height, for a steady drawing. */
export function levelWith(
  layout: LayeredLayout,
  id: string,
  y = 0,
): LayeredLayout {
  const box = layout.boxes.get(id);
  if (!box) return layout;
  const by = y - middleY(box);
  const moved = <T extends Point>(point: T): T => ({
    ...point,
    y: point.y + by,
  });
  return {
    boxes: new Map([...layout.boxes].map(([key, b]) => [key, moved(b)])),
    via: new Map([...layout.via].map(([key, way]) => [key, way.map(moved)])),
    bounds: moved(layout.bounds),
  };
}
