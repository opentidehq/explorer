/** Which names to write beside their marks, and on which side: as many as fit. */

export interface Labelled {
  id: string;
  /** The middle of the mark on the screen. */
  x: number;
  y: number;
  radius: number;
  /** Of the name. */
  width: number;
  height: number;
}

export type LabelSide = "under" | "over" | "right" | "left";

export interface Label {
  id: string;
  side: LabelSide;
  /** The top left corner of the name. */
  left: number;
  top: number;
}

export interface LabelRoom {
  width: number;
  height: number;
}

type Edges = [left: number, top: number, right: number, bottom: number];

const SIDES: readonly LabelSide[] = ["under", "right", "left", "over"];
const CELL = 64;
const GAP = 2;
/** The most important names may cover a small mark rather than be left out; not each other's. */
const FIRST = 12;

function edgesOn(
  side: LabelSide,
  { x, y, radius, width, height }: Labelled,
): Edges {
  const [left, top] = {
    under: [x - width / 2, y + radius + GAP],
    over: [x - width / 2, y - radius - GAP - height],
    right: [x + radius + GAP, y - height / 2],
    left: [x - radius - GAP - width, y - height / 2],
  }[side] as [number, number];
  return [left, top, left + width, top + height];
}

/** What is taken on the screen, by squares of it. */
class Taken {
  private readonly squares = new Map<number, Edges[]>();

  private forEach(
    [left, top, right, bottom]: Edges,
    visit: (square: number) => boolean | void,
  ): boolean {
    for (
      let x = Math.floor(left / CELL);
      x <= Math.floor(right / CELL);
      x += 1
    ) {
      for (
        let y = Math.floor(top / CELL);
        y <= Math.floor(bottom / CELL);
        y += 1
      ) {
        if (visit(x * 100_003 + y)) return true;
      }
    }
    return false;
  }

  add(edges: Edges): void {
    this.forEach(edges, (square) => {
      const list = this.squares.get(square);
      if (list) list.push(edges);
      else this.squares.set(square, [edges]);
    });
  }

  has(edges: Edges): boolean {
    const [left, top, right, bottom] = edges;
    return this.forEach(edges, (square) =>
      (this.squares.get(square) ?? []).some(
        ([l, t, r, b]) => right > l && left < r && bottom > t && top < b,
      ),
    );
  }
}

/**
 * @param marks The most important first: each name takes the first side of its mark that is
 * free.
 * @param always These are written whatever they cover.
 */
export function chosenLabels(
  marks: readonly Labelled[],
  sight: LabelRoom,
  always: ReadonlySet<string>,
  most: number,
): Label[] {
  const names = new Taken();
  const spots = new Taken();
  const seen = marks.filter(
    ({ x, y, width, height, radius }) =>
      x + width + radius > 0 &&
      y + height + radius > 0 &&
      x - width - radius < sight.width &&
      y - height - radius < sight.height,
  );
  const hubs = new Taken();
  seen.forEach(({ x, y, radius }, i) => {
    const edges: Edges = [x - radius, y - radius, x + radius, y + radius];
    spots.add(edges);
    if (i < FIRST) hubs.add(edges);
  });
  const chosen: Label[] = [];
  seen.forEach((mark, i) => {
    if (chosen.length >= most) return;
    const free = (side: LabelSide, overMarks: boolean) => {
      const edges = edgesOn(side, mark);
      return !names.has(edges) && !(overMarks ? hubs : spots).has(edges);
    };
    const side =
      SIDES.find((s) => free(s, false)) ??
      (i < FIRST || always.has(mark.id)
        ? SIDES.find((s) => free(s, true))
        : undefined) ??
      (always.has(mark.id) ? "under" : undefined);
    if (!side) return;
    const edges = edgesOn(side, mark);
    names.add(edges);
    chosen.push({ id: mark.id, side, left: edges[0], top: edges[1] });
  });
  return chosen;
}
