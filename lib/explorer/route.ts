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

export type View =
  | LibraryView
  | { page: "graph" }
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

/** What a view opens on when only its name is known. */
export function viewNamed(page: ViewName): View {
  switch (page) {
    case "library":
      return LIBRARY;
    case "attack":
      return { page, matrix: "enterprise" };
    case "graph":
    case "coverage":
    case "visibility":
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
  return {
    view: parseView(page, params),
    open: technique
      ? { kind: "technique", id: technique }
      : source
        ? { kind: "source", key: source }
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
      if (view.matrix !== "enterprise") params.set("matrix", view.matrix);
      return;
    case "checks":
      if (view.code) params.set("code", view.code);
      return;
    case "graph":
    case "coverage":
    case "visibility":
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
  writeView(view, params);
  const search = params.toString();
  return `${base}${path}${search ? `?${search}` : ""}`;
}
