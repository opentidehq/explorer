import { useEffect, type RefObject } from "react";
import { useExplorerStore } from "@/components/shell/explorer-state";

/**
 * An arrow key pressed while nothing holds the focus goes into the grid or the table, to the
 * element that is its tab stop. With an object open the arrows step through the objects
 * instead (shell/use-shortcuts.ts).
 */
export function useArrowEntry(root: RefObject<HTMLElement | null>): void {
  const store = useExplorerStore();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const { overlay, route } = store.get();
      const { activeElement } = document;
      const idle =
        !activeElement ||
        activeElement === document.body ||
        activeElement.id === "view";
      if (
        !idle ||
        overlay ||
        route.open?.kind === "object" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const stop = root.current?.querySelector<HTMLElement>(
        ":is([data-cell], [data-row])[tabindex='0']",
      );
      if (!stop) return;
      event.preventDefault();
      stop.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, store]);
}
