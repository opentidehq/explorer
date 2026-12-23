"use client";

import {
  createContext,
  use,
  useEffect,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { Catalog } from "@/lib/explorer/catalog";
import { hasVisibility } from "@/lib/explorer/coverage-data";
import { idle } from "@/lib/explorer/idle";
import {
  hrefFor,
  openObject,
  parseRoute,
  settled,
  type ObjectTab,
  type Open,
  type Route,
  type View,
  type ViewName,
} from "@/lib/explorer/route";
import { createStore, useStoreSlice, type Store } from "@/lib/explorer/store";
import { getType } from "@/lib/opentide/graph";
import { warmSearch } from "@/lib/search/engine";

/**
 * What the window shows, and what floats over it. The address is the state: `navigate` writes
 * it, Back and Forward read it, and nothing that belongs in it is kept twice.
 */
export interface ExplorerState {
  route: Route;
  overlay: "palette" | "shortcuts" | null;
  toast: { text: string; nonce: number } | null;
  /** The objects of the view, in its order: previous and next follow it. */
  sequence: readonly string[];
  /** Where each of them opens, in a view about a place in its file. */
  placeOf: ((id: string) => ObjectPlace) | null;
  /** The last object opened: where previous and next go on from once it is closed. */
  cursor: string | null;
  /** The window as it was in each view, so its tab leads back to it. */
  places: Partial<Record<ViewName, Route>>;
  /** Objects opened in this window, the latest first; those only passed through are not. */
  recent: readonly string[];
}

/** Which part of an object to open, and at which line of its file. */
interface ObjectPlace {
  tab?: ObjectTab;
  line?: number | null;
}

const RECENT = 6;

export interface ExplorerActions {
  /**
   * Show a window. What is left out stays as it is: `navigate({ open })` opens something
   * beside the current view, `navigate({ view })` changes the view beside it.
   * `replace` rewrites the current history entry: typing, a changed order.
   */
  navigate: (change: Partial<Route>, options?: { replace?: boolean }) => void;
  /** Open an object beside the view; an id the corpus lacks does nothing. */
  openObject: (
    id: string,
    options?: ObjectPlace & { replace?: boolean },
  ) => void;
  /** Go on to an object of the sequence, where the view opens it. */
  stepTo: (id: string, options?: { replace?: boolean }) => void;
  setOverlay: (overlay: ExplorerState["overlay"]) => void;
  toast: (text: string) => void;
  setSequence: (
    ids: readonly string[],
    placeOf?: (id: string) => ObjectPlace,
  ) => void;
}

interface ExplorerContextValue {
  catalog: Catalog;
  store: Store<ExplorerState>;
  actions: ExplorerActions;
}

interface Explorer extends ExplorerContextValue {
  /** Show what the address says, after Back or Forward. */
  read: () => void;
  /** Write a replaced address that still waits. */
  flush: () => void;
}

const ExplorerContext = createContext<ExplorerContextValue | null>(null);

/** Safari throws once a page writes 100 history entries in 30 seconds: typing waits. */
const REPLACE_DELAY = 300;

/** The window an address names in this corpus: no Visibility view with nothing to say. */
export function routeIn(
  catalog: Catalog,
  location: Pick<Location, "pathname" | "search">,
): Route {
  const route = parseRoute(location, (id) => getType(catalog.graph, id));
  const { open } = route;
  if (route.view.page === "visibility" && !hasVisibility(catalog)) {
    return { view: { page: "missing" }, open: null };
  }
  // A link whose UUID is in another case opens its object.
  const known = (id: string) => catalog.graph.resolve(id) ?? id;
  const view: View =
    route.view.page === "graph"
      ? {
          ...route.view,
          at: route.view.at && known(route.view.at),
          to: route.view.to && known(route.view.to),
        }
      : route.view;
  return {
    view,
    open: open?.kind === "object" ? { ...open, id: known(open.id) } : open,
  };
}

/** `next`, with the view there is where it is the same: what is drawn from it stands. */
function keepingView(next: Route, { view }: Route): Route {
  return hrefFor({ view: next.view, open: null }) ===
    hrefFor({ view, open: null })
    ? { ...next, view }
    : next;
}

/** What a window leaves behind in the state beside itself. */
function arrive(
  route: Route,
  state: Pick<ExplorerState, "cursor" | "places" | "recent">,
  passing = false,
): Pick<ExplorerState, "route" | "cursor" | "places" | "recent"> {
  const { page } = route.view;
  const id = route.open?.kind === "object" ? route.open.id : null;
  return {
    route,
    cursor: id ?? state.cursor,
    places:
      page === "missing" ? state.places : { ...state.places, [page]: route },
    recent:
      id === null || passing || state.recent[0] === id
        ? state.recent
        : [id, ...state.recent.filter((other) => other !== id)].slice(
            0,
            RECENT,
          ),
  };
}

function createExplorer(catalog: Catalog): Explorer {
  const store = createStore<ExplorerState>({
    ...arrive(routeIn(catalog, window.location), {
      cursor: null,
      places: {},
      recent: [],
    }),
    overlay: null,
    toast: null,
    sequence: [],
    placeOf: null,
  });

  let pending: ReturnType<typeof setTimeout> | undefined;
  const write = (mode: "pushState" | "replaceState", href: string) => {
    clearTimeout(pending);
    pending = undefined;
    try {
      window.history[mode](null, "", href);
    } catch {
      // Safari's rate limit: the page is shown, and the next write catches the address up.
    }
  };

  const actions: ExplorerActions = {
    navigate(change, { replace = false } = {}) {
      const next = settled({ ...store.get().route, ...change });
      const href = hrefFor(next);
      if (replace) {
        clearTimeout(pending);
        pending = setTimeout(() => write("replaceState", href), REPLACE_DELAY);
        store.set((state) => arrive(next, state, true));
        return;
      }
      // A replacement still waiting belongs to the entry being left.
      if (pending) write("replaceState", hrefFor(store.get().route));
      if (href !== window.location.pathname + window.location.search) {
        write("pushState", href);
      }
      store.set((state) => ({ ...arrive(next, state), overlay: null }));
    },
    openObject(id, options = {}) {
      const type = getType(catalog.graph, id);
      if (!type) return;
      actions.navigate({ open: openObject(type, id, options) }, options);
    },
    stepTo(id, options) {
      actions.openObject(id, { ...store.get().placeOf?.(id), ...options });
    },
    setOverlay: (overlay) => store.set({ overlay }),
    toast: (text) =>
      store.set(({ toast }) => ({
        toast: { text, nonce: (toast?.nonce ?? 0) + 1 },
      })),
    setSequence: (sequence, placeOf) =>
      store.set({ sequence, placeOf: placeOf ?? null }),
  };
  return {
    catalog,
    store,
    actions,
    read() {
      // A replacement still waiting belongs to the entry that was left.
      clearTimeout(pending);
      pending = undefined;
      store.set((state) => ({
        ...arrive(
          keepingView(routeIn(catalog, window.location), state.route),
          state,
        ),
        overlay: null,
      }));
    },
    flush() {
      if (pending) write("replaceState", hrefFor(store.get().route));
    },
  };
}

export function ExplorerProvider({
  catalog,
  children,
}: {
  catalog: Catalog;
  children: ReactNode;
}) {
  const [value] = useState(() => createExplorer(catalog));

  useEffect(() => {
    const { read, flush } = value;
    window.addEventListener("popstate", read);
    // A reload or a link out within the delay would lose what was typed last.
    window.addEventListener("pagehide", flush);
    // The search index is built a slice at a time while the browser is idle.
    const warming = new AbortController();
    void idle().then(() =>
      warming.signal.aborted
        ? undefined
        : warmSearch(catalog.search, warming.signal),
    );
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener("pagehide", flush);
      flush();
      warming.abort();
    };
  }, [catalog, value]);

  return <ExplorerContext value={value}>{children}</ExplorerContext>;
}

function useExplorerContext(): ExplorerContextValue {
  const context = use(ExplorerContext);
  if (!context) {
    throw new Error("Explorer hooks must be used within ExplorerProvider");
  }
  return context;
}

export function useCatalog(): Catalog {
  return useExplorerContext().catalog;
}

export function useExplorerActions(): ExplorerActions {
  return useExplorerContext().actions;
}

/** Subscribe to one slice of the state. */
export function useExplorer<T>(selector: (state: ExplorerState) => T): T {
  return useStoreSlice(useExplorerContext().store, selector);
}

/** The store itself, for reads in event handlers and effects. */
export function useExplorerStore(): Store<ExplorerState> {
  return useExplorerContext().store;
}

/** A click the browser should keep: a new tab, a new window, a download. */
function isModified(event: MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

/**
 * A link inside the explorer: a real address, opened without a page load. What is left out
 * stays as it is, as in `navigate`.
 */
export function RouteLink({
  view,
  open,
  onClick,
  children,
  ...props
}: { view?: View; open?: Open | null } & Omit<ComponentProps<"a">, "href">) {
  const { navigate } = useExplorerActions();
  const route = useExplorer((s) => s.route);
  const to: Route = {
    view: view ?? route.view,
    open: open === undefined ? route.open : open,
  };
  return (
    <a
      {...props}
      href={hrefFor(to)}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || isModified(event)) return;
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

/** A link that opens an object beside the current view. */
export function ObjectLink({
  id,
  tab,
  line,
  ...props
}: {
  id: string;
  tab?: ObjectTab;
  line?: number | null;
} & Omit<ComponentProps<typeof RouteLink>, "open" | "view" | "id">) {
  const type = getType(useCatalog().graph, id);
  // An id the corpus lacks has no page: its text stays, without a link.
  if (!type) return <span>{props.children}</span>;
  return <RouteLink {...props} open={openObject(type, id, { tab, line })} />;
}

/** Copy text and say so, or say that the browser refused. */
export function useCopy(): (text: string, done: string) => void {
  const { toast } = useExplorerActions();
  return async (text, done) => {
    try {
      // A page that is not served over HTTPS has no clipboard at all.
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch {
      toast("The browser did not allow copying");
    }
  };
}
