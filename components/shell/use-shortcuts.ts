import { useEffect } from "react";
import {
  useCatalog,
  useExplorerActions,
  useExplorerStore,
} from "@/components/shell/explorer-state";
import { navItems } from "@/components/shell/nav";
import { NARROW } from "@/components/shell/use-media";
import { foundInGraph, inGraph } from "@/lib/explorer/route";

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

/** The pane covers the view: what a key shows there would not be seen. */
const isNarrow = () => window.matchMedia(NARROW).matches;

/**
 * The list has the focus, or nothing but the page or a view as a whole. Arrows then walk the
 * list; in a pane, a menu or a table they keep scrolling and moving as they do everywhere.
 */
function walks(): boolean {
  const { activeElement } = document;
  return (
    !activeElement ||
    activeElement === document.body ||
    activeElement.id === "view" ||
    activeElement.closest("[data-walk]") !== null
  );
}

/** The explorer's keys, listed for the reader in shortcuts.tsx. */
export function useShortcuts() {
  const catalog = useCatalog();
  const actions = useExplorerActions();
  const store = useExplorerStore();

  useEffect(() => {
    /** Open the object before or after the one that is open, or was last. */
    const step = (by: 1 | -1): boolean => {
      const { route, sequence, cursor } = store.get();
      const from = route.open?.kind === "object" ? route.open.id : cursor;
      const at = from === null ? -1 : sequence.indexOf(from);
      const id = at < 0 ? sequence[0] : sequence[at + by];
      if (!id) return false;
      actions.openObject(id, { replace: route.open?.kind === "object" });
      return true;
    };

    const onPlainKey = (key: string): boolean => {
      const { route } = store.get();
      const { view, open } = route;
      switch (key) {
        case "/": {
          const box = document.querySelector<HTMLInputElement>("[data-search]");
          if (box) box.focus();
          else actions.setOverlay("palette");
          return true;
        }
        case "?":
          actions.setOverlay("shortcuts");
          return true;
        case "Escape":
          if (!open) return false;
          actions.navigate({ open: null });
          return true;
        case "j":
          return step(1);
        case "k":
          return step(-1);
        case "ArrowDown":
          return walks() && step(1);
        case "ArrowUp":
          return walks() && step(-1);
        case "Enter":
          // On a link or a button Enter is its own.
          if (!open || document.activeElement?.matches("a, button"))
            return false;
          if (!walks()) return false;
          document.getElementById("pane")?.focus();
          return true;
        case "f":
          if (open?.kind !== "object") return false;
          actions.navigate({
            open: {
              ...open,
              tab: open.tab === "file" ? "read" : "file",
              line: null,
            },
          });
          return true;
        case "m":
          if (view.page !== "library") return false;
          actions.navigate({
            view: { ...view, layout: view.layout === "map" ? "list" : "map" },
          });
          return true;
        case "g":
          if (open?.kind === "object") {
            actions.navigate(inGraph("around", open.id, isNarrow()));
          } else if (view.page === "library") {
            actions.navigate({ view: foundInGraph(view), open: null });
          } else return false;
          return true;
        case "p": {
          const at =
            open?.kind === "object"
              ? open.id
              : view.page === "graph"
                ? view.at
                : null;
          if (at === null) return false;
          actions.navigate(inGraph("paths", at, isNarrow()));
          return true;
        }
        default: {
          const item = navItems(catalog)[Number(key) - 1];
          if (!item || item.page === view.page) return false;
          actions.navigate(
            store.get().places[item.page] ?? { view: item.view, open: null },
          );
          return true;
        }
      }
    };

    const onKey = (event: KeyboardEvent) => {
      const { metaKey, ctrlKey, altKey, key } = event;
      const { overlay } = store.get();
      if ((metaKey || ctrlKey) && key.toLowerCase() === "k") {
        event.preventDefault();
        actions.setOverlay(overlay === "palette" ? null : "palette");
        return;
      }
      if (
        event.defaultPrevented ||
        metaKey ||
        ctrlKey ||
        altKey ||
        overlay ||
        isTyping(event.target)
      ) {
        return;
      }
      if (onPlainKey(key)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, catalog, store]);
}
