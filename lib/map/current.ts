/** The current of the map: lines that run across the water and bend round every mark. */

export interface Obstacle {
  x: number;
  y: number;
  radius: number;
}

export interface Current {
  /** `x, y` of every point, line after line. */
  points: Float32Array;
  lines: number;
  /** Points in a line. */
  steps: number;
}

const CELL = 48;
const STEP = 11;
const MOST_STEPS = 220;
const MOST_LINES = 600;
/** Where a line starts and ends, outside the picture. */
const OUTSIDE = 40;

/** Marks by the square they are in, as linked lists in two arrays. */
function grid(marks: readonly Obstacle[], width: number, height: number) {
  const across = Math.ceil(width / CELL) + 2;
  const down = Math.ceil(height / CELL) + 2;
  const first = new Int32Array(across * down).fill(-1);
  const next = new Int32Array(marks.length).fill(-1);
  marks.forEach(({ x, y }, i) => {
    const column = Math.floor(x / CELL) + 1;
    const row = Math.floor(y / CELL) + 1;
    if (column < 0 || row < 0 || column >= across || row >= down) return;
    const cell = row * across + column;
    next[i] = first[cell]!;
    first[cell] = i;
  });
  return { across, down, first, next };
}

/** How much a uniform flow turns aside at a point, round the marks near it. */
function turnedAside(
  x: number,
  y: number,
  vertical: boolean,
  marks: readonly Obstacle[],
  { across, down, first, next }: ReturnType<typeof grid>,
): number {
  const column = Math.floor(x / CELL) + 1;
  const row = Math.floor(y / CELL) + 1;
  let push = 0;
  for (let r = Math.max(0, row - 1); r <= Math.min(down - 1, row + 1); r += 1) {
    const from = Math.max(0, column - 1);
    const to = Math.min(across - 1, column + 1);
    for (let c = from; c <= to; c += 1) {
      for (let i = first[r * across + c]!; i >= 0; i = next[i]!) {
        const mark = marks[i]!;
        const dx = x - mark.x;
        const dy = y - mark.y;
        // The flow round a cylinder: along it, and across it.
        const along = vertical ? dy : dx;
        const beside = vertical ? dx : dy;
        const wall = (mark.radius * 1.55) ** 2;
        const square = Math.max(wall, along * along + beside * beside);
        push += (-2 * wall * along * beside) / (square * square);
      }
    }
  }
  return Math.max(-1.1, Math.min(1.1, push));
}

export function currentAround(
  marks: readonly Obstacle[],
  {
    width,
    height,
    vertical,
    gap = 9,
  }: { width: number; height: number; vertical: boolean; gap?: number },
): Current {
  const along = (vertical ? height : width) + OUTSIDE * 2;
  const beside = vertical ? width : height;
  const steps = Math.min(MOST_STEPS, Math.max(2, Math.ceil(along / STEP)));
  const step = along / (steps - 1);
  const lines = Math.max(8, Math.min(MOST_LINES, Math.round(beside / gap)));
  const points = new Float32Array(steps * lines * 2);
  const near = grid(marks, width, height);
  for (let line = 0; line < lines; line += 1) {
    const home = ((line + 0.5) / lines) * beside;
    let q = home;
    for (let i = 0; i < steps; i += 1) {
      const p = i * step - OUTSIDE;
      const x = vertical ? q : p;
      const y = vertical ? p : q;
      const at = (line * steps + i) * 2;
      points[at] = x;
      points[at + 1] = y;
      q +=
        step * turnedAside(x, y, vertical, marks, near) +
        Math.sin(p * 0.011 + line * 0.7) * 0.8 +
        // Back to its own course once it is past.
        (home - q) * 0.035;
    }
  }
  return { points, lines, steps };
}
