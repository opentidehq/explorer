"use client";

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  drawLinks,
  drawMark,
  STROKES,
  type DrawnLink,
} from "@/components/graph/draw";
import { LinkWords, ObjectNote } from "@/components/graph/link-note";
import { drawMinimap, Minimap } from "@/components/graph/minimap";
import { StageControls } from "@/components/graph/stage-controls";
import { useMeasure, type Measure } from "@/components/graph/use-measure";
import { useStage } from "@/components/graph/use-stage";
import { useStageKeys } from "@/components/graph/use-stage-keys";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { NARROW, useMedia } from "@/components/shell/use-media";
import { nameOf, type Catalog } from "@/lib/explorer/catalog";
import { detectionOf } from "@/lib/explorer/detection";
import { openObject, type GraphView } from "@/lib/explorer/route";
import { countLabel, type LibraryPaths } from "@/lib/graph/analysis";
import { drawnAs } from "@/lib/graph/around";
import { discLayout, type Disc } from "@/lib/graph/discs";
import { boundsOf, overlaps, type Box, type Point } from "@/lib/graph/geometry";
import { chosenLabels, type Labelled } from "@/lib/graph/labels";
import {
  clusterInput,
  clusterName,
  placesById,
  type OverviewCluster,
  type OverviewModel,
} from "@/lib/graph/overview";
import { layOut } from "@/lib/graph/overview-client";
import {
  linksOf,
  otherEnd,
  relationGraph,
  type GraphLink,
  type Relation,
} from "@/lib/graph/relations";
import {
  centred,
  fitted,
  revealing,
  toDrawing,
  toScreen,
} from "@/lib/graph/viewport";
import { walkFrom, type Direction } from "@/lib/graph/walk";
import { getType } from "@/lib/opentide/graph";

/* The sizes of `.gr-label` in styles/graph.css. */
const LABEL = "500 11.5px";
const LABEL_LINE = 14;
const LABEL_WIDTH = 126;
/** Names on the page at once: past this nobody reads them, and the browser feels it. */
const MOST_LABELS = 180;
const ZOOM = { min: 0.05, max: 3 };
/** Fitted into its place, with room at the edges for the names beside the outermost marks. */
const FIT = { min: ZOOM.min, max: 1.2 };
/** One cluster, near enough that its names are written. */
const CLOSE = { min: ZOOM.min, max: 2 };
const NAMES = { x: 100, y: 40 };
const EDGES = { x: 12, y: 16 };
/* The size of `.gr-head`. */
const HEAD = "600 13px";
const HEAD_HEIGHT = 24;
const headWidth = ({ width }: Measure, { value, ids }: OverviewCluster) =>
  Math.ceil(width(`${value?.label} ${ids.length}`, HEAD)) + 16;
/** What the bars and the list leave of the window; a phone scrolls down two views of it. */
const sheetSize = () => {
  const { innerWidth, innerHeight } = window;
  return innerWidth > innerHeight
    ? { width: innerWidth - 350, height: innerHeight - 200 }
    : { width: innerWidth - 24, height: 2 * (innerHeight - 280) };
};
const SMALL = 700;
const NEAR_ENOUGH = 0.6;
const NEAR = 6;

interface Places {
  marks: ReadonlyMap<string, Point>;
  /** Where the clusters are discs, one for each. */
  discs: readonly Disc[];
}

const layouts = new WeakMap<Catalog, Map<string, Promise<Places>>>();

function labelRoom({ lines, width }: Measure, name: string) {
  const long = Math.min(LABEL_WIDTH, Math.ceil(width(name, LABEL)) + 6);
  return {
    width: long,
    height: LABEL_LINE * Math.min(2, lines(name, LABEL_WIDTH - 6, LABEL)) + 2,
  };
}

/** Where everything stands: worked out once for each choice of what is shown. */
function usePlaces(model: OverviewModel, key: string): Places | null {
  const catalog = useCatalog();
  const measure = useMeasure();
  const [found, setFound] = useState<{ key: string; places: Places } | null>(
    null,
  );
  useEffect(() => {
    let known = layouts.get(catalog);
    if (!known) layouts.set(catalog, (known = new Map()));
    let places = known.get(key);
    if (!places) {
      // Of the window, not of the view: opening an object must not move everything.
      if (model.clusters[0]?.value) {
        const { discs, places: at } = discLayout(
          model.clusters.map((cluster) => ({
            count: cluster.ids.length,
            name: { width: headWidth(measure, cluster), height: HEAD_HEIGHT },
          })),
          sheetSize(),
        );
        places = Promise.resolve({
          discs,
          marks: new Map(
            model.clusters.flatMap(({ ids }, c) =>
              ids.map((id, i) => [id, at[c]![i]!] as const),
            ),
          ),
        });
      } else {
        places = layOut({
          clusters: model.clusters.map((cluster) =>
            clusterInput(cluster, (id) => {
              const { width, height } = labelRoom(measure, nameOf(catalog, id));
              return { width: width + 10, height: height + 24 };
            }),
          ),
          aspect: window.innerWidth > window.innerHeight ? 1.6 : 0.62,
        }).then((layout) => ({ marks: placesById(model, layout), discs: [] }));
      }
      known.set(key, places);
    }
    let gone = false;
    void places.then((done) => {
      if (!gone) setFound({ key, places: done });
    });
    return () => {
      gone = true;
    };
  }, [catalog, model, key, measure]);
  return found && found.key === key ? found.places : null;
}

const radiusOf = (degree: number) => Math.min(11, 4 + Math.sqrt(degree) * 1.2);

/** Marks get smaller with the drawing, but slower: in a disc less so, as they must not touch. */
const shrinkAt = (zoom: number, inDiscs: boolean) =>
  Math.min(1, inDiscs ? 0.4 + zoom * 0.8 : 0.45 + zoom * 0.9);

type On = { node: string } | { link: GraphLink };

/**
 * The whole library at once: a mark for each object, coloured by how far detection gets, in
 * clusters by what the reader chose. As many names as fit are written; closer up, more.
 */
export function OverviewView({
  view,
  model,
  modelKey,
  paths,
  matches,
  highlight,
  selected,
  cluster,
  onPick,
}: {
  view: GraphView;
  model: OverviewModel;
  modelKey: string;
  paths: LibraryPaths;
  matches: ReadonlySet<string> | null;
  /** What the panel beside points at. */
  highlight: ReadonlySet<string> | null;
  /** What is open, or picked on a narrow window. */
  selected: string | null;
  /** The cluster to go to, a new object for each time it is asked for. */
  cluster: { cluster: OverviewCluster } | null;
  onPick: (id: string) => void;
}) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const measure = useMeasure();
  const narrow = useMedia(NARROW);
  const places = usePlaces(model, modelKey);
  const labels = useRef<HTMLDivElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  /** The cluster whose name is pointed at. */
  const [headed, setHeaded] = useState<OverviewCluster | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [pointed, setPointed] = useState<(Point & { on: On }) | null>(null);

  const marks = useMemo(() => {
    if (!places) return [];
    // The most linked are named first, and drawn last.
    return [...places.marks]
      .map(([id, { x, y }]) => ({
        id,
        x,
        y,
        radius: radiusOf(model.degree.get(id) ?? 0),
        degree: model.degree.get(id) ?? 0,
        type: getType(catalog.graph, id)!,
        state: detectionOf(catalog.graph, id),
        ...labelRoom(measure, nameOf(catalog, id)),
      }))
      .toSorted((a, b) => b.degree - a.degree);
  }, [places, model, catalog, measure]);
  const markOf = useMemo(
    () => new Map(marks.map((mark) => [mark.id, mark])),
    [marks],
  );
  const discs = places?.discs;
  const inDiscs = Boolean(discs?.length);
  const edges = inDiscs ? EDGES : NAMES;
  const bounds = useMemo<Box>(
    () =>
      boundsOf(
        discs?.length
          ? discs.map(({ x, y, radius, width, head }) => ({
              x: x - width / 2,
              y: y - radius - head,
              width,
              height: 2 * radius + head,
            }))
          : marks.map(({ x, y, width, height, radius }) => ({
              x: x - width / 2,
              y: y - radius,
              width,
              height: height + 2 * radius,
            })),
      ),
    [marks, discs],
  );
  const minimapMarks = useMemo(
    () =>
      marks.map(({ x, y, state }) => ({
        x: x - 14,
        y: y - 14,
        width: 28,
        height: 28,
        color: state === "none" ? "#ff6b5e" : "#ffcc00",
      })),
    [marks],
  );
  const { hide } = view;
  const drawn = useMemo(() => {
    const shows = (relation: Relation) => !hide.includes(relation);
    return model.links.map((link) => ({
      link,
      relation: drawnAs(link, shows)!,
    }));
  }, [model, hide]);

  const on = pointed && "node" in pointed.on ? pointed.on.node : null;
  const onLink = pointed && "link" in pointed.on ? pointed.on.link : null;
  const hub = on ?? (onLink || headed || highlight ? null : selected);
  /** What stands out, and everything linked to it. */
  const lit = useMemo(() => {
    if (onLink) return new Set([onLink.source, onLink.target]);
    if (hub !== null && markOf.has(hub)) {
      const near = new Set([hub]);
      for (const link of linksOf(relationGraph(catalog), hub)) {
        const other = otherEnd(link, hub);
        if (markOf.has(other)) near.add(other);
      }
      return near;
    }
    return headed ? new Set(headed.having) : (highlight ?? matches);
  }, [catalog, hub, onLink, markOf, headed, highlight, matches]);

  const rendered = useRef(1);
  const stage = useStage({
    bounds,
    zoom: ZOOM,
    everyZoom: true,
    paint: (pen, now, size) => {
      const { x, y, zoom } = now;
      if (labels.current) {
        // Between two renderings the names move with their marks, a little too large or small.
        labels.current.style.transform = `translate(${x}px, ${y}px) scale(${zoom / rendered.current})`;
      }
      const corner = toDrawing(now, { x: 0, y: 0 });
      drawMinimap(minimap.current, minimapMarks, {
        bounds,
        sight: {
          ...corner,
          width: size.width / zoom,
          height: size.height / zoom,
        },
        centre: null,
      });
      if (!pen) return 0;
      const shrink = shrinkAt(zoom, inDiscs);
      const at = (mark: Point) => ({
        x: mark.x * zoom + x,
        y: mark.y * zoom + y,
      });
      for (const disc of discs ?? []) {
        const place = at(disc);
        pen.beginPath();
        pen.arc(place.x, place.y, disc.radius * zoom, 0, 2 * Math.PI);
        pen.fillStyle = "#0a24ac";
        pen.fill();
      }
      const lines: DrawnLink[] = [];
      let near = 0;
      for (const { link, relation } of drawn) {
        const source = markOf.get(link.source);
        const target = markOf.get(link.target);
        if (!source || !target) continue;
        const a = at(source);
        const b = at(target);
        if (
          Math.max(a.x, b.x) < 0 ||
          Math.max(a.y, b.y) < 0 ||
          Math.min(a.x, b.x) > size.width ||
          Math.min(a.y, b.y) > size.height
        ) {
          continue;
        }
        near += 1;
        const long = Math.hypot(b.x - a.x, b.y - a.y);
        const from = source.radius * shrink + 1;
        const to = target.radius * shrink + 2;
        if (long <= from + to) continue;
        const dx = (b.x - a.x) / long;
        const dy = (b.y - a.y) / long;
        const start = { x: a.x + dx * from, y: a.y + dy * from };
        const end = { x: b.x - dx * to, y: b.y - dy * to };
        const own = onLink
          ? link === onLink
          : hub !== null && (link.source === hub || link.target === hub);
        const found =
          lit !== null && lit.has(link.source) && lit.has(link.target);
        lines.push({
          curve: [
            start.x,
            start.y,
            start.x,
            start.y,
            end.x,
            end.y,
            end.x,
            end.y,
          ],
          stroke: STROKES[relation],
          strength: own
            ? 1
            : lit === null
              ? inDiscs
                ? // From disc to disc they are many: they show that there are some.
                  0.12
                : 0.45
              : hub === null && found
                ? 0.6
                : 0.13,
        });
      }
      drawLinks(
        pen,
        lines,
        1,
        (near < 900 && !(inDiscs && lit === null)) || zoom > 0.8,
      );
      for (let i = marks.length - 1; i >= 0; i -= 1) {
        const mark = marks[i]!;
        const place = at(mark);
        const radius = mark.radius * shrink;
        if (
          place.x < -radius ||
          place.y < -radius ||
          place.x > size.width + radius ||
          place.y > size.height + radius
        ) {
          continue;
        }
        pen.globalAlpha = lit === null || lit.has(mark.id) ? 1 : 0.25;
        drawMark(pen, place, radius, mark.type, mark.state);
        if (mark.id === selected || mark.id === on) {
          pen.beginPath();
          pen.arc(place.x, place.y, radius + 4, 0, 2 * Math.PI);
          pen.strokeStyle = "#fff";
          pen.lineWidth = 2;
          pen.stroke();
        }
      }
      pen.globalAlpha = 1;
      return near;
    },
  });
  const { host, view: now, size, sight, moved } = stage;

  // All of it to begin with, and again while its place changes and nobody has moved it.
  const shownBounds = useRef<Box | null>(null);
  useLayoutEffect(() => {
    if (!size.width || !marks.length) return;
    const first = shownBounds.current !== bounds;
    shownBounds.current = bounds;
    const mark = selected === null ? undefined : markOf.get(selected);
    const around = mark && {
      x: mark.x - 80,
      y: mark.y - 40,
      width: 160,
      height: 80,
    };
    // On a phone all of it is a speck: there it starts at the most linked object.
    const whole = () => {
      const all = fitted(bounds, size, FIT, edges);
      if (inDiscs) {
        const wide = fitted({ ...bounds, height: 1 }, size, FIT, edges);
        // There the discs start at their top, as wide as fits.
        return size.width < SMALL && wide.zoom > all.zoom
          ? { ...wide, y: edges.y - bounds.y * wide.zoom }
          : all;
      }
      return size.width < SMALL && all.zoom < NEAR_ENOUGH
        ? centred(marks[0]!, size, NEAR_ENOUGH)
        : all;
    };
    if (first) {
      stage.settle();
      stage.show(mark ? centred(mark, size, 0.8) : whole());
    } else if (around) {
      // Opened at the edge, or covered by the pane that opened: its links are what is asked for.
      const { x, y, zoom } = revealing(now.current, around, size);
      if (x !== now.current.x || y !== now.current.y) {
        stage.glide(centred(mark, size, zoom));
      }
    } else if (!moved.current) {
      stage.show(whole());
    }
    // The stage's functions stay the same.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [bounds, size, marks, selected]);

  const goToCluster = (asked: OverviewCluster) => {
    const disc = discs?.[model.clusters.indexOf(asked)];
    if (disc) {
      const { x, y, radius, head } = disc;
      const box = {
        x: x - radius,
        y: y - radius - head,
        width: 2 * radius,
        height: 2 * radius + head,
      };
      stage.goTo(fitted(box, size, CLOSE, EDGES));
      return;
    }
    const { ids } = asked;
    const boxes = ids.flatMap((id) => {
      const mark = markOf.get(id);
      return mark
        ? [{ x: mark.x - 70, y: mark.y - 20, width: 140, height: 60 }]
        : [];
    });
    stage.goTo(fitted(boundsOf(boxes), size, CLOSE, NAMES));
  };
  useEffect(() => {
    if (!cluster || !size.width) return;
    goToCluster(cluster.cluster);
    // Asked for once; what changes later does not ask again.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [cluster]);

  /* Names -------------------------------------------------------------------------------- */

  const active =
    focused && markOf.has(focused)
      ? focused
      : selected && markOf.has(selected)
        ? selected
        : (marks[0]?.id ?? null);
  /** The names of the clusters: the larger one where two would cover each other. */
  const heads = useMemo(() => {
    const { zoom } = sight;
    const shown: Array<Box & { cluster: OverviewCluster }> = [];
    const bySize = (discs ?? [])
      .map((disc, i) => ({ disc, cluster: model.clusters[i]! }))
      .toSorted((a, b) => b.disc.radius - a.disc.radius);
    for (const { disc, cluster: own } of bySize) {
      const width = headWidth(measure, own);
      const box = {
        x: disc.x * zoom - width / 2,
        y: (disc.y - disc.radius) * zoom - HEAD_HEIGHT,
        width,
        height: HEAD_HEIGHT,
      };
      if (!shown.some((other) => overlaps(box, other))) {
        shown.push({ ...box, cluster: own });
      }
    }
    return shown;
  }, [discs, sight, model, measure]);
  const named = useMemo(() => {
    const { zoom, box } = sight;
    const shrink = shrinkAt(zoom, inDiscs);
    const always = new Set([active, on, selected].filter((id) => id !== null));
    const important = (id: string) =>
      always.has(id) ? 0 : lit?.has(id) ? 1 : 2;
    const inOrder: Labelled[] = marks.map((mark) => ({
      id: mark.id,
      x: (mark.x - box.x) * zoom,
      y: (mark.y - box.y) * zoom,
      radius: mark.radius * shrink,
      width: mark.width,
      height: mark.height,
    }));
    if (lit || always.size) {
      inOrder.sort((a, b) => important(a.id) - important(b.id));
    }
    return chosenLabels(
      inOrder,
      { width: box.width * zoom, height: box.height * zoom },
      always,
      MOST_LABELS,
      heads.map((head) => ({
        ...head,
        x: head.x - box.x * zoom,
        y: head.y - box.y * zoom,
      })),
      inDiscs && !lit ? 0 : undefined,
      // The discs fill their place: what goes beyond them would be cut off.
      inDiscs
        ? {
            x: (bounds.x - box.x) * zoom,
            y: (bounds.y - box.y) * zoom,
            width: bounds.width * zoom,
            height: bounds.height * zoom,
          }
        : null,
    );
  }, [marks, sight, active, on, selected, lit, heads, inDiscs, bounds]);
  useLayoutEffect(() => {
    rendered.current = sight.zoom;
    stage.repaint();
  });

  /* The pointer and the keyboard ----------------------------------------------------------- */

  const under = (event: MouseEvent): On | null => {
    const { left, top } = host.current!.getBoundingClientRect();
    const place = toDrawing(now.current, {
      x: event.clientX - left,
      y: event.clientY - top,
    });
    const { zoom } = now.current;
    const shrink = shrinkAt(zoom, inDiscs);
    let best: On | null = null;
    let near = narrow ? 22 : NEAR + 3;
    for (const mark of marks) {
      const far =
        Math.hypot(mark.x - place.x, mark.y - place.y) * zoom -
        mark.radius * shrink;
      if (far < near) {
        near = far;
        best = { node: mark.id };
      }
    }
    if (best) return best;
    near = NEAR / zoom;
    for (const { link } of drawn) {
      const a = markOf.get(link.source);
      const b = markOf.get(link.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.min(
        1,
        Math.max(
          0,
          ((place.x - a.x) * dx + (place.y - a.y) * dy) /
            (dx * dx + dy * dy || 1),
        ),
      );
      const far = Math.hypot(a.x + t * dx - place.x, a.y + t * dy - place.y);
      if (far < near) {
        near = far;
        best = { link };
      }
    }
    return best;
  };
  const point = (next: On | null, x = 0, y = 0) => {
    const same =
      next && pointed
        ? "node" in next
          ? "node" in pointed.on && pointed.on.node === next.node
          : "link" in pointed.on && pointed.on.link === next.link
        : !next && !pointed;
    if (same) return;
    if (next && "node" in next) {
      const mark = markOf.get(next.node)!;
      const place = toScreen(now.current, mark);
      setPointed({ on: next, x: place.x, y: place.y + 8 });
    } else setPointed(next && { on: next, x, y });
  };
  const show = (id: string) => {
    if (narrow) onPick(id);
    else navigate({ open: openObject(getType(catalog.graph, id)!, id) });
  };
  const onMove = useEffectEvent((event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    if (event.buttons) return point(null);
    const target = event.target as Element;
    const id = target.closest<HTMLElement>("[data-id]")?.dataset["id"];
    if (id) return point({ node: id });
    if (target !== host.current) return point(null);
    const { left, top } = host.current.getBoundingClientRect();
    point(under(event), event.clientX - left, event.clientY - top);
  });
  const onLeave = useEffectEvent(() => point(null));
  const onClick = useEffectEvent((event: MouseEvent) => {
    const element = host.current;
    if (!element || event.target !== element) return;
    const found = under(event);
    if (found && "node" in found) show(found.node);
    else if (found) {
      const { left, top } = element.getBoundingClientRect();
      point(found, event.clientX - left, event.clientY - top);
    } else point(null);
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

  const toFocus = useRef<string | null>(null);
  useEffect(() => {
    if (toFocus.current === null) return;
    const element = labels.current?.querySelector<HTMLElement>(
      `[data-id="${CSS.escape(toFocus.current)}"]`,
    );
    if (!element) return;
    toFocus.current = null;
    element.focus({ preventScroll: true });
  });
  const all = () => stage.glide(fitted(bounds, size, FIT, edges));
  const boxes = useMemo(
    () =>
      new Map(
        marks.map(({ id, x, y }) => [
          id,
          { x: x - 10, y: y - 10, width: 20, height: 20 },
        ]),
      ),
    [marks],
  );
  useStageKeys(host, {
    onArrow: (direction: Direction) => {
      if (active === null) return;
      const linked = new Set(
        linksOf(relationGraph(catalog), active).map((link) =>
          otherEnd(link, active),
        ),
      );
      const next = host.current?.contains(document.activeElement)
        ? (walkFrom(boxes, linked, active, direction, true) ?? active)
        : active;
      const mark = markOf.get(next)!;
      toFocus.current = next;
      setFocused(next);
      setPointed(null);
      stage.glide(
        revealing(
          now.current,
          { x: mark.x - 60, y: mark.y - 20, width: 120, height: 60 },
          size,
        ),
      );
    },
    onZoom: stage.zoomBy,
    onFit: all,
  });

  const { counts } = paths;
  return (
    <div className="gr-place">
      <div
        className="gr-stage"
        ref={host}
        role="group"
        aria-label="The whole library"
        data-on={pointed ? "" : undefined}
      >
        <canvas ref={stage.canvas} className="gr-canvas" />
        {places ? null : (
          <p className="gr-wait" role="status">
            Placing {marks.length || model.degree.size} objects
          </p>
        )}
        <div
          className="gr-labels"
          ref={labels}
          data-discs={inDiscs ? "" : undefined}
        >
          {heads.map(({ x, y, width, cluster: group }) => {
            return (
              <button
                key={group.value!.key}
                type="button"
                className="gr-head"
                title={
                  group.having.length > group.ids.length
                    ? `${group.ids.length} stand here, ${group.having.length} have it`
                    : undefined
                }
                style={{ left: x, top: y, width }}
                onPointerEnter={(event) => {
                  if (event.pointerType !== "touch") setHeaded(group);
                }}
                onPointerLeave={() => setHeaded(null)}
                onFocus={(event) => {
                  if (event.target.matches(":focus-visible")) setHeaded(group);
                }}
                onBlur={() => setHeaded(null)}
                onClick={() => goToCluster(group)}
              >
                {clusterName(group, (id) => nameOf(catalog, id))}{" "}
                <span className="n">{group.ids.length}</span>
              </button>
            );
          })}
          {named.map(({ id, side, left, top }) => {
            const mark = markOf.get(id)!;
            const { zoom, box } = sight;
            return (
              <RouteLink
                key={id}
                open={openObject(mark.type, id)}
                className="gr-label"
                data-id={id}
                data-side={side}
                data-faint={lit && !lit.has(id) ? "" : undefined}
                aria-current={id === selected ? "true" : undefined}
                tabIndex={id === active ? 0 : -1}
                draggable={false}
                style={{
                  left: left + box.x * zoom,
                  top: top + box.y * zoom,
                  width: mark.width,
                }}
                onFocus={(event) => {
                  setFocused(id);
                  if (event.target.matches(":focus-visible")) {
                    point({ node: id });
                  }
                }}
                onBlur={() => point(null)}
                onClick={(event) => {
                  if (!narrow || event.metaKey || event.ctrlKey) return;
                  event.preventDefault();
                  onPick(id);
                }}
              >
                <span>{nameOf(catalog, id)}</span>
              </RouteLink>
            );
          })}
        </div>
        {pointed ? (
          <div
            className="gr-note"
            style={{
              ...(pointed.x > size.width / 2
                ? { right: Math.max(8, size.width - pointed.x + 14) }
                : { left: Math.max(8, pointed.x + 14) }),
              ...(pointed.y > size.height * 0.62
                ? { bottom: size.height - pointed.y + 10 }
                : { top: pointed.y + 10 }),
            }}
          >
            {"link" in pointed.on ? (
              <LinkWords link={pointed.on.link} />
            ) : (
              <ObjectNote id={pointed.on.node}>
                <p className="gr-facts">
                  {`${model.degree.get(pointed.on.node) ?? 0} links`}
                  {counts.through(pointed.on.node) > 0
                    ? `, on ${countLabel(counts.through(pointed.on.node))} of ${countLabel(counts.total)} attack paths`
                    : ""}
                </p>
              </ObjectNote>
            )}
          </div>
        ) : null}
      </div>
      <StageControls
        view={view}
        zoomBy={stage.zoomBy}
        onFit={all}
        minimap={
          <Minimap
            canvas={minimap}
            bounds={bounds}
            onGo={(place, still) =>
              stage.goTo(centred(place, size, now.current.zoom), still)
            }
          />
        }
      />
    </div>
  );
}
