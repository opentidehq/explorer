/**
 * A drawing of one connected cluster in which its structure shows: what is linked is near,
 * hubs stand free, names do not cover each other, and an attack still runs to the right.
 * Forces, worked out here because the explorer has no graph library; no chance is involved,
 * so the same cluster always looks the same.
 */

export interface ForceCluster {
  /** The room each needs, its name included; its middle is what is placed. */
  widths: Float32Array;
  heights: Float32Array;
  /** How many steps of the attack come before each: where it starts from the left. */
  ranks: Float32Array;
  /** Pairs of indexes, source then target. */
  links: Uint32Array;
  /** Per link: 1 when its target belongs to the right of its source. */
  ordered: Uint8Array;
}

/** Clusters up to this size compare every pair; larger ones look at far groups as one. */
const EXACT = 300;
const REPULSION = 21000;
/** How far a repulsion is felt at all. */
const FAR = 700;
const LINK_LENGTH = 46;
/** How far to the right of its source a target should be. */
const AHEAD = 44;
/** Names are wider than high: the drawing is worked out for squares, then pulled wide. */
const WIDE = 1.7;
/** A group this small for its distance counts as one body (Barnes–Hut). */
const THETA = 0.9;

function ticksFor(count: number): number {
  return count <= EXACT ? 420 : count <= 1500 ? 220 : 130;
}

/** The same numbers with room for more. */
function whole(from: Int32Array, length: number): Int32Array<ArrayBuffer> {
  const to = new Int32Array(length);
  to.set(from);
  return to;
}

const cellKey = (cx: number, cy: number) => cx * 73_856_093 + cy * 19_349_663;

/** Bodies by quarters of the plane, in flat arrays: rebuilt every tick. */
class Quadtree {
  private child = new Int32Array(0);
  private body = new Int32Array(0);
  private next = new Int32Array(0);
  private mass = new Float64Array(0);
  private sumX = new Float64Array(0);
  private sumY = new Float64Array(0);
  private cells = 0;
  private left = 0;
  private top = 0;
  private size = 1;

  constructor(private readonly count: number) {
    this.reserve(count * 4 + 16);
    this.next = new Int32Array(count);
  }

  private reserve(cells: number): void {
    const real = (from: Float64Array) => {
      const to = new Float64Array(cells);
      to.set(from);
      return to;
    };
    this.child = whole(this.child, cells * 4);
    this.body = whole(this.body, cells);
    this.mass = real(this.mass);
    this.sumX = real(this.sumX);
    this.sumY = real(this.sumY);
  }

  private cell(): number {
    if (this.cells >= this.body.length) this.reserve(this.body.length * 2);
    const at = this.cells;
    this.cells += 1;
    this.child.fill(0, at * 4, at * 4 + 4);
    // Bodies are kept as their index plus one, so that zero is nobody.
    this.body[at] = 0;
    this.mass[at] = 0;
    this.sumX[at] = 0;
    this.sumY[at] = 0;
    return at;
  }

  build(x: Float64Array, y: Float64Array): void {
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    this.left = Number.POSITIVE_INFINITY;
    this.top = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.count; i += 1) {
      this.left = Math.min(this.left, x[i]!);
      this.top = Math.min(this.top, y[i]!);
      right = Math.max(right, x[i]!);
      bottom = Math.max(bottom, y[i]!);
    }
    this.size = Math.max(right - this.left, bottom - this.top, 1) * 1.001;
    this.cells = 0;
    this.cell();
    for (let i = 0; i < this.count; i += 1) this.insert(i, x, y);
  }

  private insert(i: number, x: Float64Array, y: Float64Array): void {
    let at = 0;
    let left = this.left;
    let top = this.top;
    let half = this.size / 2;
    this.next[i] = 0;
    for (let depth = 0; ; depth += 1) {
      this.mass[at]! += 1;
      this.sumX[at]! += x[i]!;
      this.sumY[at]! += y[i]!;
      if (this.mass[at] === 1) {
        this.body[at] = i + 1;
        return;
      }
      const other = this.body[at]! - 1;
      if (other >= 0) {
        // Two in one place, or nearly: they share the cell.
        if (depth > 40) {
          this.next[i] = other + 1;
          this.body[at] = i + 1;
          return;
        }
        this.body[at] = 0;
        const down = this.down(at, x[other]!, y[other]!, left, top, half);
        this.mass[down] = 1;
        this.sumX[down] = x[other]!;
        this.sumY[down] = y[other]!;
        this.body[down] = other + 1;
      }
      const to = this.down(at, x[i]!, y[i]!, left, top, half);
      if (x[i]! >= left + half) left += half;
      if (y[i]! >= top + half) top += half;
      half /= 2;
      at = to;
    }
  }

  private down(
    at: number,
    x: number,
    y: number,
    left: number,
    top: number,
    half: number,
  ): number {
    const slot =
      at * 4 + (x >= left + half ? 1 : 0) + (y >= top + half ? 2 : 0);
    let to = this.child[slot]!;
    if (!to) {
      to = this.cell();
      this.child[slot] = to;
    }
    return to;
  }

  private readonly stack: number[] = [];

  /** Push body `i` away from every other. */
  repel(
    i: number,
    x: Float64Array,
    y: Float64Array,
    push: (dx: number, dy: number, mass: number) => void,
  ): void {
    const { stack } = this;
    stack.length = 0;
    stack.push(0, this.size);
    while (stack.length) {
      const size = stack.pop()!;
      const at = stack.pop()!;
      const mass = this.mass[at]!;
      const body = this.body[at]!;
      if (body) {
        for (let other = body; other; other = this.next[other - 1]!) {
          if (other - 1 !== i)
            push(x[i]! - x[other - 1]!, y[i]! - y[other - 1]!, 1);
        }
        continue;
      }
      const dx = x[i]! - this.sumX[at]! / mass;
      const dy = y[i]! - this.sumY[at]! / mass;
      const far = dx * dx + dy * dy;
      if (size * size < THETA * THETA * far) {
        push(dx, dy, mass);
        continue;
      }
      for (let quarter = 0; quarter < 4; quarter += 1) {
        const child = this.child[at * 4 + quarter]!;
        if (child) stack.push(child, size / 2);
      }
    }
  }
}

/** Boxes that cover each other step aside, the shorter way, until none do. */
function separate(
  x: Float64Array,
  y: Float64Array,
  widths: Float32Array,
  heights: Float32Array,
  rounds: number,
): void {
  const count = x.length;
  let cell = 1;
  for (let i = 0; i < count; i += 1) {
    cell = Math.max(cell, widths[i]!, heights[i]!);
  }
  for (let round = 0; round < rounds; round += 1) {
    const grid = new Map<number, number[]>();
    for (let i = 0; i < count; i += 1) {
      const at = cellKey(Math.floor(x[i]! / cell), Math.floor(y[i]! / cell));
      const list = grid.get(at);
      if (list) list.push(i);
      else grid.set(at, [i]);
    }
    let moved = false;
    for (let i = 0; i < count; i += 1) {
      const cx = Math.floor(x[i]! / cell);
      const cy = Math.floor(y[i]! / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx += 1) {
        for (let gy = cy - 1; gy <= cy + 1; gy += 1) {
          for (const j of grid.get(cellKey(gx, gy)) ?? []) {
            if (j <= i) continue;
            const dx = x[j]! - x[i]!;
            const dy = y[j]! - y[i]!;
            const overX = (widths[i]! + widths[j]!) / 2 - Math.abs(dx);
            const overY = (heights[i]! + heights[j]!) / 2 - Math.abs(dy);
            if (overX <= 0 || overY <= 0) continue;
            moved = true;
            // A little more than needed, so that this ends.
            if (overY * WIDE <= overX) {
              const by = (overY / 2 + 0.5) * (dy < 0 ? -1 : 1);
              y[i]! -= by;
              y[j]! += by;
            } else {
              const by = (overX / 2 + 0.5) * (dx < 0 ? -1 : 1);
              x[i]! -= by;
              x[j]! += by;
            }
          }
        }
      }
    }
    if (!moved) return;
  }
}

/** Where the middle of each stands: `x0, y0, x1, y1, …`. */
export function forceLayout({
  widths,
  heights,
  ranks,
  links,
  ordered,
}: ForceCluster): Float32Array {
  const count = widths.length;
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const vx = new Float64Array(count);
  const vy = new Float64Array(count);
  const degree = new Float64Array(count);
  for (const end of links) degree[end]! += 1;
  // Steps of the attack from left to right, and in each step one under the other.
  const inRank = new Map<number, number>();
  for (let i = 0; i < count; i += 1) {
    const rank = ranks[i]!;
    const at = inRank.get(rank) ?? 0;
    inRank.set(rank, at + 1);
    x[i] = rank * AHEAD * 0.7;
    // Above and below in turn, never two at one height.
    y[i] = (at % 2 ? 1 : -1) * Math.ceil(at / 2) * 46 + (i % 7);
  }

  const ticks = ticksFor(count);
  const tree = count > EXACT ? new Quadtree(count) : null;
  let alpha = 1;
  const cooling = 0.02 ** (1 / ticks);
  for (let tick = 0; tick < ticks; tick += 1) {
    alpha *= cooling;
    // Links pull, more gently at a hub, which would otherwise be pulled by all at once.
    for (let l = 0; l < ordered.length; l += 1) {
      const s = links[2 * l]!;
      const t = links[2 * l + 1]!;
      let dx = x[t]! + vx[t]! - x[s]! - vx[s]!;
      let dy = y[t]! + vy[t]! - y[s]! - vy[s]!;
      const long = Math.hypot(dx, dy) || 1;
      const least = Math.min(degree[s]!, degree[t]!);
      const length = LINK_LENGTH + 4 * Math.min(12, least);
      const pull = ((long - length) / long) * alpha * (0.9 / Math.sqrt(least));
      dx *= pull;
      dy *= pull;
      const share = degree[s]! / (degree[s]! + degree[t]!);
      vx[t]! -= dx * share;
      vy[t]! -= dy * share;
      vx[s]! += dx * (1 - share);
      vy[s]! += dy * (1 - share);
      if (ordered[l]) {
        const short = AHEAD - (x[t]! - x[s]!);
        if (short > 0) {
          const by = short * 0.22 * Math.max(alpha, 0.08);
          vx[t]! += by * share;
          vx[s]! -= by * (1 - share);
        }
      }
    }
    // Everything pushes everything else away, a hub most of all: its links need the room.
    const push = (i: number) => (dx: number, dy: number, mass: number) => {
      const near = Math.max(dx * dx + dy * dy, 100);
      if (near > FAR * FAR) return;
      const by =
        (REPULSION * mass * Math.min(3, 0.8 + degree[i]! * 0.12) * alpha) /
        near /
        Math.sqrt(near);
      // In the same place: apart by their numbers.
      vx[i]! += (dx || (i % 2) - 0.5) * by;
      vy[i]! += (dy || (i % 3) - 1) * by;
    };
    if (tree) {
      tree.build(x, y);
      for (let i = 0; i < count; i += 1) tree.repel(i, x, y, push(i));
    } else {
      for (let i = 0; i < count; i += 1) {
        const away = push(i);
        for (let j = 0; j < count; j += 1) {
          if (j !== i) away(x[i]! - x[j]!, y[i]! - y[j]!, 1);
        }
      }
    }
    for (let i = 0; i < count; i += 1) {
      // Wider than high, as screens are.
      vx[i]! -= x[i]! * 0.006 * alpha;
      vy[i]! -= y[i]! * 0.03 * alpha;
      vx[i]! *= 0.62;
      vy[i]! *= 0.62;
      x[i]! += vx[i]!;
      y[i]! += vy[i]!;
    }
  }
  for (let i = 0; i < count; i += 1) x[i]! *= WIDE;
  separate(x, y, widths, heights, count > 2000 ? 60 : 200);

  const places = new Float32Array(2 * count);
  for (let i = 0; i < count; i += 1) {
    places[2 * i] = x[i]!;
    places[2 * i + 1] = y[i]!;
  }
  return places;
}
