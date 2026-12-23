import { useEffect } from "react";
import {
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { useViewMemory } from "@/lib/explorer/view-memory";
import type { Open } from "@/lib/explorer/route";

/**
 * The objects j and k go through in a view that lists something else: those of the technique
 * or the log source that is open. An object opened from its pane keeps that list, also when
 * the reader leaves the view and comes back to the same object.
 */
export function usePaneSequence(
  view: string,
  objectsOf: (open: Open) => readonly string[],
): void {
  const { setSequence } = useExplorerActions();
  const open = useExplorer((s) => s.route.open);
  const [kept, keep] = useViewMemory<readonly string[]>(
    useCatalog(),
    `${view}.sequence`,
    [],
  );
  const inObject = open?.kind === "object";
  useEffect(() => {
    if (!inObject) keep(open ? objectsOf(open) : []);
    // `keep` and `objectsOf` are new functions each time; what is open decides.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [open, inObject]);
  useEffect(() => setSequence(kept), [kept, setSequence]);
}
