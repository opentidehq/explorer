"use client";

import {
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { DetectionMark, DETECTION_LABELS } from "@/components/detection-mark";
import { leftWithPane } from "@/components/library/focus";
import {
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { idle } from "@/lib/explorer/idle";
import type { LibraryGroup } from "@/lib/explorer/library";
import { chainOf, mapGroups } from "@/lib/explorer/map";
import { openObject, type Group, type LibraryView } from "@/lib/explorer/route";
import { currentAround } from "@/lib/map/current";
import {
  mapLayout,
  OTHERS,
  type MapHeading,
  type MapLayout,
  type MapMark,
} from "@/lib/map/layout";
import { Water } from "@/lib/map/water";
import { getType } from "@/lib/opentide/graph";
import { TYPE_LABELS } from "@/lib/opentide/type-names";
import { toggleClause } from "@/lib/search/filters";

let pen: CanvasRenderingContext2D | null = null;

/** The width of a heading's text (`.map-heading` in styles/library.css). */
function measure(text: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * 7;
  const { fontFamily } = getComputedStyle(document.body);
  pen.font = `600 13px ${fontFamily}`;
  return pen.measureText(text).width + 6;
}

/** Groups that the search language has a field for: their heading narrows the map to them. */
const FIELD_OF: Partial<
  Record<Group, "stage" | "tactic" | "detection" | "criticality" | "surface">
> = {
  stage: "stage",
  tactic: "tactic",
  detection: "detection",
  criticality: "criticality",
  surface: "surface",
};

function Heading({
  view,
  heading: { key, label, count, x, y, width },
}: {
  view: LibraryView;
  heading: MapHeading;
}) {
  const field = FIELD_OF[view.group];
  const content = (
    <>
      <span className="cut">{label}</span> <span className="n">{count}</span>
    </>
  );
  const style = { left: x, top: y, maxWidth: width ?? undefined };
  if (!label) return null;
  return field && key && key !== OTHERS ? (
    <RouteLink
      className="map-heading"
      style={style}
      title={`Only ${label}`}
      view={{ ...view, query: toggleClause(view.query, field, key) }}
    >
      {content}
    </RouteLink>
  ) : (
    <span className="map-heading" style={style}>
      {content}
    </span>
  );
}

/** Names listed in the note of a mark; the pane has them all. */
const MOST_LISTED = 5;

interface Pointed {
  id: string;
  /** How far down the view it is, from 0 to 1. */
  down: number;
}

/** Half the height of a name of two lines, and a little. */
const NAME_HALF = 24;

/** What a mark is, beside it while the pointer is on it. */
function Note({
  mark,
  down,
  width,
  named,
}: {
  mark: MapMark;
  down: number;
  width: number;
  /** Names stand beside the marks: the note keeps off them. */
  named: boolean;
}) {
  const catalog = useCatalog();
  const { id, x, y, radius, detection } = mark;
  const { graph, facts, summaries } = catalog;
  const linked = [...chainOf(catalog, id).ids].filter((other) => other !== id);
  // On the side that has room for it.
  const left = x > width / 2;
  return (
    <div
      className="map-note"
      style={{
        // Lower than the mark at the top of the view and higher at the foot: inside it.
        top: named ? y + (down < 0.5 ? NAME_HALF : -NAME_HALF) : y,
        transform: `translateY(${-100 * (named ? Math.round(down) : down)}%)`,
        ...(left
          ? { right: width - x + radius + 14 }
          : { left: x + radius + 14 }),
      }}
    >
      <b>{summaries.get(id)?.name}</b>
      <span className="map-says">
        <DetectionMark state={detection} decorative />
        {[DETECTION_LABELS[detection], facts.get(id)?.criticality]
          .filter(Boolean)
          .join(", ")}
      </span>
      {linked.length ? (
        <ul>
          {linked.slice(0, MOST_LISTED).map((other) => {
            const { name, type } = summaries.get(other)!;
            return (
              <li key={other} className="cut">
                <span>{TYPE_LABELS[type]}</span> {name}
              </li>
            );
          })}
          {linked.length > MOST_LISTED ? (
            <li>and {linked.length - MOST_LISTED} more linked to it</li>
          ) : null}
        </ul>
      ) : getType(graph, id) === "threat" ? (
        <span>Not linked to another threat</span>
      ) : null}
    </div>
  );
}

/** Layouts this close together are one resize, and the marks do not travel for each. */
const RESIZING = 250;

/** The water behind the headings and names: made once, and told what changed. */
function useWater(
  layout: MapLayout | null,
  size: { width: number; height: number },
  hot: string | null,
  selected: string | null,
) {
  const catalog = useCatalog();
  const host = useRef<HTMLDivElement>(null);
  const water = useRef<Water | null>(null);
  const placed = useRef(0);

  useLayoutEffect(() => {
    // Its own canvas: a context that was let go of cannot be asked for again.
    const canvas = document.createElement("canvas");
    host.current!.append(canvas);
    const made = new Water(canvas);
    water.current = made;
    return () => {
      made.destroy();
      canvas.remove();
      water.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!layout || !size.width) return;
    const now = performance.now();
    const again = now - placed.current < RESIZING;
    water.current?.resize(size.width, size.height);
    water.current?.setMarks(layout.marks, placed.current === 0 || again);
    placed.current = now;
  }, [layout, size]);

  // The current is worked out once the marks are drawn: the water around them can wait.
  useEffect(() => {
    if (!layout || !size.width) return;
    let stale = false;
    void idle().then(() => {
      if (stale) return;
      water.current?.setCurrent(
        currentAround(layout.marks, {
          width: size.width,
          height: layout.height,
          vertical: layout.vertical,
        }),
      );
    });
    return () => {
      stale = true;
    };
  }, [layout, size.width]);

  useLayoutEffect(() => {
    if (!layout) return;
    const places = new Map(layout.marks.map((mark) => [mark.id, mark]));
    const id = hot ?? selected;
    const chain = id === null ? null : chainOf(catalog, id);
    // Few enough to have their names have room for their links too.
    const links =
      chain?.links ??
      (layout.names.length
        ? layout.marks.flatMap(({ id: source }) =>
            (catalog.corpus.outgoing.get(source) ?? []).map(({ target }) => ({
              source,
              target,
            })),
          )
        : []);
    water.current?.setFocus({
      hot,
      selected,
      lit: hot === null ? null : (chain?.ids ?? null),
    });
    water.current?.setLinks(
      links.flatMap(({ source, target }) => {
        const from = places.get(source);
        const to = places.get(target);
        return from && to
          ? [{ from, to, detected: to.detection !== "none" }]
          : [];
      }),
    );
  }, [catalog, layout, hot, selected]);

  return { host, water };
}

/**
 * The library as marks in the water: every object at once, a column for each heading of the
 * list, red where nothing detects it. Pointing at a mark names it and lights what it is
 * linked to; a click opens it. The list has the same objects as text.
 */
export function ObjectMap({
  view,
  groups,
}: {
  view: LibraryView;
  groups: readonly LibraryGroup[];
}) {
  const catalog = useCatalog();
  const { openObject: show, setSequence } = useExplorerActions();
  const selected = useExplorer((s) =>
    s.route.open?.kind === "object" ? s.route.open.id : null,
  );
  const scroller = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [hot, setHot] = useState<Pointed | null>(null);
  const size = useDeferredValue(box);

  useLayoutEffect(() => {
    const element = scroller.current!;
    const read = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setBox((was) =>
        was.width === width && was.height === height ? was : { width, height },
      );
    };
    read();
    const resized = new ResizeObserver(read);
    resized.observe(element);
    return () => resized.disconnect();
  }, []);

  const items = useMemo(() => mapGroups(catalog, groups), [catalog, groups]);
  const layout = useMemo(
    () => (size.width ? mapLayout(items, { ...size, measure }) : null),
    [items, size],
  );
  // A mark that a filter took away is not pointed at any more.
  const pointed =
    hot === null ? undefined : layout?.marks.find(({ id }) => id === hot.id);
  const { host, water } = useWater(layout, size, pointed?.id ?? null, selected);

  // Arrows go down a column and on to the top of the next.
  useEffect(() => {
    if (layout) setSequence(layout.marks.map(({ id }) => id));
  }, [layout, setSequence]);

  const wasSelected = useRef(selected);
  useEffect(() => {
    const closed = wasSelected.current !== null && selected === null;
    wasSelected.current = selected;
    if (closed && leftWithPane()) {
      scroller.current?.focus({ preventScroll: true });
    }
  }, [selected]);

  const place = useEffectEvent((id: string) =>
    layout?.marks.find((mark) => mark.id === id),
  );
  useEffect(() => {
    const element = scroller.current!;
    const mark = selected === null ? undefined : place(selected);
    if (!mark) return;
    const { scrollTop, clientHeight } = element;
    if (mark.y < scrollTop + 40 || mark.y > scrollTop + clientHeight - 40) {
      element.scrollTo({ top: mark.y - clientHeight / 2 });
    }
  }, [selected, layout]);

  const at = (event: PointerEvent | React.MouseEvent): MapMark | null => {
    const { left, top } = scroller.current!.getBoundingClientRect();
    return (
      water.current?.near(
        event.clientX - left,
        event.clientY - top + scroller.current!.scrollTop,
      ) ?? null
    );
  };

  /** Left and right: the mark in the next column that is nearest in height. */
  const onKeyDown = (event: KeyboardEvent) => {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!way || !layout || event.altKey || event.metaKey) return;
    const from = layout.marks.find(({ id }) => id === selected);
    const to = from ? beside(layout.marks, from, way) : layout.marks[0];
    if (!to) return;
    event.preventDefault();
    setHot(null);
    show(to.id, { replace: selected !== null });
  };

  return (
    // Keyboard and pointer work it as one thing; what is in it has links of its own.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      className="scroll map"
      ref={scroller}
      data-walk=""
      data-hot={pointed ? "" : undefined}
      // It takes the arrow keys, as a list does.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      role="group"
      aria-label="Map of the library. The arrow keys open one object after another; the list has the same objects as text."
      onKeyDown={onKeyDown}
      onScroll={(event) =>
        water.current?.scrollTo(event.currentTarget.scrollTop)
      }
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return;
        const mark = at(event);
        const { top, height } = event.currentTarget.getBoundingClientRect();
        setHot((was) =>
          !mark
            ? null
            : was?.id === mark.id
              ? was
              : { id: mark.id, down: (event.clientY - top) / height },
        );
      }}
      onPointerLeave={() => setHot(null)}
      onClick={(event) => {
        if ((event.target as Element).closest("a")) return;
        const mark = at(event);
        if (!mark) return;
        // The map makes room for the pane, and another mark is under the pointer.
        setHot(null);
        show(mark.id);
      }}
    >
      <div
        className="map-water"
        ref={host}
        style={{ height: box.height }}
        aria-hidden="true"
      />
      {layout ? (
        <div className="map-stage" style={{ height: layout.height }}>
          {layout.headings.map((heading) => (
            <Heading key={heading.key} view={view} heading={heading} />
          ))}
          {layout.names.map(({ id, x, y, width, lines }) => (
            <RouteLink
              key={id}
              className={lines === 1 ? "map-name cut" : "map-name"}
              style={{ left: x, top: y, maxWidth: width }}
              open={openObject(getType(catalog.graph, id)!, id)}
              aria-current={id === selected ? "true" : undefined}
              data-hot={id === pointed?.id ? "" : undefined}
              tabIndex={-1}
            >
              {catalog.summaries.get(id)?.name}
            </RouteLink>
          ))}
          {hot && pointed ? (
            <Note
              mark={pointed}
              down={hot.down}
              width={size.width}
              named={layout.names.length > 0}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** How much a step to the side costs next to one up or down. */
const SIDEWAYS = 0.35;
/** Nearer than this is the same column. */
const SAME = 24;

function beside(
  marks: readonly MapMark[],
  from: MapMark,
  way: number,
): MapMark | undefined {
  let best: MapMark | undefined;
  let least = Infinity;
  for (const mark of marks) {
    const across = (mark.x - from.x) * way;
    if (across < SAME) continue;
    const cost = across * SIDEWAYS + Math.abs(mark.y - from.y);
    if (cost < least) {
      least = cost;
      best = mark;
    }
  }
  return best;
}
