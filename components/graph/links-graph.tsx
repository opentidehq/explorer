"use client";

import { nameOf } from "@/lib/explorer/catalog";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Extras, ownLink, useAround } from "@/components/graph/around-view";
import { drawLinks, STROKES } from "@/components/graph/draw";
import { wordsFrom } from "@/components/graph/link-note";
import { cardHeight, ObjectCard } from "@/components/graph/object-card";
import { useMeasure, useRoom } from "@/components/graph/use-measure";
import {
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { NARROW, useMedia } from "@/components/shell/use-media";
import { inGraph } from "@/lib/explorer/route";
import { getType } from "@/lib/opentide/graph";
import { aroundLayout, drawnAs } from "@/lib/graph/around";
import { curveBetween, treeCurve } from "@/lib/graph/geometry";

const ALL = { hide: [], nodes: [] };
/** Of each group: the list under it has them all. */
const MOST = 3;
const GAP = 44;
const EDGE = 14;

/**
 * What an object is linked to, drawn small over the list of its links. It stands still: the
 * pane around it scrolls, and the graph itself is one click away.
 */
export function LinksGraph({ id }: { id: string }) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const narrow = useMedia(NARROW);
  const measure = useMeasure();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const { width: room } = useRoom(host);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { model, shows } = useAround(ALL, id, MOST, true);

  const layout = useMemo(() => {
    if (!room) return null;
    const columns = model.groups.map(({ column }) => column).concat(0);
    const across = Math.max(...columns) - Math.min(...columns) + 1;
    const width = Math.floor(
      Math.min(250, (room - 2 * EDGE - (across - 1) * GAP) / across),
    );
    return aroundLayout(model, {
      width,
      gapX: GAP,
      gapY: 6,
      indent: 14,
      heightOf: (other, wide) =>
        cardHeight(
          measure,
          nameOf(catalog, other),
          getType(catalog.graph, other)!,
          wide,
          other === id,
        ),
    });
  }, [catalog, model, measure, room, id]);

  const { bounds } = layout ?? {};
  const height = bounds ? bounds.height + 2 * EDGE : 0;
  /** From the drawing's own place to the middle of this one. */
  const left = bounds ? (room - bounds.width) / 2 - bounds.x : 0;
  const top = bounds ? EDGE - bounds.y : 0;

  useLayoutEffect(() => {
    const element = canvas.current;
    const pen = element?.getContext("2d");
    if (!element || !pen || !layout) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = room * ratio;
    element.height = height * ratio;
    pen.setTransform(ratio, 0, 0, ratio, left * ratio, top * ratio);
    drawLinks(
      pen,
      model.links.flatMap((link) => {
        const source = layout.boxes.get(link.source);
        const target = layout.boxes.get(link.target);
        const own = link.source === id || link.target === id;
        // Between two neighbours, the graph shows them.
        if (!source || !target || !own) return [];
        const tree =
          model.nodes.get(link.source)!.column ===
          model.nodes.get(link.target)!.column;
        return [
          {
            curve: (tree ? treeCurve : curveBetween)(source, target),
            stroke: STROKES[drawnAs(link, shows)!],
            strength: 0.95,
          },
        ];
      }),
      1,
      true,
    );
  }, [layout, model, shows, id, room, height, left, top]);

  if (model.nodes.size < 2) return null;
  return (
    <section className="gr-small" aria-label="Its neighbours" ref={setHost}>
      {layout ? (
        <div style={{ height }}>
          <canvas ref={canvas} style={{ height }} />
          <div style={{ transform: `translate(${left}px, ${top}px)` }}>
            <Extras
              layout={layout}
              onMore={() => navigate(inGraph("around", id, narrow))}
            />
            {[...layout.boxes].map(([other, box]) => {
              const link = ownLink(catalog, model, other, shows);
              return (
                <div
                  key={other}
                  className="gr-box"
                  style={{
                    transform: `translate(${box.x}px, ${box.y}px)`,
                    width: box.width,
                    height: box.height,
                  }}
                >
                  <ObjectCard
                    id={other}
                    tabIndex={0}
                    centre={other === id}
                    says={
                      link &&
                      `${wordsFrom(catalog, link, other, shows)} ${nameOf(catalog, id)}`
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
