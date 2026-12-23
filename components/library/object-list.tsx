"use client";

import {
  memo,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { DetectionMark } from "@/components/detection-mark";
import { focusPane, leftWithPane } from "@/components/library/focus";
import { columnsFor, type Column } from "@/components/library/columns";
import {
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { DownIcon, NextIcon, UpIcon } from "@/components/shell/icons";
import { useMedia } from "@/components/shell/use-media";
import type { Catalog } from "@/lib/explorer/catalog";
import {
  FIRST_DESCENDING,
  type LibraryGroup,
  type LibraryRow,
} from "@/lib/explorer/library";
import {
  openObject,
  type LibraryView,
  type SortKey,
} from "@/lib/explorer/route";
import { snippet } from "@/lib/explorer/snippet";
import { listLayout, visibleRows, type ListLayout } from "@/lib/explorer/rows";

/** Heights of styles/shell.css: a row, a row on a phone, a heading, the columns' names. */
const ROW = 32;
const PHONE_ROW = 52;
const HEADING = 30;
const PHONE_HEADING = 44;
const HEAD = 28;

/** Where each list was scrolled to, so that coming back to it finds the same rows. */
const scrolls = new WeakMap<Catalog, Map<string, number>>();

function scrollsOf(catalog: Catalog): Map<string, number> {
  let places = scrolls.get(catalog);
  if (!places) scrolls.set(catalog, (places = new Map()));
  return places;
}

const Row = memo(function Row({
  row,
  top,
  index,
  columns,
  open,
  current,
  last,
}: {
  row: LibraryRow;
  top: number;
  /** One-based among all the rows, for a screen reader. */
  index: number;
  columns: readonly Column[];
  /** It is what the pane shows. */
  open: boolean;
  /** The one row Tab stops at. */
  current: boolean;
  /** The last that was open, now that nothing is: where the arrows go on from. */
  last: boolean;
}) {
  const catalog = useCatalog();
  const { uuid, name, type } = row.summary;
  return (
    <div
      className="tr"
      role="row"
      aria-rowindex={index}
      data-row={uuid}
      data-cursor={last ? "" : undefined}
      data-linked={row.linked ? "" : undefined}
      style={{ top }}
    >
      <span className="lib-mark" role="cell">
        <DetectionMark state={row.facts.detection} />
      </span>
      <span className="td main lib-name" role="cell">
        <RouteLink
          className="cover"
          open={openObject(type, uuid)}
          aria-current={open ? "true" : undefined}
          tabIndex={current ? 0 : -1}
          title={name}
          onClick={(event) => {
            // Enter on what is already open goes on into it.
            if (open && event.detail === 0) {
              event.preventDefault();
              focusPane();
            }
          }}
        >
          {name}
        </RouteLink>
        <span className="lib-snippet" aria-hidden="true">
          {snippet(catalog.bundle.flatIndex[uuid])}
        </span>
      </span>
      {columns.map(({ key, cell }) => (
        <span key={key} className="td" role="cell">
          {cell(row, catalog)}
        </span>
      ))}
    </div>
  );
});

function SortButton({
  sort: { key, descending },
  by,
  label,
  onSort,
}: {
  sort: LibraryView["sort"];
  by: SortKey;
  label: string;
  onSort: (sort: LibraryView["sort"]) => void;
}) {
  const on = key === by;
  return (
    <button
      type="button"
      onClick={() =>
        onSort({ key: by, descending: on ? !descending : FIRST_DESCENDING[by] })
      }
    >
      {label}
      {on ? descending ? <DownIcon /> : <UpIcon /> : null}
    </button>
  );
}

/**
 * The library as rows under headings. Only the rows in sight are in the page, whatever the
 * library's size: a group is as tall as its rows, and each row stands at its own height in it.
 */
export function ObjectList({
  view,
  groups,
  collapsed,
  onCollapse,
}: {
  view: LibraryView;
  groups: readonly LibraryGroup[];
  collapsed: ReadonlySet<string>;
  onCollapse: (key: string) => void;
}) {
  const { navigate, setSequence } = useExplorerActions();
  const openId = useExplorer((s) =>
    s.route.open?.kind === "object" ? s.route.open.id : null,
  );
  const cursor = useExplorer((s) => s.cursor);
  const phone = useMedia("(max-width: 640px)");
  const rowHeight = phone ? PHONE_ROW : ROW;
  const heading = phone ? PHONE_HEADING : HEADING;

  const layout = useMemo(
    () => listLayout(groups, collapsed, rowHeight, heading),
    [groups, collapsed, rowHeight, heading],
  );
  // Previous and next go down the rows as they stand, past those of a folded group.
  useEffect(() => setSequence(layout.ids), [layout, setSequence]);
  const scroller = useRef<HTMLDivElement>(null);
  /** What is in sight: rounded, so that a scroll draws only every few rows. */
  const [sight, setSight] = useState({ top: 0, height: 900, width: 0 });

  useLayoutEffect(() => {
    const box = scroller.current!;
    const measure = () => {
      const top = Math.floor(box.scrollTop / (ROW * 4)) * ROW * 4;
      const { clientHeight: height, clientWidth: width } = box;
      setSight((was) =>
        was.top === top && was.height === height && was.width === width
          ? was
          : { top, height, width },
      );
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(box);
    box.addEventListener("scroll", measure, { passive: true });
    return () => {
      resized.disconnect();
      box.removeEventListener("scroll", measure);
    };
  }, []);

  const columns = useMemo(
    () => columnsFor(view, sight.width),
    [view, sight.width],
  );
  const current =
    [openId, cursor].find((id) => id !== null && layout.tops.has(id)) ??
    layout.first;

  useKeptScroll(scroller, layout, view, openId);
  useFocusOnOpen(scroller, layout, openId, cursor, rowHeight);

  const { sort } = view;
  const sorted = (key: SortKey | undefined) =>
    key === undefined
      ? undefined
      : sort.key !== key
        ? ("none" as const)
        : sort.descending
          ? ("descending" as const)
          : ("ascending" as const);
  const onSort = (next: LibraryView["sort"]) =>
    navigate({ view: { ...view, sort: next } }, { replace: true });

  return (
    <div
      className="scroll lib-list"
      ref={scroller}
      data-walk=""
      tabIndex={-1}
      role="table"
      aria-label="Library"
      aria-rowcount={layout.count}
      style={
        {
          "--cols": `15px minmax(0, 1fr) ${columns.map(({ track }) => track).join(" ")}`,
        } as CSSProperties
      }
    >
      <div role="rowgroup">
        <div className="table-head" role="row">
          <span role="columnheader">
            <span className="vh">Detection</span>
          </span>
          <span role="columnheader" aria-sort={sorted("name")}>
            <SortButton sort={sort} by="name" label="Name" onSort={onSort} />
          </span>
          {columns.map(({ key, label, sort: by }) => (
            <span key={key} role="columnheader" aria-sort={sorted(by)}>
              {by ? (
                <SortButton sort={sort} by={by} label={label} onSort={onSort} />
              ) : (
                label
              )}
            </span>
          ))}
        </div>
      </div>
      <div
        className="lib-rows"
        role="presentation"
        style={{ height: layout.height }}
      >
        {visibleRows(layout, sight.top, sight.height).map(
          ({ group, top, height, from, to, before }) => (
            <div
              key={group.key}
              role="rowgroup"
              className="lib-group"
              style={{ top, height }}
            >
              {group.label ? (
                <div className="group" role="row">
                  <div role="cell">
                    <h2>
                      <button
                        type="button"
                        aria-expanded={!collapsed.has(group.key)}
                        onClick={() => onCollapse(group.key)}
                      >
                        {collapsed.has(group.key) ? <NextIcon /> : <DownIcon />}
                        <span className="cut">{group.label}</span>
                        <span className="n">{group.rows.length}</span>
                      </button>
                    </h2>
                  </div>
                </div>
              ) : null}
              {group.rows.slice(from, to).map((row, i) => {
                const { uuid } = row.summary;
                return (
                  <Row
                    key={uuid}
                    row={row}
                    top={layout.tops.get(uuid)! - top}
                    index={before + from + i + 1}
                    columns={columns}
                    open={uuid === openId}
                    current={uuid === current}
                    last={openId === null && uuid === cursor}
                  />
                );
              })}
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/** Another search, order or grouping starts at its top, or where it was left. */
function useKeptScroll(
  scroller: RefObject<HTMLDivElement | null>,
  layout: ListLayout,
  { query, show, group, sort }: LibraryView,
  openId: string | null,
) {
  const places = scrollsOf(useCatalog());
  const key = JSON.stringify([query.trim(), show, group, sort]);
  // Beside something open, its row is what the reader comes back to.
  const beginning = useEffectEvent((height: number) => {
    const top = openId === null ? undefined : layout.tops.get(openId);
    return top === undefined ? 0 : Math.max(0, top - height / 3);
  });
  useLayoutEffect(() => {
    const box = scroller.current!;
    box.scrollTo({ top: places.get(key) ?? beginning(box.clientHeight) });
    const keep = () => places.set(key, box.scrollTop);
    box.addEventListener("scroll", keep, { passive: true });
    return () => box.removeEventListener("scroll", keep);
  }, [key, places, scroller]);
}

/**
 * The row of what is open stays in sight, and has the focus when the list does, so arrows,
 * Tab and a screen reader go on from it. When the pane closes, the focus comes back to it.
 */
function useFocusOnOpen(
  scroller: RefObject<HTMLDivElement | null>,
  layout: ListLayout,
  openId: string | null,
  cursor: string | null,
  rowHeight: number,
) {
  const wanted = useRef<string | null>(null);
  const was = useRef(openId);
  const topOf = useEffectEvent((id: string) => layout.tops.get(id));

  useEffect(() => {
    const box = scroller.current!;
    const closed = was.current !== null && openId === null;
    was.current = openId;
    const id = openId ?? cursor;
    const top = id === null ? undefined : topOf(id);
    if (id === null || top === undefined) return;
    if (box.contains(document.activeElement) || (closed && leftWithPane())) {
      wanted.current = id;
    }
    if (openId === null) return;
    // Under the columns' names and the heading that stick to the top.
    const above = top - (rowHeight === PHONE_ROW ? PHONE_HEADING : HEADING);
    const below = top + HEAD + rowHeight - box.clientHeight;
    if (box.scrollTop > above) box.scrollTo({ top: above });
    else if (box.scrollTop < below) box.scrollTo({ top: below });
  }, [openId, cursor, rowHeight, scroller]);

  // The row may only be drawn once the scroll above has been.
  useEffect(() => {
    if (wanted.current === null) return;
    const link = scroller.current?.querySelector<HTMLElement>(
      `[data-row="${CSS.escape(wanted.current)}"] a`,
    );
    if (!link) return;
    wanted.current = null;
    link.focus({ preventScroll: true });
  });
}
