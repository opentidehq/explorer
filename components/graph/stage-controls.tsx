"use client";

import type { ReactNode } from "react";
import { StageKey } from "@/components/graph/legend";
import { FitIcon, MinusIcon, PlusIcon } from "@/components/shell/icons";
import type { GraphView } from "@/lib/explorer/route";

export const ZOOM_STEP = 1.3;

/** Under the drawing: what its colours mean, and the zoom; over its corner, all of it in small. */
export function StageControls({
  view,
  zoomBy,
  onFit,
  minimap,
}: {
  view: GraphView;
  zoomBy: (factor: number) => void;
  onFit: () => void;
  minimap: ReactNode;
}) {
  return (
    <>
      {minimap}
      <div className="gr-bar">
        <StageKey view={view} />
        <span className="spacer" />
        <div className="gr-zoom" role="group" aria-label="Zoom">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out (−)"
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            <MinusIcon />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            <PlusIcon />
          </button>
          <button
            type="button"
            aria-label="Show all of it"
            title="Show all of it (0)"
            onClick={onFit}
          >
            <FitIcon />
          </button>
        </div>
      </div>
    </>
  );
}
