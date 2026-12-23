/** Shapes of the graph's layouts, in the layout's own units: pixels at a zoom of one. */

export interface Point {
  x: number;
  y: number;
}

/** `x` and `y` are its top left corner. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const middleX = ({ x, width }: Box) => x + width / 2;
export const middleY = ({ y, height }: Box) => y + height / 2;

export function boundsOf(boxes: Iterable<Box>): Box {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const { x, y, width, height } of boxes) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  return left > right
    ? { x: 0, y: 0, width: 0, height: 0 }
    : { x: left, y: top, width: right - left, height: bottom - top };
}

export function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

export function grown(box: Box, by: number): Box {
  return {
    x: box.x - by,
    y: box.y - by,
    width: box.width + 2 * by,
    height: box.height + 2 * by,
  };
}

export function contains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/* How links are drawn --------------------------------------------------------------------- */

/** A start, then for each piece of the line its two handles and its end (cubic Bézier). */
export type Curve = readonly number[];

/** How far a line that turns round reaches out from the boxes it joins. */
const TURN = 34;

/** From one point to the next, leaving and arriving level. */
function level(curve: number[], to: Point): void {
  const x = curve.at(-2)!;
  const y = curve.at(-1)!;
  const reach = (to.x - x) / 2;
  curve.push(x + reach, y, to.x - reach, to.y, to.x, to.y);
}

/**
 * The line of a link: out of the source's right side and into the target's left, the way an
 * attack runs. Between two boxes of one column it turns round beside them, and a link that
 * leads back leaves on the left. `via` are places on the way that keep it off other boxes.
 */
export function curveBetween(
  source: Box,
  target: Box,
  via: readonly Point[] = [],
): Curve {
  const from = { left: source.x, right: source.x + source.width };
  const to = { left: target.x, right: target.x + target.width };
  const start = middleY(source);
  const end = middleY(target);
  if (from.right <= to.left) {
    const curve = [from.right, start];
    for (const point of via) level(curve, point);
    level(curve, { x: to.left, y: end });
    return curve;
  }
  if (to.right <= from.left) {
    const curve = [from.left, start];
    level(curve, { x: to.right, y: end });
    return curve;
  }
  const out = Math.max(from.right, to.right);
  // The further apart, the wider the turn, so that several of them can be told apart.
  const turn = out + TURN + Math.min(40, Math.abs(end - start) / 12);
  return [from.right, start, turn, start, turn, end, to.right, end];
}

/** A straight piece of a curve: its handles are its ends. */
const straight = (ax: number, ay: number, bx: number, by: number) => [
  ax,
  ay,
  bx,
  by,
  bx,
  by,
];

/** The line that ties a form to what it is a form of: down the left side, as in a file tree. */
export function treeCurve(top: Box, under: Box): Curve {
  const x = Math.min(top.x, under.x) - 12;
  const from = middleY(top);
  const to = middleY(under);
  return [
    top.x,
    from,
    ...straight(top.x, from, x, from),
    ...straight(x, from, x, to),
    ...straight(x, to, under.x, to),
  ];
}

/** Points along a curve, close enough together to measure to and to draw arrows by. */
export function pointsOn(curve: Curve, steps = 12): Point[] {
  const points: Point[] = [{ x: curve[0]!, y: curve[1]! }];
  for (let at = 2; at + 5 < curve.length; at += 6) {
    const { x, y } = points.at(-1)!;
    const [ax, ay, bx, by, cx, cy] = curve.slice(at, at + 6) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const s = 1 - t;
      points.push({
        x:
          s * s * s * x +
          3 * s * s * t * ax +
          3 * s * t * t * bx +
          t * t * t * cx,
        y:
          s * s * s * y +
          3 * s * s * t * ay +
          3 * s * t * t * by +
          t * t * t * cy,
      });
    }
  }
  return points;
}

/** How far a point is from a curve. */
export function distanceTo(curve: Curve, { x, y }: Point): number {
  const points = pointsOn(curve);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const long = dx * dx + dy * dy;
    const t = long
      ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / long))
      : 0;
    best = Math.min(best, Math.hypot(a.x + t * dx - x, a.y + t * dy - y));
  }
  return best;
}
