import { RELATIONS, type Relation } from "@/lib/graph/relations";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import { OBJECT_TYPES, type ObjectType } from "@/lib/opentide/types";
import { UUID_RE } from "@/lib/opentide/uuid";

/**
 * The explorer's addresses. The window has a view (the library's list, the ATT&CK matrix, …)
 * and, beside it, at most one thing open: an object, a technique or a log source. The
 * address holds both, so a link shows its reader the same window.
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

/** What the graph's legend turns on and off. */
export const GRAPH_KINDS = [...OBJECT_TYPES, ...RELATIONS] as const;
export type GraphKind = ObjectType | Relation;

export interface GraphView {
  page: "graph";
  mode: GraphMode;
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
  | { page: "attack"; matrix: Matrix }
  | { page: "coverage" }
  | { page: "visibility" }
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
  | { kind: "source"; key: string };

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
      return { page, matrix: "enterprise" };
    case "graph":
      return GRAPH;
    case "coverage":
    case "visibility":
      return { page };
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
  const id = (name: string) => {
    const value = params.get(name);
    return value && UUID_RE.test(value) ? value : null;
  };
  return {
    page: "graph",
    mode,
    at: id("at"),
    to: id("to"),
    nodes: (params.get("nodes") ?? "")
      .split(".")
      .filter((node) => SHORT_RE.test(node)),
    query: params.get("q") ?? "",
    hide: parseHidden(params.get("hide"), mode),
    caught: params.get("caught") === "objective" ? "objective" : "rule",
  };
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
        matrix: oneOf(MATRICES, params.get("matrix")) ?? "enterprise",
      };
    case "graph":
      return parseGraph(params);
    case "coverage":
    case "visibility":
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
  return {
    view: parseView(page, params),
    open: technique
      ? { kind: "technique", id: technique }
      : source
        ? { kind: "source", key: source }
        : null,
  };
}

function writeGraph(
  { mode, at, to, nodes, query, hide, caught }: GraphView,
  open: Open | null,
  params: URLSearchParams,
): void {
  if (mode !== GRAPH.mode) params.set("as", mode);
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
      if (view.matrix !== "enterprise") params.set("matrix", view.matrix);
      return;
    case "checks":
      if (view.code) params.set("code", view.code);
      return;
    case "graph":
      return writeGraph(view, open, params);
    case "coverage":
    case "visibility":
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
    path = `/${TYPE_PLURALS[open.type]}/${open.id}/`;
    if (page !== "library") params.set("in", page);
    if (open.tab !== "read") params.set("tab", open.tab);
    if (open.line) params.set("line", String(open.line));
  } else if (open?.kind === "technique") params.set("technique", open.id);
  else if (open?.kind === "source") params.set("source", open.key);
  writeView({ view, open }, params);
  const search = params.toString();
  return `${base}${path}${search ? `?${search}` : ""}`;
}
