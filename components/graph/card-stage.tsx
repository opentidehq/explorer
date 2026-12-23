"use client";

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  drawLinks,
  type DrawnLink,
  type Stroke,
} from "@/components/graph/draw";
import { drawMinimap, Minimap } from "@/components/graph/minimap";
import { StageControls } from "@/components/graph/stage-controls";
import { easeOut, prefersStill, useStage } from "@/components/graph/use-stage";
import { useStageKeys } from "@/components/graph/use-stage-keys";
import {
  boundsOf,
  distanceTo,
  overlaps,
  type Box,
  type Curve,
} from "@/lib/graph/geometry";
import {
  centred,
  fitted,
  legible,
  MARGIN,
  revealing,
  toDrawing,
  toScreen,
} from "@/lib/graph/viewport";
import type { GraphView } from "@/lib/explorer/route";
import { walkFrom, type Direction } from "@/lib/graph/walk";

export interface Scene {
  /** Another key is another drawing: the view goes to its `centre`. */
  key: string;
  boxes: ReadonlyMap<string, Box>;
  bounds: Box;
  centre: string;
  /** Boxes to bring into sight; others than before are gone to. */
  follow?: readonly string[] | null;
  /** A box that stays where it is on the screen while the others make room. */
  hold: string | null;
  /** Where a box that was not in the last drawing comes from. */
  origin: (id: string) => string | null;
}

export interface StageLink {
  id: string;
  source: string;
  target: string;
  stroke: Stroke;
  strength: number;
  /** Hovered links and their ends stand out; a faint one is not found by the pointer. */
  route: (source: Box, target: Box) => Curve;
}

/** What the pointer or the focus is on. */
export type Pointed = { node: string } | { link: string };

/** Legible at this zoom and no smaller: a drawing that does not fit is moved, not shrunk. */
const LEAST = 0.86;
/** How wide a drawing may be to stand in a view of this width whole, and legible. */
export const roomFor = (width: number) => (width - 2 * MARGIN.x) / LEAST;
/** A path that is followed is seen as a whole rather: its steps are in the list too. */
const LEAST_FOLLOWED = 0.62;
const ZOOM = { min: 0.12, max: 2 };
const MOVING = 190;
/** How near a link the pointer has to be, on the screen. */
const NEAR = 7;

/**
 * Boxes with names, and the links between them on a canvas behind. Boxes are links in the
 * page, so they open, copy and take the focus as any link; only those in sight are there.
 */
export function CardStage({
  view: route,
  label,
  scene,
  links,
  renderCard,
  extras,
  lit,
  renderNote,
  active,
  onActive,
  onPoint,
  onKey,
}: {
  view: GraphView;
  label: string;
  scene: Scene;
  links: readonly StageLink[];
  /** What stands in a box: a link with the attributes given to it. */
  renderCard: (id: string, attributes: { tabIndex: number }) => ReactNode;
  /** Headings and buttons that belong to the drawing and move with it. */
  extras?: ReactNode;
  /** The boxes that stand out; null for all alike. */
  lit: ReadonlySet<string> | null;
  renderNote: (pointed: Pointed) => ReactNode;
  /** The box that has the focus, or gets it when the stage does. */
  active: string;
  onActive: (id: string) => void;
  onPoint?: (pointed: Pointed | null) => void;
  /** Keys beyond the arrows and the zoom; true when it was one. */
  onKey?: (key: string, id: string) => boolean;
}) {
  const world = useRef<HTMLDivElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  /** Where the boxes are on their way from the last drawing to this one. */
  const drawn = useRef<ReadonlyMap<string, Box>>(scene.boxes);
  const [pointed, setPointed] = useState<{
    on: Pointed;
    x: number;
    y: number;
  } | null>(null);

  const stage = useStage({
    bounds: scene.bounds,
    zoom: ZOOM,
    paint: (pen, view, size) => {
      const { x, y, zoom } = view;
      if (world.current) {
        world.current.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
        world.current.toggleAttribute("data-far", zoom < 0.5);
      }
      const box = {
        x: -x / zoom,
        y: -y / zoom,
        width: size.width / zoom,
        height: size.height / zoom,
      };
      drawMinimap(minimap.current, scene.boxes, {
        bounds: scene.bounds,
        sight: box,
        centre: scene.boxes.get(scene.centre) ?? null,
      });
      if (!pen) return 0;
      pen.translate(x, y);
      pen.scale(zoom, zoom);
      drawLinks(
        pen,
        links.flatMap((link): DrawnLink[] => {
          const source = drawn.current.get(link.source);
          const target = drawn.current.get(link.target);
          if (
            !source ||
            !target ||
            !overlaps(boundsOf([source, target]), box)
          ) {
            return [];
          }
          return [
            {
              curve: link.route(source, target),
              stroke: link.stroke,
              strength: link.strength,
            },
          ];
        }),
        1 / Math.max(zoom, 0.4),
        zoom > 0.3,
      );
      return links.length;
    },
  });
  const { host, view, size, sight, moved } = stage;

  /* From one drawing to the next --------------------------------------------------------- */

  const last = useRef<{ scene: Scene; width: number; height: number } | null>(
    null,
  );
  const running = useRef(0);
  const place = (boxes: ReadonlyMap<string, Box>) => {
    drawn.current = boxes;
    for (const element of world.current!.querySelectorAll<HTMLElement>(
      "[data-id]",
    )) {
      const box = boxes.get(element.dataset["id"]!);
      if (box) element.style.transform = `translate(${box.x}px, ${box.y}px)`;
    }
    stage.repaint();
  };

  /** What is followed, in sight; null where nothing is, or before the stage is measured. */
  const followedView = () => {
    const boxes = (scene.follow ?? []).flatMap(
      (id) => scene.boxes.get(id) ?? [],
    );
    const own = scene.boxes.get(scene.centre);
    return boxes.length && own && size.width
      ? legible(boundsOf(boxes), own, size, LEAST_FOLLOWED)
      : null;
  };

  useLayoutEffect(() => {
    if (!size.width) return;
    const { boxes, bounds, centre, key, hold, origin } = scene;
    const before = last.current;
    last.current = { scene, ...size };
    const own = boxes.get(centre) ?? bounds;
    const home = () => legible(bounds, own, size, LEAST);
    if (!before) {
      drawn.current = boxes;
      const followed = followedView();
      if (followed) stage.goTo(followed, true);
      else stage.show(home());
      return;
    }
    if (before.scene === scene) {
      // Only the room changed: what was in the middle stays there.
      if (moved.current) {
        stage.show({
          ...view.current,
          x: view.current.x + (size.width - before.width) / 2,
          y: view.current.y + (size.height - before.height) / 2,
        });
      } else stage.show(home());
      return;
    }
    cancelAnimationFrame(running.current);
    const other = before.scene.key !== key;
    const steady = other ? centre : hold;
    const was = steady === null ? undefined : drawn.current.get(steady);
    const is = steady === null ? undefined : boxes.get(steady);
    const by =
      was && is ? { x: is.x - was.x, y: is.y - was.y } : { x: 0, y: 0 };
    const { zoom } = view.current;
    // The new drawing under the reader's eyes, where the old one had the same object.
    stage.show({
      x: view.current.x - by.x * zoom,
      y: view.current.y - by.y * zoom,
      zoom,
    });
    const from = new Map<string, Box>();
    const come: Box[] = [];
    for (const [id, box] of boxes) {
      const known = drawn.current.get(id);
      let start = known && { ...box, x: known.x + by.x, y: known.y + by.y };
      if (!start) {
        const parent = origin(id);
        const at = parent === null ? undefined : boxes.get(parent);
        start = at ? { ...box, x: (at.x + box.x) / 2, y: at.y } : box;
        come.push(box);
      }
      from.set(id, start);
    }
    if (other) {
      stage.glide(
        moved.current
          ? centred(
              { x: own.x + own.width / 2, y: own.y + own.height / 2 },
              size,
              zoom,
            )
          : home(),
      );
    } else if (come.length) {
      stage.glide(
        revealing(view.current, boundsOf([...come, ...(is ? [is] : [])]), size),
      );
    }
    if (prefersStill()) {
      place(boxes);
      return;
    }
    const start = performance.now();
    const step = () => {
      const at = easeOut(Math.min(1, (performance.now() - start) / MOVING));
      if (at >= 1) {
        place(boxes);
        return;
      }
      place(
        new Map(
          [...boxes].map(([id, box]) => {
            const { x, y } = from.get(id)!;
            return [
              id,
              { ...box, x: x + (box.x - x) * at, y: y + (box.y - y) * at },
            ];
          }),
        ),
      );
      running.current = requestAnimationFrame(step);
    };
    step();
    // The stage's functions stay the same; the drawing and its room are what counts.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [scene, size]);
  useEffect(() => () => cancelAnimationFrame(running.current), []);

  const follow = scene.follow?.join() ?? "";
  useEffect(() => {
    const followed = followedView();
    if (followed) stage.goTo(followed);
    // Only when another one is followed: after that the reader may look elsewhere.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [follow]);

  /* The keyboard ------------------------------------------------------------------------- */

  const toFocus = useRef<string | null>(null);
  const boxOf = (id: string) =>
    host.current?.querySelector<HTMLElement>(
      `[data-id="${CSS.escape(id)}"] a`,
    ) ?? null;
  const go = (id: string) => {
    const box = scene.boxes.get(id);
    if (!box) return;
    stage.glide(revealing(view.current, box, size));
    toFocus.current = id;
    if (id === active) boxOf(id)?.focus({ preventScroll: true });
    onActive(id);
  };
  useEffect(() => {
    if (toFocus.current === null) return;
    const element = boxOf(toFocus.current);
    if (!element) return;
    toFocus.current = null;
    element.focus({ preventScroll: true });
  });
  const all = () =>
    stage.glide(fitted(scene.bounds, size, { min: ZOOM.min, max: 1 }));
  useStageKeys(host, {
    onArrow: (direction: Direction) => {
      const linked = new Set<string>();
      for (const { source, target } of links) {
        if (source === active) linked.add(target);
        if (target === active) linked.add(source);
      }
      const next = host.current?.contains(document.activeElement)
        ? walkFrom(scene.boxes, linked, active, direction)
        : active;
      if (next !== null) go(next);
    },
    onZoom: stage.zoomBy,
    onFit: all,
    onKey: (key) => onKey?.(key, active) ?? false,
  });

  /* The pointer -------------------------------------------------------------------------- */

  const point = (on: Pointed | null, x = 0, y = 0) => {
    setPointed(on && { on, x, y });
    onPoint?.(on);
  };
  const pointAtNode = (id: string) => {
    const box = drawn.current.get(id);
    if (!box) return;
    const { x, y } = toScreen(view.current, {
      x: box.x + box.width / 2,
      y: box.y + box.height,
    });
    point({ node: id }, x, y);
  };
  const findLink = (event: MouseEvent) => {
    const { left, top } = host.current!.getBoundingClientRect();
    const at = { x: event.clientX - left, y: event.clientY - top };
    const inDrawing = toDrawing(view.current, at);
    let best: string | null = null;
    let near = NEAR / view.current.zoom;
    for (const link of links) {
      if (link.strength < 0.2) continue;
      const source = drawn.current.get(link.source);
      const target = drawn.current.get(link.target);
      if (!source || !target) continue;
      const far = distanceTo(link.route(source, target), inDrawing);
      if (far < near) {
        near = far;
        best = link.id;
      }
    }
    if (best === null) {
      if (pointed) point(null);
    } else if (
      !pointed ||
      !("link" in pointed.on) ||
      pointed.on.link !== best
    ) {
      point({ link: best }, at.x, at.y);
    }
  };
  const onMove = useEffectEvent((event: PointerEvent) => {
    if (event.pointerType === "touch" || event.buttons) return;
    const target = event.target as Element;
    const node = target.closest<HTMLElement>("[data-id]")?.dataset["id"];
    if (node) {
      if (!pointed || !("node" in pointed.on) || pointed.on.node !== node) {
        pointAtNode(node);
      }
      return;
    }
    if (target !== host.current && target !== world.current) {
      if (pointed) point(null);
      return;
    }
    findLink(event);
  });
  const onLeave = useEffectEvent(() => {
    if (pointed) point(null);
  });
  // A finger on a link has no pointer to rest there: a tap says what it is.
  const onClick = useEffectEvent((event: MouseEvent) => {
    if (event.target === host.current || event.target === world.current) {
      findLink(event);
    }
  });
  useEffect(() => {
    const element = host.current!;
    const move = (event: PointerEvent) => onMove(event);
    const leave = () => onLeave();
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerleave", leave);
    element.addEventListener("wheel", leave, { passive: true });
    const click = (event: MouseEvent) => onClick(event);
    element.addEventListener("click", click);
    return () => {
      element.removeEventListener("click", click);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", leave);
      element.removeEventListener("wheel", leave);
    };
  }, [host]);

  /* What is there ------------------------------------------------------------------------ */

  const shown = useMemo(
    () =>
      [...scene.boxes].filter(
        ([id, box]) => id === active || overlaps(box, sight.box),
      ),
    [scene, sight, active],
  );
  const says = pointed ? renderNote(pointed.on) : null;
  return (
    <>
      <div className="gr-stage" ref={host} role="group" aria-label={label}>
        <canvas ref={stage.canvas} className="gr-canvas" />
        <div
          className="gr-world"
          ref={world}
          data-pointed={lit ? "" : undefined}
        >
          {extras}
          {shown.map(([id, box]) => (
            <div
              key={id}
              data-id={id}
              data-lit={lit?.has(id) ? "" : undefined}
              className="gr-box"
              style={{
                // On its way from the last drawing, it is moved from where that had it.
                transform: `translate(${box.x}px, ${box.y}px)`,
                width: box.width,
                height: box.height,
              }}
              onFocus={(event) => {
                if (id !== active) onActive(id);
                if (event.target.matches(":focus-visible")) pointAtNode(id);
              }}
              onBlur={() => point(null)}
            >
              {renderCard(id, { tabIndex: id === active ? 0 : -1 })}
            </div>
          ))}
        </div>
        {pointed && says ? (
          <div
            className="gr-note"
            style={{
              ...(pointed.x > size.width / 2
                ? { right: Math.max(8, size.width - pointed.x - 30) }
                : { left: Math.max(8, pointed.x - 30) }),
              ...(pointed.y > size.height * 0.62
                ? {
                    bottom:
                      size.height -
                      pointed.y +
                      10 +
                      ("node" in pointed.on
                        ? (scene.boxes.get(pointed.on.node)?.height ?? 0) *
                          view.current.zoom
                        : 0),
                  }
                : { top: pointed.y + 10 }),
            }}
          >
            {says}
          </div>
        ) : null}
      </div>
      <StageControls
        view={route}
        zoomBy={stage.zoomBy}
        onFit={all}
        minimap={
          // Where nearly all of it is in sight, a map of it only covers it.
          scene.bounds.width * LEAST > size.width * 1.35 ||
          scene.bounds.height * LEAST > size.height * 1.35 ? (
            <Minimap
              canvas={minimap}
              bounds={scene.bounds}
              onGo={(to, still) =>
                stage.goTo(centred(to, size, view.current.zoom), still)
              }
            />
          ) : null
        }
      />
    </>
  );
}
