import { middleX, middleY, type Box } from "@/lib/graph/geometry";

export type Direction = "left" | "right" | "up" | "down";

export const ARROWS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

/**
 * Where an arrow key goes from one box: to the nearest one it is linked to on that side.
 * Along a column (`up`, `down`), where links rarely run, to the next box; on a side without
 * a linked one, to the nearest that is there at all, so that everything can be reached.
 */
export function walkFrom(
  boxes: ReadonlyMap<string, Box>,
  linked: ReadonlySet<string>,
  from: string,
  direction: Direction,
  /** No columns: links run every way, so they come first every way. */
  free = false,
): string | null {
  const start = boxes.get(from);
  if (!start) return null;
  const x = middleX(start);
  const y = middleY(start);
  const vertical = direction === "up" || direction === "down";
  let best: string | null = null;
  let bestAt = Number.POSITIVE_INFINITY;
  for (const [id, box] of boxes) {
    if (id === from) continue;
    const dx = middleX(box) - x;
    const dy = middleY(box) - y;
    const ahead = { left: -dx, right: dx, up: -dy, down: dy }[direction];
    const aside = Math.abs(vertical ? dx : dy);
    if (ahead < 1) continue;
    if (free && aside > ahead * 1.2) continue;
    // In a column the next one is meant, not one a little lower in another column.
    if (!free && (vertical ? aside > start.width / 2 : aside > ahead * 6)) {
      continue;
    }
    const at =
      ahead +
      aside * 2 +
      ((vertical && !free) || linked.has(id) ? 0 : LINK_FIRST);
    if (at < bestAt) {
      bestAt = at;
      best = id;
    }
  }
  return best;
}

/** Any linked box on a side comes before one that is not linked. */
const LINK_FIRST = 100_000;
