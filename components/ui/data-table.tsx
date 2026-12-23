"use client";

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { useArrowEntry } from "@/components/ui/use-arrow-entry";

/** Rows drawn beyond the window, so a quick scroll shows no gap. */
const OVERSCAN = 8;
/** Before the table is measured, and where nothing can be (tests). */
const UNMEASURED_ROWS = 60;
const DEFAULT_ROW = 34;
const HEAD = 28;

export interface Column<Row> {
  key: string;
  label: string;
  /** Its heading sorts the table. */
  sortable?: boolean;
  /** Right-aligned; the first click sorts from the most. */
  numeric?: boolean;
  cell: (row: Row, tabIndex: 0 | -1) => ReactNode;
}

export interface TableSort {
  key: string;
  descending: boolean;
}

/**
 * A dense table of any length: only the rows in sight are in the page. A row's height is the
 * `--row` of the stylesheet, the same for every row, and its columns are the `--cols` of the
 * class. Each row has one link, drawn over all of it, and the arrow keys go from link to
 * link; `onFollow` lets what is open beside the table keep up with them.
 */
export function DataTable<Row>({
  label,
  className,
  columns,
  rows,
  rowKey,
  openKey,
  sort,
  onSort,
  renderGroup,
  onFollow,
  empty,
}: {
  label: string;
  className: string;
  columns: ReadonlyArray<Column<Row>>;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** The rows of what is open beside the table. */
  openKey?: (row: Row) => boolean;
  sort?: TableSort;
  onSort?: (sort: TableSort) => void;
  /** A heading over the rows after it, for a row that is one; else null. */
  renderGroup?: (row: Row, tabIndex: 0 | -1) => ReactNode | null;
  onFollow?: (row: Row) => void;
  empty: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState(DEFAULT_ROW);
  const [range, setRange] = useState({ first: 0, last: UNMEASURED_ROWS });
  const [active, setActive] = useState(0);
  /** The arrow keys moved: the active row takes the focus once it is drawn. */
  const moved = useRef(false);
  useArrowEntry(scroller);
  const at = Math.min(active, Math.max(rows.length - 1, 0));

  const measure = () => {
    const el = scroller.current;
    if (!el?.clientHeight) return;
    const height =
      Number.parseFloat(getComputedStyle(el).getPropertyValue("--row")) ||
      DEFAULT_ROW;
    const first = Math.max(0, Math.floor(el.scrollTop / height) - OVERSCAN);
    const last =
      Math.ceil((el.scrollTop + el.clientHeight) / height) + OVERSCAN;
    setRow(height);
    setRange((now) =>
      now.first === first && now.last === last ? now : { first, last },
    );
  };

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    scroller.current
      ?.querySelector<HTMLElement>("[data-active] [data-row]")
      ?.focus({ preventScroll: true });
  }, [at]);

  const reveal = (index: number) => {
    const el = scroller.current;
    if (!el?.clientHeight) return;
    // The rows start under the head, which stays on top of them.
    const top = index * row;
    const bottom = HEAD + top + row;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = bottom - el.clientHeight;
    }
  };

  // The row of what a link or a key opened comes into sight, once.
  const opened = openKey ? rows.findIndex(openKey) : -1;
  const openedKey = opened < 0 ? null : rowKey(rows[opened]!);
  const [lastOpened, setLastOpened] = useState<string | null>(null);
  if (openedKey !== lastOpened) {
    setLastOpened(openedKey);
    if (opened >= 0) setActive(opened);
  }
  const revealOpened = useEffectEvent(() => {
    if (opened >= 0) reveal(opened);
  });
  useEffect(() => {
    const el = scroller.current;
    if (!el || openedKey === null) return;
    // Called at once, and again when the pane has taken its room.
    const observer = new ResizeObserver(() => revealOpened());
    observer.observe(el);
    return () => observer.disconnect();
  }, [openedKey]);

  const onKeyDown = (event: KeyboardEvent) => {
    const el = scroller.current;
    if (!el || event.metaKey || event.ctrlKey || event.altKey) return;
    if (!(event.target as HTMLElement).closest("[data-row]")) return;
    const page = Math.max(1, Math.floor(el.clientHeight / row) - 2);
    const steps: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      PageDown: at + page,
      PageUp: at - page,
      Home: 0,
      End: rows.length - 1,
    };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = Math.min(Math.max(step, 0), rows.length - 1);
    if (next === at) return;
    moved.current = true;
    setActive(next);
    reveal(next);
    onFollow?.(rows[next]!);
  };

  const drawn: number[] = [];
  const last = Math.min(range.last, rows.length);
  if (rows.length && at < range.first) drawn.push(at);
  for (let i = Math.min(range.first, last); i < last; i += 1) drawn.push(i);
  // The row with the focus stays in the page when it scrolls out of sight.
  if (rows.length && at >= last) drawn.push(at);

  return (
    <div
      ref={scroller}
      className={`scroll ${className}`}
      onScroll={measure}
      onKeyDown={onKeyDown}
    >
      <div
        role="table"
        aria-label={label}
        aria-rowcount={rows.length + 1}
        className="table"
      >
        <div role="row" className="table-head" aria-rowindex={1}>
          {columns.map((column) => (
            <Heading
              key={column.key}
              column={column}
              sort={sort}
              onSort={onSort}
            />
          ))}
        </div>
        {rows.length ? (
          <div
            role="rowgroup"
            className="wv-rows"
            style={{ height: rows.length * row }}
          >
            {drawn.map((i) => {
              const item = rows[i]!;
              const tabIndex = i === at ? 0 : -1;
              const heading = renderGroup?.(item, tabIndex);
              const props = {
                role: "row",
                "aria-rowindex": i + 2,
                "data-active": i === at ? "" : undefined,
                "aria-current": openKey?.(item) ? ("true" as const) : undefined,
                style: { "--at": i } as CSSProperties,
                onFocus: () => setActive(i),
              };
              return heading ? (
                <div key={rowKey(item)} {...props} className="wv-group">
                  {/* oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the
                      control in the cell takes it */}
                  <div role="cell" aria-colspan={columns.length}>
                    {heading}
                  </div>
                </div>
              ) : (
                <div key={rowKey(item)} {...props} className="tr">
                  {columns.map((column) => (
                    <div
                      key={column.key}
                      role="cell"
                      className={`td td-${column.key}${column.numeric ? " num" : ""}`}
                    >
                      {column.cell(item, tabIndex)}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      {rows.length ? null : <div className="empty">{empty}</div>}
    </div>
  );
}

function Heading<Row>({
  column,
  sort,
  onSort,
}: {
  column: Column<Row>;
  sort: TableSort | undefined;
  onSort: ((sort: TableSort) => void) | undefined;
}) {
  const { key, label, sortable, numeric = false } = column;
  const sorted = sort?.key === key ? sort : null;
  const className = `td-${key}${numeric ? " num" : ""}`;
  if (!sortable || !onSort) {
    return (
      <div role="columnheader" className={className}>
        {label}
      </div>
    );
  }
  return (
    <div
      role="columnheader"
      className={className}
      aria-sort={
        sorted ? (sorted.descending ? "descending" : "ascending") : undefined
      }
    >
      <button
        type="button"
        onClick={() =>
          onSort({ key, descending: sorted ? !sorted.descending : numeric })
        }
      >
        {label}
        <span aria-hidden="true">
          {sorted ? (sorted.descending ? "↓" : "↑") : ""}
        </span>
      </button>
    </div>
  );
}
