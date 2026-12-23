import { boundsOf, type Box } from "@/lib/graph/geometry";
import {
  linksOf,
  ORDER_RELATIONS,
  otherEnd,
  RELATIONS,
  type GraphLink,
  type Relation,
  type RelationGraph,
} from "@/lib/graph/relations";
import { spaceOut } from "@/lib/graph/spacing";
import type { ObjectType } from "@/lib/opentide/types";

/**
 * One object and what is around it, as columns: what comes before it on its left, what comes
 * after it and what detects it on its right, its forms over and under it. Every object stands
 * where the one that brought it in put it, so opening one more leaves the others in place.
 */

/** What a neighbour is to the object that brings it in. */
const AROUND_ROLES = [
  "before",
  "threat",
  "form",
  "variant",
  "with",
  "after",
  "objective",
  "signal",
  "rule",
] as const;
export type AroundRole = (typeof AROUND_ROLES)[number];

export interface AroundNode {
  id: string;
  column: number;
  /** The object that brought it in; null for the centre. */
  owner: string | null;
  /** Neighbours not in the picture. */
  hidden: number;
  /** Its neighbours were asked for. */
  expanded: boolean;
}

/** The neighbours of one object in one role. */
export interface AroundGroup {
  /** `owner:role`. */
  key: string;
  owner: string;
  role: AroundRole;
  column: number;
  ids: string[];
  /** Left out: a group shows as many as its limit. */
  more: number;
  /** Of them, those that come both before and after: they are drawn once. */
  both: number;
  /** Detection stops here: no objective for a threat, or no rule for an objective. */
  missing?: boolean;
}

export interface AroundModel {
  centre: string;
  nodes: ReadonlyMap<string, AroundNode>;
  groups: readonly AroundGroup[];
  /** Every link between two objects in the picture. */
  links: readonly GraphLink[];
}

export interface AroundOptions {
  centre: string;
  /** Objects whose neighbours are shown too, in the order they were opened. */
  expanded: readonly string[];
  typeOf: (id: string) => ObjectType;
  shows: (relation: Relation) => boolean;
  showsType: (type: ObjectType) => boolean;
  compare: (a: string, b: string) => number;
  /** How many of a group to show. */
  limit: (key: string) => number;
  /** Only what is linked to the centre itself, without the rest of its detection. */
  near?: boolean;
  /** Whether nothing carries detection on from an object that something should. */
  stops: (id: string) => boolean;
}

/** The relation a link is drawn as: the first one shown, or none. */
export function drawnAs(
  { relations }: GraphLink,
  shows: (relation: Relation) => boolean,
): Relation | null {
  return relations.find(shows) ?? null;
}

const STEP: Record<AroundRole, -1 | 0 | 1> = {
  before: -1,
  threat: -1,
  form: 0,
  variant: 0,
  with: 0,
  after: 1,
  objective: 1,
  signal: 1,
  rule: 1,
};

function roleOf(
  relation: Relation,
  out: boolean,
  type: ObjectType,
): { role: AroundRole; step: -1 | 0 | 1 } {
  const at = (role: AroundRole) => ({ role, step: STEP[role] });
  switch (relation) {
    case "precedes":
    case "enables":
      return at(out ? "after" : "before");
    case "form":
      return at(out ? "form" : "variant");
    case "with":
      return at("with");
    case "detected":
    case "partial":
      // Toward the rules on the right, toward the threats on the left.
      return { role: type, step: out ? 1 : -1 };
  }
}

const TYPED: ReadonlySet<AroundRole> = new Set(["objective", "signal", "rule"]);

/** So few more than the limit are shown too, rather than a button that says so. */
const SPARE = 2;

interface Neighbour {
  id: string;
  relation: Relation;
  role: AroundRole;
  step: -1 | 0 | 1;
  out: boolean;
  /** An attack goes there and comes from there. */
  both: boolean;
}

/** Each neighbour once, by the strongest link to it. */
function neighbours(
  graph: RelationGraph,
  id: string,
  { typeOf, shows, showsType, compare }: AroundOptions,
): Neighbour[] {
  const found = new Map<string, Neighbour>();
  const rank = ({ relation }: Neighbour) => RELATIONS.indexOf(relation);
  for (const link of linksOf(graph, id)) {
    const relation = drawnAs(link, shows);
    const other = otherEnd(link, id);
    if (!relation || !showsType(typeOf(other))) continue;
    const out = link.source === id;
    const next: Neighbour = {
      id: other,
      relation,
      out,
      ...roleOf(relation, out, typeOf(other)),
      both: false,
    };
    const known = found.get(other);
    if (known) {
      next.both =
        known.both ||
        (known.out !== out &&
          ORDER_RELATIONS.has(relation) &&
          ORDER_RELATIONS.has(known.relation));
    }
    if (
      !known ||
      rank(next) < rank(known) ||
      (rank(next) === rank(known) && out)
    ) {
      found.set(other, next);
    } else known.both = next.both;
  }
  return [...found.values()].toSorted(
    (a, b) =>
      AROUND_ROLES.indexOf(a.role) - AROUND_ROLES.indexOf(b.role) ||
      rank(a) - rank(b) ||
      compare(a.id, b.id),
  );
}

export function aroundModel(
  graph: RelationGraph,
  options: AroundOptions,
): AroundModel {
  const { centre, shows } = options;
  const columns = new Map<string, { column: number; owner: string | null }>([
    [centre, { column: 0, owner: null }],
  ]);
  const groups = new Map<string, AroundGroup>();

  /** Bring in the neighbours of an object that are not there yet. */
  const open = (id: string, wanted: (n: Neighbour) => boolean): Neighbour[] => {
    const { column } = columns.get(id)!;
    const added: Neighbour[] = [];
    const found = neighbours(graph, id, options).filter(
      (neighbour) => !columns.has(neighbour.id) && wanted(neighbour),
    );
    const sizes = new Map<string, number>();
    // A signal's parent signal and its child signals are one role on two sides.
    const keyOf = ({ role, step }: Neighbour) =>
      `${id}:${step < 0 && STEP[role] > 0 ? "up-" : ""}${role}`;
    for (const neighbour of found) {
      const key = keyOf(neighbour);
      sizes.set(key, (sizes.get(key) ?? 0) + 1);
    }
    for (const neighbour of found) {
      const { role, step } = neighbour;
      const key = keyOf(neighbour);
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          owner: id,
          role,
          column: column + step,
          ids: [],
          more: 0,
          both: 0,
        };
        groups.set(key, group);
      }
      if (neighbour.both) group.both += 1;
      const limit = options.limit(key);
      if (group.ids.length >= limit && sizes.get(key)! > limit + SPARE) {
        group.more += 1;
        continue;
      }
      group.ids.push(neighbour.id);
      columns.set(neighbour.id, { column: column + step, owner: id });
      added.push(neighbour);
    }
    return added;
  };

  const first = open(centre, () => true);
  // Detection is read as a whole: from the threats down to the rules, whichever is the centre.
  // What an objective borrows is shown and not followed: its rules are not this one's.
  for (const out of options.near ? [] : [true, false]) {
    const follow = first.filter(
      (n) => n.relation === "detected" && n.out === out,
    );
    for (const { id } of follow) {
      follow.push(
        ...open(
          id,
          (n) =>
            (n.relation === "detected" || n.relation === "partial") &&
            n.out === out,
        ).filter((n) => n.relation === "detected"),
      );
    }
  }
  for (const id of options.expanded) {
    if (columns.has(id)) open(id, () => true);
  }

  if (shows("detected")) {
    for (const [id, { column, owner }] of columns) {
      const type = options.typeOf(id);
      // Said once where it matters: for the object in the middle, and along its detection.
      if (type === "threat" ? id !== centre : owner && column <= 0) continue;
      if (options.near && id !== centre) continue;
      const role =
        type === "threat" ? "objective" : type === "objective" ? "rule" : null;
      if (!role || !options.showsType(role) || !options.stops(id)) continue;
      const key = `${id}:missing`;
      groups.set(key, {
        key,
        owner: id,
        role,
        column: column + 1,
        ids: [],
        more: 0,
        both: 0,
        missing: true,
      });
    }
  }

  const expanded = new Set(options.expanded);
  const nodes = new Map<string, AroundNode>();
  const links = new Set<GraphLink>();
  for (const [id, { column, owner }] of columns) {
    let hidden = 0;
    for (const link of linksOf(graph, id)) {
      if (!drawnAs(link, shows)) continue;
      const other = otherEnd(link, id);
      if (columns.has(other)) links.add(link);
    }
    for (const { id: other } of neighbours(graph, id, options)) {
      if (!columns.has(other)) hidden += 1;
    }
    nodes.set(id, { id, column, owner, hidden, expanded: expanded.has(id) });
  }
  return {
    centre,
    nodes,
    groups: [...groups.values()],
    links: [...links],
  };
}

/* Where everything stands ---------------------------------------------------------------- */

export interface AroundSizes {
  /** Of a box; those under another one in a column are narrower by `indent`. */
  width: number;
  gapX: number;
  gapY: number;
  indent: number;
  /** The height of a box, once its name is wrapped to a width. */
  heightOf: (id: string, width: number) => number;
}

export interface AroundLayout {
  boxes: ReadonlyMap<string, Box>;
  /** Headings of the groups around the centre, and of its detection. */
  titles: ReadonlyArray<{ group: AroundGroup; box: Box }>;
  /** Where the rest of a group can be asked for. */
  mores: ReadonlyArray<{ group: AroundGroup; box: Box }>;
  /** Where detection stops. */
  gaps: ReadonlyArray<{ group: AroundGroup; box: Box }>;
  bounds: Box;
}

const TITLE = 22;
const MORE = 28;
const MISSING = 34;
/** Between the last box of a group and the heading of the next. */
const APART = 14;

interface Row {
  kind: "node" | "title" | "more" | "missing";
  id: string;
  group: AroundGroup | null;
  indent: number;
  /** From the top of its block. */
  top: number;
  height: number;
}

/** What one object brings into one column: it stands or moves as a whole. */
interface Block {
  owner: string | null;
  rows: Row[];
  height: number;
  /** What is level with its owner, from the top of the block. */
  level: number;
  /** Where its middle is. */
  y: number;
}

export function aroundLayout(
  model: AroundModel,
  { width, gapX, gapY, indent, heightOf }: AroundSizes,
): AroundLayout {
  const { centre, nodes } = model;
  const groupsOf = new Map<string, AroundGroup[]>();
  for (const group of model.groups) {
    const list = groupsOf.get(group.owner);
    if (list) list.push(group);
    else groupsOf.set(group.owner, [group]);
  }
  /** The centre's own groups are named, and those that carry its detection on. */
  const named = ({ owner, role, ids, more }: AroundGroup): boolean =>
    (owner === centre || !nodes.get(owner)!.expanded) &&
    // The card of one objective, signal or rule says itself that it is one.
    (ids.length + more > 1 || !TYPED.has(role));

  const block = (owner: string | null, fill: (rows: Rows) => void): Block => {
    const rows = new Rows(gapY);
    fill(rows);
    const own = rows.list.find(
      (row) => row.kind === "node" && row.id === centre,
    );
    const top = rows.list.find((row) => row.kind !== "title")?.top ?? 0;
    return {
      owner,
      rows: rows.list,
      height: rows.height,
      level:
        owner === null && own
          ? own.top + own.height / 2
          : (top + rows.height) / 2,
      y: 0,
    };
  };
  const addNode = (rows: Rows, id: string, depth: number) => {
    rows.add("node", id, null, depth, heightOf(id, width - depth * indent));
    if (id === centre) return;
    for (const group of groupsOf.get(id) ?? []) {
      if (group.column === nodes.get(id)!.column) {
        addGroup(rows, group, depth + 1);
      }
    }
  };
  const addGroup = (rows: Rows, group: AroundGroup, depth: number) => {
    if (group.missing) {
      rows.add("missing", group.key, group, depth, MISSING);
      return;
    }
    if (named(group)) rows.add("title", group.key, group, depth, TITLE);
    for (const id of group.ids) addNode(rows, id, depth);
    if (group.more) rows.add("more", group.key, group, depth, MORE);
  };

  const columns = new Map<number, Block[]>();
  const yOf = new Map<string, number>();
  const place = (list: Block[]) => {
    for (const { rows, height, y } of list) {
      for (const row of rows) {
        if (row.kind === "node") {
          yOf.set(row.id, y - height / 2 + row.top + row.height / 2);
        }
      }
    }
  };
  /** Its middle, when what is level with its owner is. */
  const wishOf = ({ owner, height, level }: Block) =>
    (owner === null ? 0 : yOf.get(owner)!) + height / 2 - level;
  const space = (list: Block[], fixed: Block) => {
    spaceOut(
      list.map((item) => ({
        wish: wishOf(item),
        height: item.height,
        weight: item === fixed ? 1e6 : item.owner === centre ? 20 : 1,
      })),
      APART,
    ).forEach((y, i) => {
      list[i]!.y = y;
    });
    place(list);
  };

  const middle = block(null, (rows) => {
    const own = groupsOf.get(centre) ?? [];
    const beside = own.filter(({ column }) => column === 0);
    for (const group of beside) {
      if (group.role === "form") addGroup(rows, group, 0);
    }
    addNode(rows, centre, 0);
    for (const group of beside) {
      if (group.role !== "form") addGroup(rows, group, 1);
    }
  });
  columns.set(0, [middle]);
  middle.y = wishOf(middle);
  place([middle]);

  // Outward, one step of links after the other.
  let round = [middle];
  while (round.length) {
    const next: Block[] = [];
    const touched = new Set<number>();
    for (const { rows } of round) {
      for (const row of rows) {
        if (row.kind !== "node") continue;
        const { column } = nodes.get(row.id)!;
        for (const side of [-1, 1]) {
          const groups = (groupsOf.get(row.id) ?? []).filter(
            (group) => group.column === column + side,
          );
          if (!groups.length) continue;
          const made = block(row.id, (to) => {
            for (const group of groups) addGroup(to, group, 0);
          });
          made.y = wishOf(made);
          const list = columns.get(column + side) ?? [];
          columns.set(column + side, list);
          list.push(made);
          touched.add(column + side);
          next.push(made);
        }
      }
    }
    for (const column of touched) {
      const list = columns.get(column)!;
      list.sort((a, b) => a.y - b.y);
      space(list, middle);
    }
    round = next;
  }
  // What came in last can have moved an object that others are level with.
  const outward = [...columns.keys()].toSorted(
    (a, b) => Math.abs(a) - Math.abs(b),
  );
  for (let i = 0; i < 3; i += 1) {
    for (const column of outward) space(columns.get(column)!, middle);
  }

  const boxes = new Map<string, Box>();
  const titles: Array<{ group: AroundGroup; box: Box }> = [];
  const mores: Array<{ group: AroundGroup; box: Box }> = [];
  const gaps: Array<{ group: AroundGroup; box: Box }> = [];
  for (const [column, blocks] of columns) {
    for (const { rows, height, y } of blocks) {
      for (const row of rows) {
        const box: Box = {
          x: column * (width + gapX) + row.indent * indent,
          y: y - height / 2 + row.top,
          width: width - row.indent * indent,
          height: row.height,
        };
        if (row.kind === "node") boxes.set(row.id, box);
        else {
          const list = { title: titles, more: mores, missing: gaps }[row.kind];
          list.push({ group: row.group!, box });
        }
      }
    }
  }
  return {
    boxes,
    titles,
    mores,
    gaps,
    bounds: boundsOf([
      ...boxes.values(),
      ...[...titles, ...mores, ...gaps].map(({ box }) => box),
    ]),
  };
}

/** The rows of a block, one under the other. */
class Rows {
  readonly list: Row[] = [];
  height = 0;

  constructor(private readonly gap: number) {}

  add(
    kind: Row["kind"],
    id: string,
    group: AroundGroup | null,
    indent: number,
    height: number,
  ): void {
    const last = this.list.at(-1);
    const space = !last
      ? 0
      : kind === "title" || kind === "missing"
        ? APART
        : last.kind === "title"
          ? 2
          : this.gap;
    const top = this.height + space;
    this.list.push({ kind, id, group, indent, top, height });
    this.height = top + height;
  }
}

/* The trail ------------------------------------------------------------------------------ */

/** The objects walked through, in order; going back to one takes off what came after it. */
export function walkedTo(
  trail: readonly string[],
  id: string,
): readonly string[] {
  if (trail.at(-1) === id) return trail;
  const at = trail.lastIndexOf(id);
  return at < 0 ? [...trail, id] : trail.slice(0, at + 1);
}
