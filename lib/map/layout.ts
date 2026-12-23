import type { Detection } from "@/lib/explorer/detection";

/**
 * Where every object stands on the map. A column is a group of the library's list, as wide as
 * what is in it; inside it the marks float apart, those that lead to one another at the same
 * height, so a chain reads across. Few enough, and each stands in a row with its name.
 */

export interface MapItem {
  id: string;
  detection: Detection;
  /** Its size among the others: 1 is a high criticality. */
  weight: number;
  /** The objects it is linked to, on the map or not. */
  links: readonly string[];
}

export interface MapGroup {
  key: string;
  label: string;
  items: readonly MapItem[];
}

export interface MapMark {
  id: string;
  x: number;
  y: number;
  radius: number;
  detection: Detection;
}

export interface MapName {
  id: string;
  x: number;
  y: number;
  width: number;
  /** Lines it may take: two where the rows are high enough. */
  lines: 1 | 2;
}

export interface MapHeading {
  key: string;
  label: string;
  count: number;
  x: number;
  y: number;
  /** As wide as it may be, where its column is narrower than its text could be. */
  width: number | null;
}

export interface MapLayout {
  marks: MapMark[];
  /** A name beside each mark, when there is room for all of them. */
  names: MapName[];
  headings: MapHeading[];
  /** Taller than the view on a narrow screen, where the map scrolls. */
  height: number;
  /** The water runs down rather than across. */
  vertical: boolean;
}

export interface MapSize {
  width: number;
  height: number;
  /** The width of a text in the headings' font. */
  measure: (text: string) => number;
}

/** The key of the column that the smallest groups share. */
export const OTHERS = "\0others";

/** Under this width the groups are bands under one another. */
const NARROW = 560;
/** Under this one too, unless every group has room for a column. */
const MIDDLING = 960;
const SIDE = 16;
const BOTTOM = 14;
/** Headings stand in up to three lines, so that neighbours do not run into each other. */
const HEADING_LINE = 24;
const HEADING_GAP = 14;
/** More names than this are a list, and the list does that better. */
const MOST_NAMES = 90;
const NAME_WIDTH = 170;
const NAME_ROW = 44;

/** Passes that pull linked marks to one height; the largest maps settle for fewer. */
function passes(count: number): number {
  return count > 1500 ? 3 : 12;
}

/** Each mark's height in its column, from 0 to 1. */
function courses(groups: readonly MapGroup[]): Map<string, number> {
  const columnOf = new Map<string, number>();
  groups.forEach(({ items }, column) => {
    for (const { id } of items) columnOf.set(id, column);
  });
  const height = new Map<string, number>();
  const spread = (ids: readonly string[]) => {
    ids.forEach((id, i) => height.set(id, (i + 0.5) / ids.length));
  };
  const linked = groups.map(({ items }, column) =>
    items.map(({ id, links }) => ({
      id,
      others: links.filter((link) => {
        const other = columnOf.get(link);
        return other !== undefined && other !== column;
      }),
    })),
  );

  // The most linked start in the middle, where a chain has the shortest way.
  for (const members of linked) {
    const middle: string[] = [];
    members
      .toSorted((a, b) => b.others.length - a.others.length)
      .forEach(({ id }, i) => {
        if (i % 2) middle.push(id);
        else middle.unshift(id);
      });
    spread(middle);
  }
  const rounds = passes(columnOf.size);
  for (let round = 0; round < rounds; round += 1) {
    for (const members of round % 2 ? linked : linked.toReversed()) {
      const wanted = members.map(({ id, others }) => {
        const own = height.get(id)!;
        if (!others.length) {
          // Nothing to follow: out of the way of those that do.
          return { id, at: own + (own - 0.5) * 0.25 };
        }
        const mean =
          others.reduce((sum, other) => sum + height.get(other)!, 0) /
          others.length;
        return { id, at: mean * 0.8 + own * 0.2 };
      });
      spread(wanted.toSorted((a, b) => a.at - b.at).map(({ id }) => id));
    }
  }
  return height;
}

export function mapLayout(
  groups: readonly MapGroup[],
  size: MapSize,
): MapLayout {
  const filled = groups.filter(({ items }) => items.length);
  const vertical =
    size.width < NARROW ||
    (size.width < MIDDLING && filled.length > mostColumns(size.width));
  if (!filled.length) {
    return {
      marks: [],
      names: [],
      headings: [],
      height: size.height,
      vertical,
    };
  }
  const course = courses(filled);
  const byCourse = (items: readonly MapItem[]) =>
    items.toSorted((a, b) => course.get(a.id)! - course.get(b.id)!);
  if (vertical) {
    return namedBands(filled, size, byCourse) ?? bands(filled, size, byCourse);
  }
  return (
    named(filled, size, byCourse) ??
    packed(filled, size, byCourse) ??
    columns(gathered(filled, size.width), size, byCourse)
  );
}

/** The narrowest a column can be and still have its heading near it. */
const LEAST_COLUMN = 58;

function mostColumns(width: number): number {
  return Math.max(3, Math.floor((width - SIDE * 2) / LEAST_COLUMN));
}

/** More groups than the view has room for: the smallest share the last column. */
function gathered(groups: readonly MapGroup[], width: number): MapGroup[] {
  const most = mostColumns(width);
  if (groups.length <= most) return [...groups];
  const kept = new Set(
    groups
      .toSorted((a, b) => b.items.length - a.items.length)
      .slice(0, most - 1),
  );
  const rest = groups.filter((group) => !kept.has(group));
  return [
    ...groups.filter((group) => kept.has(group)),
    {
      key: OTHERS,
      label: `${rest.length} more groups`,
      items: rest.flatMap(({ items }) => items),
    },
  ];
}

type Ordered = (items: readonly MapItem[]) => MapItem[];

/** Rows of marks with their names, when every one of them fits. */
function named(
  groups: readonly MapGroup[],
  { width, height }: MapSize,
  ordered: Ordered,
): MapLayout | null {
  const count = groups.reduce((sum, { items }) => sum + items.length, 0);
  if (count > MOST_NAMES) return null;
  const top = HEADING_GAP + HEADING_LINE + 6;
  const room = height - top - BOTTOM;
  const most = Math.max(1, Math.floor(room / NAME_ROW));
  const columnsOf = groups.map(({ items }) => Math.ceil(items.length / most));
  const total = columnsOf.reduce((a, b) => a + b, 0);
  const each = Math.min(440, (width - SIDE * 2) / total);
  if (each < NAME_WIDTH) return null;

  const tallest = Math.max(
    ...groups.map(({ items }, i) => Math.ceil(items.length / columnsOf[i]!)),
  );
  const row = Math.min(64, room / tallest);
  // What the columns leave over goes between the groups.
  const slack = Math.min(
    80,
    (width - SIDE * 2 - each * total) / Math.max(1, groups.length - 1),
  );
  const marks: MapMark[] = [];
  const names: MapName[] = [];
  const headings: MapHeading[] = [];
  let x = SIDE;
  groups.forEach(({ key, label, items }, group) => {
    const wide = columnsOf[group]! * each;
    headings.push({
      key,
      label,
      count: items.length,
      x,
      y: HEADING_GAP,
      width: wide - 12,
    });
    const rows = Math.ceil(items.length / columnsOf[group]!);
    ordered(items).forEach(({ id, detection, weight }, i) => {
      const left = x + Math.floor(i / rows) * each;
      const y = top + ((i % rows) + 0.5) * row;
      const radius = 13 * Math.min(1.25, Math.max(0.7, weight));
      marks.push({ id, x: left + 18, y, radius, detection });
      names.push({ id, x: left + 42, y, width: each - 54, lines: 2 });
    });
    x += wide + slack;
  });
  return { marks, names, headings, height, vertical: false };
}

const PACKED_WIDTH = 210;
const PACKED_ROW = 32;
const PACKED_HEADING = HEADING_LINE + 4;
/** A finger's room. */
const BAND_ROW = 40;
const BAND_GAP = 10;
/** Rows a heading must have under it before the column ends. */
const TOGETHER = 2;

/** More groups than columns: one after another, as text runs down the columns of a page. */
function packed(
  groups: readonly MapGroup[],
  { width, height }: MapSize,
  ordered: Ordered,
): MapLayout | null {
  const count = groups.reduce((sum, { items }) => sum + items.length, 0);
  if (count > MOST_NAMES) return null;
  const across = Math.floor((width - SIDE * 2) / PACKED_WIDTH);
  const each = (width - SIDE * 2) / across;
  const bottom = height - BOTTOM;
  const marks: MapMark[] = [];
  const names: MapName[] = [];
  const headings: MapHeading[] = [];
  let column = 0;
  let y = HEADING_GAP;
  for (const { key, label, items } of groups) {
    const least =
      PACKED_HEADING + Math.min(TOGETHER, items.length) * PACKED_ROW;
    if (y > HEADING_GAP && y + least > bottom) {
      column += 1;
      y = HEADING_GAP;
    }
    headings.push({
      key,
      label,
      count: items.length,
      x: SIDE + column * each,
      y,
      width: each - 12,
    });
    y += PACKED_HEADING;
    for (const { id, detection, weight } of ordered(items)) {
      if (y + PACKED_ROW > bottom) {
        column += 1;
        // Level with the first row of the other columns.
        y = HEADING_GAP + PACKED_HEADING;
      }
      const left = SIDE + column * each;
      const middle = y + PACKED_ROW / 2;
      const radius = 9.5 * Math.min(1.2, Math.max(0.75, weight));
      marks.push({ id, x: left + 14, y: middle, radius, detection });
      names.push({ id, x: left + 32, y: middle, width: each - 42, lines: 1 });
      y += PACKED_ROW;
    }
    y += 16;
  }
  return column < across
    ? { marks, names, headings, height, vertical: false }
    : null;
}

interface Column extends MapHeading {
  /** The width of its text. */
  text: number;
}

/** Moves the headings of a line apart, as little as it takes; null when they cannot fit. */
function apart(line: readonly Column[], width: number): number[] | null {
  const space = width - line.reduce((sum, { text }) => sum + text + 10, 0);
  if (space < 0) return null;
  const at = line.map(({ x }) => x);
  for (let round = 0; round < 40; round += 1) {
    for (let i = 1; i < at.length; i += 1) {
      const over = at[i - 1]! + line[i - 1]!.text + 10 - at[i]!;
      if (over <= 0) continue;
      at[i - 1]! -= over / 2;
      at[i]! += over / 2;
    }
    at[0] = Math.max(8, at[0]!);
    const last = at.length - 1;
    at[last] = Math.min(width - 8 - line[last]!.text, at[last]!);
  }
  return at;
}

/** The headings over their columns, on as few lines as keeps each near its own. */
function placeHeadings(all: readonly Column[], width: number): number {
  for (const lines of [1, 2, 3]) {
    const rows = Array.from({ length: lines }, (_, line) =>
      all.filter((_heading, i) => i % lines === line),
    ).filter((line) => line.length);
    const places = rows.map((line) => apart(line, width));
    const strays = rows.some((line, r) =>
      line.some(({ x }, i) => Math.abs((places[r]?.[i] ?? -1e9) - x) > 40),
    );
    if (strays && lines < 3) continue;
    rows.forEach((line, r) => {
      line.forEach((heading, i) => {
        heading.x = places[r]?.[i] ?? heading.x;
        heading.y = HEADING_GAP + r * HEADING_LINE;
      });
    });
    return rows.length;
  }
  return 1;
}

/** The golden angle's share: marks placed by it never line up. */
const SCATTER = 0.618034;
const NEIGHBOURS = 12;

interface Floating {
  item: MapItem;
  /** From the middle of its column. */
  x: number;
  y: number;
  radius: number;
}

/** Marks that overlap push each other away, the smaller one further. */
function separate(marks: Floating[], halfWidth: number, halfHeight: number) {
  const rounds = marks.length > 150 ? 6 : 60;
  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < marks.length; i += 1) {
      const a = marks[i]!;
      const end = Math.min(marks.length, i + NEIGHBOURS);
      for (let j = i + 1; j < end; j += 1) {
        const b = marks[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 0.01;
        const wanted = (a.radius + b.radius) * 1.2 + 2;
        if (distance >= wanted) continue;
        const push = ((wanted - distance) / distance) * 0.84;
        const share = b.radius / (a.radius + b.radius);
        a.x -= dx * push * share;
        a.y -= dy * push * share;
        b.x += dx * push * (1 - share);
        b.y += dy * push * (1 - share);
      }
      const maxX = Math.max(0, halfWidth - a.radius - 2);
      const maxY = Math.max(0, halfHeight - a.radius);
      a.x = Math.max(-maxX, Math.min(maxX, a.x));
      a.y = Math.max(-maxY, Math.min(maxY, a.y));
    }
  }
}

function columns(
  groups: readonly MapGroup[],
  { width, height, measure }: MapSize,
  ordered: Ordered,
): MapLayout {
  const areas = groups.map(({ items }) =>
    items.reduce((sum, { weight }) => sum + weight ** 2, 0),
  );
  const shares = areas.map((area) => Math.sqrt(area) + 0.9);
  const whole = shares.reduce((a, b) => a + b, 0);
  const widths = shares.map((share) => (share / whole) * (width - SIDE * 2));

  let left = SIDE;
  const centers: number[] = [];
  const headings: Column[] = groups.map(({ key, label, items }, i) => {
    const center = left + widths[i]! / 2;
    centers.push(center);
    left += widths[i]!;
    const text = measure(`${label} ${items.length}`);
    return {
      key,
      label,
      count: items.length,
      x: center - text / 2,
      y: 0,
      width: null,
      text,
    };
  });
  const lines = placeHeadings(headings, width);
  const top = HEADING_GAP + lines * HEADING_LINE + 6;
  // A window lower than its headings has no room at all, and a root of less is no number.
  const room = Math.max(1, height - top - BOTTOM);

  const scale = Math.max(
    4,
    Math.min(
      60,
      ...groups.map((_, i) =>
        Math.sqrt(((widths[i]! - 6) * room * 0.8) / Math.max(1, areas[i]!)),
      ),
    ),
  );
  const unit = Math.min(20, scale * 0.42);
  const most = Math.max(...groups.map(({ items }) => items.length));
  const marks: MapMark[] = [];
  groups.forEach(({ items }, group) => {
    const half = widths[group]! / 2;
    const count = items.length;
    const tall = room * (0.34 + 0.66 * Math.sqrt(count / most));
    const floating = ordered(items).map((item, i): Floating => {
      const radius = unit * item.weight;
      if (count === 1) return { item, radius, x: 0, y: 0 };
      const across = ((i * SCATTER + 0.31) % 1) - 0.5;
      return {
        item,
        radius,
        x: across * 2 * Math.max(0, half - radius - 2),
        y: ((i + 0.5) / count - 0.5) * (tall - radius * 2),
      };
    });
    separate(floating, half, room / 2);
    for (const { item, x, y, radius } of floating) {
      marks.push({
        id: item.id,
        x: centers[group]! + x,
        y: top + room / 2 + y,
        radius,
        detection: item.detection,
      });
    }
  });
  return {
    marks,
    names: [],
    headings,
    height,
    vertical: false,
  };
}

/** Bands of few enough marks: rows with their names, as many in a line as there is room for. */
function namedBands(
  groups: readonly MapGroup[],
  { width, height }: MapSize,
  ordered: Ordered,
): MapLayout | null {
  const count = groups.reduce((sum, { items }) => sum + items.length, 0);
  if (count > MOST_NAMES) return null;
  const most = Math.max(1, Math.floor((width - SIDE * 2) / PACKED_WIDTH));
  const tall = groups.reduce(
    (sum, { items }) =>
      sum + PACKED_HEADING + items.length * BAND_ROW + BAND_GAP,
    8,
  );
  // Whole names one under another while they all fit, and side by side when they do not.
  const across = tall <= height ? 1 : most;
  const each = (width - SIDE * 2) / across;
  const marks: MapMark[] = [];
  const names: MapName[] = [];
  const headings: MapHeading[] = [];
  let y = 8;
  for (const { key, label, items } of groups) {
    headings.push({
      key,
      label,
      count: items.length,
      x: SIDE,
      y,
      width: width - SIDE * 2,
    });
    y += PACKED_HEADING;
    ordered(items).forEach(({ id, detection, weight }, i) => {
      const left = SIDE + (i % across) * each;
      const middle = y + (Math.floor(i / across) + 0.5) * BAND_ROW;
      const radius = 11 * Math.min(1.25, Math.max(0.75, weight));
      marks.push({ id, x: left + 16, y: middle, radius, detection });
      names.push({ id, x: left + 38, y: middle, width: each - 48, lines: 2 });
    });
    y += Math.ceil(items.length / across) * BAND_ROW + BAND_GAP;
  }
  return {
    marks,
    names,
    headings,
    height: Math.max(height, y),
    vertical: true,
  };
}

/** On a narrow screen the water runs down, and a group is a band across it. */
function bands(
  groups: readonly MapGroup[],
  { width, height }: MapSize,
  ordered: Ordered,
): MapLayout {
  const count = groups.reduce((sum, { items }) => sum + items.length, 0);
  const unit = count > 1200 ? 6 : count > 500 ? 8 : count > 60 ? 10 : 15;
  const marks: MapMark[] = [];
  const headings: MapHeading[] = [];
  let y = 8;
  for (const { key, label, items } of groups) {
    headings.push({
      key,
      label,
      count: items.length,
      x: SIDE,
      y,
      width: width - SIDE * 2,
    });
    y += HEADING_LINE + 6;
    let x = SIDE;
    let line = 0;
    for (const { id, detection, weight } of ordered(items)) {
      const radius = unit * weight;
      const step = radius * 2.35 + 1;
      if (x + step > width - SIDE && x > SIDE) {
        y += line;
        x = SIDE;
        line = 0;
      }
      marks.push({ id, x: x + radius, y: y + unit * 1.3, radius, detection });
      x += step;
      line = Math.max(line, unit * 2.7);
    }
    y += line + 14;
  }
  return {
    marks,
    names: [],
    headings,
    height: Math.max(height, y),
    vertical: true,
  };
}
