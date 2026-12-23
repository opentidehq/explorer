import { RELATIONS, type Relation } from "@/lib/graph/relations";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import { OBJECT_TYPES, type ObjectType } from "@/lib/opentide/types";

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

/**
 * Which techniques the matrix shows: by how far detection gets, `gaps` those with neither an
 * objective nor a rule, `rules` those a rule looks for.
 */
export const ATTACK_SHOWS = [
  "used",
  "gaps",
  "objective",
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

/**
 * The graph: the whole library's clusters, what is around one object, or the attack paths
 * through a threat.
 */
export const GRAPH_MODES = ["overview", "around", "paths"] as const;
export type GraphMode = (typeof GRAPH_MODES)[number];

/**
 * What stands together in the overview: threats with the same tactic, surface, kill chain step
 * or criticality, or, by `links`, all that is linked however far.
 */
export const GRAPH_GROUPS = [
  "tactic",
  "surface",
  "stage",
  "criticality",
  "links",
] as const;
export type GraphGroup = (typeof GRAPH_GROUPS)[number];

/** What the graph's legend turns on and off. */
export const GRAPH_KINDS = [...OBJECT_TYPES, ...RELATIONS] as const;
export type GraphKind = ObjectType | Relation;

export interface GraphView {
  page: "graph";
  mode: GraphMode;
  /** What the overview groups by. */
  by: GraphGroup;
  /** The object in the middle, or the threat the paths go through. */
  at: string | null;
  /** The threat the paths lead to, when they are those between two. */
  to: string | null;
  /**
   * Objects by the start of their id (`shortId`): around an object, those opened beside it;
   * among paths, the steps of the one that is followed.
   */
  nodes: readonly string[];
  /** What stands out: the library's search. */
  query: string;
  hide: readonly GraphKind[];
  /** What catches an attack: a rule, or an objective already. */
  caught: "rule" | "objective";
}

/** What a mode leaves out until it is asked for. */
export const GRAPH_HIDDEN: Record<GraphMode, readonly GraphKind[]> = {
  overview: ["objective", "signal", "rule"],
  around: [],
  paths: [],
};

export const GRAPH: GraphView = {
  page: "graph",
  mode: "overview",
  by: "tactic",
  at: null,
  to: null,
  nodes: [],
  query: "",
  hide: GRAPH_HIDDEN.overview,
  caught: "rule",
};

export type View =
  | LibraryView
  | GraphView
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

/** The graph in one of its modes, as it first opens. */
export function graphView(
  mode: GraphMode,
  options: Partial<Pick<GraphView, "at" | "to" | "nodes" | "query">> = {},
): GraphView {
  return { ...GRAPH, mode, hide: GRAPH_HIDDEN[mode], ...options };
}

/**
 * An object in the graph: what is around it, or the attack paths through it. It stays open,
 * unless the window is so narrow that it would cover the graph.
 */
export function inGraph(
  mode: "around" | "paths",
  id: string,
  covered: boolean,
): Partial<Route> {
  const view = graphView(mode, { at: id });
  return covered ? { view, open: null } : { view };
}

/** What a search of the library finds, standing out in the graph. */
export function foundInGraph({ query, show }: LibraryView): GraphView {
  const view = graphView("overview", { query });
  return show === "threat" ? view : { ...view, hide: [] };
}

/** What a view opens on when only its name is known. */
export function viewNamed(page: ViewName): View {
  switch (page) {
    case "library":
      return LIBRARY;
    case "attack":
      return ATTACK;
    case "graph":
      return GRAPH;
    case "coverage":
      return COVERAGE;
    case "visibility":
      return VISIBILITY;
    case "checks":
      return { page, code: null };
  }
}

/** Enough of an id to tell it from the others; an address holds several of them. */
const SHORT = 8;
const SHORT_RE = /^[0-9a-f]{8,36}$/;

export function shortId(id: string): string {
  return id.toLowerCase().replaceAll("-", "").slice(0, SHORT);
}

/**
 * The graph follows what is open: around an object, the open one is the centre, and what was
 * opened beside the last one is not kept.
 */
export function settled(route: Route): Route {
  const { view, open } = route;
  return view.page === "graph" &&
    view.mode === "around" &&
    open?.kind === "object" &&
    open.id !== view.at
    ? { view: { ...view, at: open.id, nodes: [] }, open }
    : route;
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

const TYPE_PLURAL_NAMES: ReadonlySet<string> = new Set(
  Object.values(TYPE_PLURALS),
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

/** `hide`: what the legend has off, `none` when the mode's own choice is on too. */
function parseHidden(value: string | null, mode: GraphMode): GraphView["hide"] {
  if (value === null) return GRAPH_HIDDEN[mode];
  const names = new Set(value.split("."));
  return GRAPH_KINDS.filter((kind) => names.has(kind));
}

function sameKinds(a: readonly GraphKind[], b: readonly GraphKind[]): boolean {
  return a.length === b.length && a.every((kind) => b.includes(kind));
}

function parseGraph(params: URLSearchParams): GraphView {
  const mode = oneOf(GRAPH_MODES, params.get("as")) ?? GRAPH.mode;
  return {
    page: "graph",
    mode,
    by: oneOf(GRAPH_GROUPS, params.get("by")) ?? GRAPH.by,
    at: params.get("at") || null,
    to: params.get("to") || null,
    nodes: (params.get("nodes") ?? "")
      .split(".")
      .filter((node) => SHORT_RE.test(node)),
    query: params.get("q") ?? "",
    hide: parseHidden(params.get("hide"), mode),
    caught: params.get("caught") === "objective" ? "objective" : "rule",
  };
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
      return parseGraph(params);
    case "checks":
      return { page, code: params.get("code") || null };
  }
}

/** An id as the path writes it; one that is not a UUID may need its escapes read. */
function pathId(written: string): string {
  try {
    return decodeURIComponent(written);
  } catch {
    return written;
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
  const [head = "", written, ...rest] = pathWithin(
    location.pathname,
    base,
  ).split("/");
  if (rest.length) return MISSING;
  if (written !== undefined) {
    const id = pathId(written);
    // The path's plural is a courtesy: the object's own type decides.
    const type = TYPE_PLURAL_NAMES.has(head) ? typeOf(id) : null;
    if (!type) return MISSING;
    const line = Number(params.get("line"));
    const view = parseView(oneOf(VIEWS, params.get("in")) ?? "library", params);
    return {
      // The centre goes without saying when it is what is open (`writeGraph`).
      view:
        view.page === "graph" && view.mode === "around"
          ? { ...view, at: id }
          : view,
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

function writeGraph(
  { mode, by, at, to, nodes, query, hide, caught }: GraphView,
  open: Open | null,
  params: URLSearchParams,
): void {
  if (mode !== GRAPH.mode) params.set("as", mode);
  if (by !== GRAPH.by && mode === "overview") params.set("by", by);
  const isOpen = mode === "around" && open?.kind === "object" && open.id === at;
  if (at && mode !== "overview" && !isOpen) params.set("at", at);
  if (to && mode === "paths") params.set("to", to);
  if (nodes.length && mode !== "overview") params.set("nodes", nodes.join("."));
  if (query.trim()) params.set("q", query.trim());
  if (!sameKinds(hide, GRAPH_HIDDEN[mode])) {
    params.set("hide", hide.join(".") || "none");
  }
  if (caught !== GRAPH.caught) params.set("caught", caught);
}

function writeView({ view, open }: Route, params: URLSearchParams): void {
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
      return writeGraph(view, open, params);
    case "missing":
  }
}

/** The address of a window. Values at their default are left out. */
export function hrefFor(route: Route, base = basePath()): string {
  const { view, open } = settled(route);
  const params = new URLSearchParams();
  const page = view.page === "missing" ? "library" : view.page;
  let path = page === "library" ? "/" : `/${page}/`;
  if (open?.kind === "object") {
    path = `/${TYPE_PLURALS[open.type]}/${encodeURIComponent(open.id)}/`;
    if (page !== "library") params.set("in", page);
    if (open.tab !== "read") params.set("tab", open.tab);
    if (open.line) params.set("line", String(open.line));
  } else if (open?.kind === "technique") params.set("technique", open.id);
  else if (open?.kind === "source") params.set("source", open.key);
  else if (open?.kind === "list") params.set("list", open.key);
  writeView({ view, open }, params);
  const search = params.toString();
  return `${base}${path}${search ? `?${search}` : ""}`;
}
