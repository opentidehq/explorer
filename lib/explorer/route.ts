import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import { OBJECT_TYPES, type ObjectType } from "@/lib/opentide/types";
import { UUID_RE } from "@/lib/opentide/uuid";

/**
 * The explorer's addresses. The window has a view (the library's list, the ATT&CK matrix, …)
 * and, beside it, at most one thing open: an object, a technique, a log source or the list
 * behind a number. The address holds both, so a link shows its reader the same window.
 *
 * An open object is the path, `/rules/<uuid>/`, which the build writes a page for; the view
 * beside it is then in `in` and the view's own parameters. Without one the path is the
 * view's: `/`, `/graph/`, `/attack/`, `/coverage/`, `/visibility/`, `/checks/`.
 */

export const VIEWS = [
  "library",
  "graph",
  "attack",
  "coverage",
  "visibility",
  "checks",
] as const;
export type ViewName = (typeof VIEWS)[number];

/** The library as rows of names, or as marks in the water. */
export const LAYOUTS = ["list", "map"] as const;
export type Layout = (typeof LAYOUTS)[number];

/** How the library groups what it shows: the list's headings, the map's columns. */
export const GROUPS = [
  "stage",
  "tactic",
  "objective",
  "detection",
  "criticality",
  "surface",
  "changed",
  "type",
  "none",
] as const;
export type Group = (typeof GROUPS)[number];

/**
 * What the library is ordered by. `best`: by name, and while words are searched the closest
 * match first, in one list without headings.
 */
export const SORTS = [
  "best",
  "name",
  "detection",
  "criticality",
  "changed",
] as const;
export type SortKey = (typeof SORTS)[number];
export interface Sort {
  key: SortKey;
  descending: boolean;
}

export const OBJECT_TABS = ["read", "links", "file"] as const;
export type ObjectTab = (typeof OBJECT_TABS)[number];

export const MATRICES = ["enterprise", "ics", "mobile"] as const;
export type Matrix = (typeof MATRICES)[number];

/** Which techniques the matrix shows. `rules`: those a rule looks for. */
export const ATTACK_SHOWS = [
  "used",
  "gaps",
  "detected",
  "rules",
  "all",
] as const;
export type AttackShow = (typeof ATTACK_SHOWS)[number];

/** What a technique's colour says. */
export const ATTACK_COLOURS = [
  "detection",
  "threats",
  "rules",
  "actors",
] as const;
export type AttackColour = (typeof ATTACK_COLOURS)[number];

/** The parts of the coverage view, each with a question of its own. */
export const COVERAGE_PARTS = ["standing", "next", "quality"] as const;
export type CoveragePart = (typeof COVERAGE_PARTS)[number];

/** What coverage is broken down by. */
export const DIMENSIONS = [
  "stage",
  "tactic",
  "actor",
  "surface",
  "platform",
  "criticality",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** What a threat to work on next is scored by (lib/explorer/coverage-next.ts). */
export const FACTORS = [
  "criticality",
  "chain",
  "actors",
  "techniques",
  "data",
] as const;
export type Factor = (typeof FACTORS)[number];

/** Which threats are ranked: all without a rule, or by whether an objective names them. */
export const NEXT_SHOWS = ["all", "none", "objective"] as const;
export type NextShow = (typeof NEXT_SHOWS)[number];

/** The parts of the Visibility view: the log sources; what signals and threats need; both crossed. */
export const VISIBILITY_PARTS = [
  "sources",
  "signals",
  "threats",
  "tactics",
] as const;
export type VisibilityPart = (typeof VISIBILITY_PARTS)[number];

/** A table's order by a column the view knows; null is the view's own. */
export interface ColumnSort {
  key: string;
  descending: boolean;
}

export interface AttackView {
  page: "attack";
  matrix: Matrix;
  layout: "matrix" | "list";
  /** Null: the gaps in the list, what is used in the matrix. */
  show: AttackShow | null;
  text: string;
  /** Only the techniques of one tactic, in the list. */
  tactic: string | null;
  colour: AttackColour;
  /** Only the rules on this platform count. */
  platform: string | null;
  /** Actors by name: what their threats use against what is detected. */
  actors: readonly string[];
}

export interface CoverageView {
  page: "coverage";
  part: CoveragePart;
  by: Dimension;
  /** The second dimension, for a cross table. */
  across: Dimension | null;
  sort: ColumnSort | null;
  /** Factors that do not count towards the score. */
  off: readonly Factor[];
  show: NextShow;
  /** The question of the quality part that is open; null is the first. */
  check: string | null;
}

export interface VisibilityView {
  page: "visibility";
  /** Null: the log sources, or what signals need where no source is known. */
  part: VisibilityPart | null;
}

export interface LibraryView {
  page: "library";
  query: string;
  /** The type listed, or every type. */
  show: ObjectType | "all";
  layout: Layout;
  group: Group;
  sort: Sort;
}

export type View =
  | LibraryView
  | { page: "graph" }
  | AttackView
  | CoverageView
  | VisibilityView
  /** `code`: the only finding code shown. */
  | { page: "checks"; code: string | null }
  | { page: "missing" };

export interface OpenObject {
  kind: "object";
  id: string;
  type: ObjectType;
  tab: ObjectTab;
  /** One-based line of the file to open at. */
  line: number | null;
}

export type Open =
  | OpenObject
  | { kind: "technique"; id: string }
  /** `key`: the log source as `system:name`. */
  | { kind: "source"; key: string }
  /** `key`: the objects a number counts, as lib/explorer/coverage-lists.ts names them. */
  | { kind: "list"; key: string };

export interface Route {
  view: View;
  open: Open | null;
}

export const LIBRARY: LibraryView = {
  page: "library",
  query: "",
  show: "threat",
  layout: "list",
  group: "stage",
  sort: { key: "best", descending: false },
};

export const ATTACK: AttackView = {
  page: "attack",
  matrix: "enterprise",
  layout: "matrix",
  show: null,
  text: "",
  tactic: null,
  colour: "detection",
  platform: null,
  actors: [],
};

export const COVERAGE: CoverageView = {
  page: "coverage",
  part: "standing",
  by: "stage",
  across: null,
  sort: null,
  off: [],
  show: "all",
  check: null,
};

export const VISIBILITY: VisibilityView = { page: "visibility", part: null };

export function openObject(
  type: ObjectType,
  id: string,
  options: { tab?: ObjectTab; line?: number | null } = {},
): OpenObject {
  return {
    kind: "object",
    id,
    type,
    tab: options.tab ?? "read",
    line: options.line ?? null,
  };
}

/** The library searched for `query`. */
export function searchView(
  query: string,
  show: LibraryView["show"] = "all",
): LibraryView {
  return { ...LIBRARY, query, show };
}

/** What a view opens on when only its name is known. */
export function viewNamed(page: ViewName): View {
  switch (page) {
    case "library":
      return LIBRARY;
    case "attack":
      return ATTACK;
    case "coverage":
      return COVERAGE;
    case "visibility":
      return VISIBILITY;
    case "graph":
      return { page };
    case "checks":
      return { page, code: null };
  }
}

export function basePath(): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  return base.endsWith("/") ? base.slice(0, -1) : base;
}

function oneOf<T extends string>(
  values: readonly T[],
  value: string | null,
): T | undefined {
  return values.find((known) => known === value);
}

const TYPE_OF_PLURAL = new Map(
  OBJECT_TYPES.map((type) => [TYPE_PLURALS[type], type]),
);

/** The part of the path after the base, without its slashes: `threats/<uuid>`. */
function pathWithin(pathname: string, base: string): string {
  const path =
    base && (pathname === base || pathname.startsWith(`${base}/`))
      ? pathname.slice(base.length)
      : pathname;
  return path.replace(/^\/+|\/+$/g, "");
}

function parseSort(value: string | null): Sort {
  const descending = value?.startsWith("-") ?? false;
  const key = oneOf(SORTS, descending ? value!.slice(1) : value);
  return key ? { key, descending } : LIBRARY.sort;
}

function parseColumnSort(value: string | null): ColumnSort | null {
  const descending = value?.startsWith("-") ?? false;
  const key = descending ? value!.slice(1) : value;
  return key ? { key, descending } : null;
}

function parseView(page: ViewName, params: URLSearchParams): View {
  switch (page) {
    case "library":
      return {
        page,
        query: params.get("q") ?? "",
        show:
          oneOf([...OBJECT_TYPES, "all"] as const, params.get("show")) ??
          LIBRARY.show,
        layout: oneOf(LAYOUTS, params.get("as")) ?? LIBRARY.layout,
        group: oneOf(GROUPS, params.get("by")) ?? LIBRARY.group,
        sort: parseSort(params.get("sort")),
      };
    case "attack":
      return {
        page,
        matrix: oneOf(MATRICES, params.get("matrix")) ?? ATTACK.matrix,
        layout: params.get("as") === "list" ? "list" : ATTACK.layout,
        show: oneOf(ATTACK_SHOWS, params.get("show")) ?? null,
        text: params.get("q") ?? "",
        tactic: params.get("tactic") || null,
        colour: oneOf(ATTACK_COLOURS, params.get("colour")) ?? ATTACK.colour,
        platform: params.get("platform") || null,
        actors: [...new Set(params.getAll("actor").filter(Boolean))],
      };
    case "coverage": {
      const by = oneOf(DIMENSIONS, params.get("by")) ?? COVERAGE.by;
      const across = oneOf(DIMENSIONS, params.get("across")) ?? null;
      const off = params.get("off")?.split(",") ?? [];
      return {
        page,
        part: oneOf(COVERAGE_PARTS, params.get("part")) ?? COVERAGE.part,
        by,
        across: across === by ? null : across,
        sort: parseColumnSort(params.get("sort")),
        off: FACTORS.filter((factor) => off.includes(factor)),
        show: oneOf(NEXT_SHOWS, params.get("show")) ?? COVERAGE.show,
        check: params.get("check") || null,
      };
    }
    case "visibility":
      return {
        page,
        part: oneOf(VISIBILITY_PARTS, params.get("part")) ?? null,
      };
    case "graph":
      return { page };
    case "checks":
      return { page, code: params.get("code") || null };
  }
}

const MISSING: Route = { view: { page: "missing" }, open: null };

/** Addresses of explorers before 1.0: `/?o=<uuid>`, `/?v=attack`, `/?v=visibility`. */
function legacyRoute(
  params: URLSearchParams,
  typeOf: (id: string) => ObjectType | null,
): Route | null {
  const page = oneOf(["attack", "visibility"] as const, params.get("v"));
  const id = params.get("o");
  if (!page && !id) return null;
  const view = parseView(page ?? "library", params);
  if (!id) return { view, open: null };
  const type = typeOf(id);
  return type ? { view, open: openObject(type, id) } : MISSING;
}

/**
 * The window an address names.
 * @param typeOf The type of a corpus object, or null for an id the corpus lacks.
 */
export function parseRoute(
  location: Pick<Location, "pathname" | "search">,
  typeOf: (id: string) => ObjectType | null,
  base = basePath(),
): Route {
  const params = new URLSearchParams(location.search);
  const [head = "", id, ...rest] = pathWithin(location.pathname, base).split(
    "/",
  );
  if (rest.length) return MISSING;
  if (id !== undefined) {
    // The path's plural is a courtesy: the object's own type decides.
    const type =
      TYPE_OF_PLURAL.has(head) && UUID_RE.test(id) ? typeOf(id) : null;
    if (!type) return MISSING;
    const line = Number(params.get("line"));
    return {
      view: parseView(oneOf(VIEWS, params.get("in")) ?? "library", params),
      open: openObject(type, id, {
        tab: oneOf(OBJECT_TABS, params.get("tab")),
        line: Number.isInteger(line) && line > 0 ? line : null,
      }),
    };
  }
  if (head === "") {
    const legacy = legacyRoute(params, typeOf);
    if (legacy) return legacy;
  }
  const page = head === "" ? "library" : oneOf(VIEWS, head);
  if (!page || head === "library") return MISSING;
  const technique = params.get("technique");
  const source = params.get("source");
  const list = params.get("list");
  return {
    view: parseView(page, params),
    open: technique
      ? { kind: "technique", id: technique }
      : source
        ? { kind: "source", key: source }
        : list
          ? { kind: "list", key: list }
          : null,
  };
}

function writeView(view: View, params: URLSearchParams): void {
  switch (view.page) {
    case "library": {
      const { key, descending } = view.sort;
      if (view.query.trim()) params.set("q", view.query.trim());
      if (view.show !== LIBRARY.show) params.set("show", view.show);
      if (view.layout !== LIBRARY.layout) params.set("as", view.layout);
      if (view.group !== LIBRARY.group) params.set("by", view.group);
      if (key !== LIBRARY.sort.key || descending) {
        params.set("sort", descending ? `-${key}` : key);
      }
      return;
    }
    case "attack":
      if (view.matrix !== ATTACK.matrix) params.set("matrix", view.matrix);
      if (view.layout !== ATTACK.layout) params.set("as", view.layout);
      if (view.show) params.set("show", view.show);
      if (view.text.trim()) params.set("q", view.text.trim());
      if (view.tactic) params.set("tactic", view.tactic);
      if (view.colour !== ATTACK.colour) params.set("colour", view.colour);
      if (view.platform) params.set("platform", view.platform);
      for (const actor of view.actors) params.append("actor", actor);
      return;
    case "coverage":
      if (view.part !== COVERAGE.part) params.set("part", view.part);
      if (view.by !== COVERAGE.by) params.set("by", view.by);
      if (view.across) params.set("across", view.across);
      if (view.sort) {
        const { key, descending } = view.sort;
        params.set("sort", descending ? `-${key}` : key);
      }
      if (view.off.length) params.set("off", view.off.join(","));
      if (view.show !== COVERAGE.show) params.set("show", view.show);
      if (view.check) params.set("check", view.check);
      return;
    case "visibility":
      if (view.part) params.set("part", view.part);
      return;
    case "checks":
      if (view.code) params.set("code", view.code);
      return;
    case "graph":
    case "missing":
  }
}

/** The address of a window. Values at their default are left out. */
export function hrefFor({ view, open }: Route, base = basePath()): string {
  const params = new URLSearchParams();
  const page = view.page === "missing" ? "library" : view.page;
  let path = page === "library" ? "/" : `/${page}/`;
  if (open?.kind === "object") {
    path = `/${TYPE_PLURALS[open.type]}/${open.id}/`;
    if (page !== "library") params.set("in", page);
    if (open.tab !== "read") params.set("tab", open.tab);
    if (open.line) params.set("line", String(open.line));
  } else if (open?.kind === "technique") params.set("technique", open.id);
  else if (open?.kind === "source") params.set("source", open.key);
  else if (open?.kind === "list") params.set("list", open.key);
  writeView(view, params);
  const search = params.toString();
  return `${base}${path}${search ? `?${search}` : ""}`;
}
