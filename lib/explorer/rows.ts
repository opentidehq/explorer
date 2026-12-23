import type { LibraryGroup, LibraryRow } from "@/lib/explorer/library";

/**
 * Where the rows of a long list are, so that only those in sight are drawn. Rows and headings
 * have fixed heights, so a place is arithmetic and nothing has to be measured.
 */
export interface ListLayout {
  groups: ReadonlyArray<{
    group: LibraryGroup;
    top: number;
    height: number;
    /** The rows shown under the heading: none when it is folded. */
    rows: readonly LibraryRow[];
    /** The height of its heading: 0 without one. */
    heading: number;
    /** Rows in the groups above it. */
    before: number;
  }>;
  /** Every shown row's top, by the object's id. */
  tops: ReadonlyMap<string, number>;
  /** The ids of the shown rows, in order. */
  ids: readonly string[];
  first: string | null;
  height: number;
  rowHeight: number;
  count: number;
}

export function listLayout(
  groups: readonly LibraryGroup[],
  collapsed: ReadonlySet<string>,
  rowHeight: number,
  headingHeight: number,
): ListLayout {
  const tops = new Map<string, number>();
  const ids: string[] = [];
  let top = 0;
  const placed = groups.map((group) => {
    const heading = group.label ? headingHeight : 0;
    const rows = collapsed.has(group.key) ? [] : group.rows;
    const before = ids.length;
    rows.forEach(({ summary }, i) => {
      ids.push(summary.uuid);
      tops.set(summary.uuid, top + heading + i * rowHeight);
    });
    const height = heading + rows.length * rowHeight;
    const place = { group, top, height, rows, heading, before };
    top += height;
    return place;
  });
  return {
    groups: placed,
    tops,
    ids,
    first: ids[0] ?? null,
    height: top,
    rowHeight,
    count: ids.length,
  };
}

/** Rows drawn above and below those in sight, so that a scroll finds them there. */
const SPARE = 10;

/** The groups in sight, each with the slice of its rows that is. */
export function visibleRows(
  { groups, rowHeight }: ListLayout,
  scrollTop: number,
  height: number,
) {
  const start = scrollTop - SPARE * rowHeight;
  const end = scrollTop + height + SPARE * rowHeight;
  return groups
    .filter((place) => place.top < end && place.top + place.height > start)
    .map(({ group, top, height: tall, rows, heading, before }) => {
      const first = top + heading;
      return {
        group,
        top,
        height: tall,
        before,
        from: Math.max(0, Math.floor((start - first) / rowHeight)),
        to: Math.max(
          0,
          Math.min(rows.length, Math.ceil((end - first) / rowHeight)),
        ),
      };
    });
}
