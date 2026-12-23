"use client";

import {
  RouteLink,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { LIBRARY } from "@/lib/explorer/route";

/** An address this library has no page for: an object that was removed, or a mistyped one. */
export function Missing() {
  const { setOverlay } = useExplorerActions();
  return (
    <div className="notice">
      <h1>This library has no page here.</h1>
      <p>
        The object may have been removed or renamed since the link was made.
      </p>
      <p className="notice-actions">
        <RouteLink className="btn sun" view={LIBRARY} open={null}>
          Open the library
        </RouteLink>
        <button
          type="button"
          className="btn ghost"
          onClick={() => setOverlay("palette")}
        >
          Search for it
        </button>
      </p>
    </div>
  );
}
