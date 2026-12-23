"use client";

import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useExplorerActions } from "@/components/shell/explorer-state";
import { useArrowEntry } from "@/components/ui/use-arrow-entry";
import { plural } from "@/components/ui/plural";
import { hrefFor, type Matrix } from "@/lib/explorer/route";
import {
  countOf,
  coverageLevel,
  hyphenated,
  subTechniqueName,
  tacticColumns,
  type CoverageLevel,
  type CoverageShow,
  type TacticColumn,
  type TechniqueFamily,
} from "@/lib/graph/attack-columns";
import type {
  AttackMatrixModel,
  AttackTechniqueMapping,
} from "@/lib/graph/attack-mapping";

/** Which families show their sub-techniques: all or none, but for those turned by hand. */
export interface SubTechniques {
  all: boolean;
  turned: ReadonlySet<string>;
}

const LEVEL_WORDS: Record<CoverageLevel, string> = {
  gap: "nothing detects it",
  described: "detection described, no rule",
  rule: "a rule looks for it",
  none: "not in the library",
};

/** One of the matrix's cells, by where it is: the same technique can be in several tactics. */
const cellKey = (tactic: string, id: string) => `${tactic}/${id}`;

/**
 * The matrix in ATT&CK's own shape. Sub-techniques are folded into their technique, whose
 * cell keeps a mark for each, so a gap among them is seen without opening it: a technique's
 * own colour never speaks for them.
 */
export function CoverageMatrix({
  matrix,
  model,
  show,
  text,
  openId,
  subs,
  onSubs,
  onTactic,
  onFollow,
  empty,
}: {
  matrix: Matrix;
  model: AttackMatrixModel;
  show: CoverageShow;
  text: string;
  openId: string | null;
  subs: SubTechniques;
  onSubs: (subs: SubTechniques) => void;
  onTactic: (tactic: string) => void;
  onFollow: (id: string) => void;
  empty: ReactNode;
}) {
  const { navigate } = useExplorerActions();
  const grid = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  useArrowEntry(grid);
  const columns = useMemo(
    () => tacticColumns(model, { show, text }),
    [model, show, text],
  );
  const isOpen = ({ head, found }: TechniqueFamily, tactic: string) =>
    found || subs.all !== subs.turned.has(cellKey(tactic, head.techniqueId));
  const turn = (key: string) => {
    const turned = new Set(subs.turned);
    if (!turned.delete(key)) turned.add(key);
    onSubs({ ...subs, turned });
  };

  // What opens takes room from the matrix: its cell stays in sight, and one a link named
  // comes into it.
  useEffect(() => {
    const el = grid.current;
    if (!el || !openId) return;
    const revealOpen = () => {
      const cells = [...el.querySelectorAll<HTMLElement>("[data-cell]")].filter(
        (cell) => cell.dataset["technique"] === openId,
      );
      const cell =
        cells.find((other) => other === document.activeElement) ?? cells[0];
      if (cell) reveal(el, cell);
    };
    // Called at once, and again when the pane has taken its room.
    const observer = new ResizeObserver(revealOpen);
    observer.observe(el);
    return () => observer.disconnect();
  }, [openId]);

  if (!columns.length) return <div className="empty">{empty}</div>;

  const first = columns[0]!;
  const keys = new Set<string>();
  let openCell: string | undefined;
  for (const { tactic, families } of columns) {
    for (const family of families) {
      const unfolded = isOpen(family, tactic) ? family.subs : [];
      for (const { techniqueId } of [family.head, ...unfolded]) {
        const key = cellKey(tactic, techniqueId);
        keys.add(key);
        if (techniqueId === openId) openCell ??= key;
      }
    }
  }
  const tabStop =
    active && keys.has(active)
      ? active
      : (openCell ??
        cellKey(first.tactic, first.families[0]!.head.techniqueId));

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const cell = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-cell]",
    );
    if (!cell || !grid.current) return;
    if (event.key === " ") {
      const toggle = cell.parentElement?.querySelector<HTMLElement>(
        "button[aria-expanded]",
      );
      event.preventDefault();
      toggle?.click();
      return;
    }
    const next = neighbour(grid.current, cell, event.key);
    if (!next) return;
    event.preventDefault();
    next.focus({ preventScroll: true });
    reveal(grid.current, next);
    onFollow(next.dataset["technique"]!);
  };

  const hrefOf = (id: string) =>
    hrefFor({
      view: { page: "coverage", matrix },
      open: { kind: "technique", id },
    });
  /** One handler for every cell: hundreds of `RouteLink`s would each follow the address. */
  const onClick = (event: MouseEvent) => {
    const { button, metaKey, ctrlKey, shiftKey, altKey } = event;
    const id = (event.target as HTMLElement).dataset["technique"];
    if (!id || button || metaKey || ctrlKey || shiftKey || altKey) return;
    event.preventDefault();
    navigate({ open: { kind: "technique", id } });
  };

  return (
    <>
      <p className="vh">
        Arrow keys move between techniques, Enter opens one, Space shows or
        hides its sub-techniques.
      </p>
      <div
        ref={grid}
        className="cov-matrix scroll"
        style={{ "--tactics": columns.length } as CSSProperties}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          const key = (event.target as HTMLElement).dataset["cell"];
          if (key) setActive(key);
        }}
      >
        {columns.map((column) => (
          <section
            key={column.tactic}
            className="cov-column"
            aria-label={column.label}
          >
            <TacticHead
              column={column}
              onOpen={() => onTactic(column.tactic)}
            />
            <ul>
              {column.families.map((family) => {
                const key = cellKey(column.tactic, family.head.techniqueId);
                const open = isOpen(family, column.tactic);
                return (
                  <li key={key} className="cov-family">
                    <Cell
                      cell={key}
                      technique={family.head}
                      href={hrefOf(family.head.techniqueId)}
                      name={family.head.name}
                      tabStop={key === tabStop}
                      current={family.head.techniqueId === openId}
                    >
                      {family.subs.length ? (
                        <SubsToggle
                          family={family}
                          open={open}
                          // What a search found stays open while it is searched for.
                          onTurn={family.found ? null : () => turn(key)}
                        />
                      ) : null}
                    </Cell>
                    {open && family.subs.length ? (
                      <ul
                        aria-label={`Sub-techniques of ${family.head.name}`}
                        className="cov-subs"
                      >
                        {family.subs.map((sub) => {
                          const subKey = cellKey(
                            column.tactic,
                            sub.techniqueId,
                          );
                          return (
                            <li key={subKey}>
                              <Cell
                                cell={subKey}
                                technique={sub}
                                href={hrefOf(sub.techniqueId)}
                                name={subTechniqueName(sub, family.head)}
                                tabStop={subKey === tabStop}
                                current={sub.techniqueId === openId}
                              />
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <Legend />
    </>
  );
}

const cellsOf = (column: Element | null) => [
  ...(column?.querySelectorAll<HTMLElement>("[data-cell]") ?? []),
];

/** The cell a key goes to: up and down a tactic, or to the one beside it at that height. */
function neighbour(
  grid: HTMLElement,
  from: HTMLElement,
  key: string,
): HTMLElement | undefined {
  const column = from.closest(".cov-column");
  const cells = cellsOf(column);
  const at = cells.indexOf(from);
  switch (key) {
    case "ArrowDown":
      return cells[at + 1];
    case "ArrowUp":
      return cells[at - 1];
    case "Home":
      return cells[0];
    case "End":
      return cells.at(-1);
    case "ArrowLeft":
    case "ArrowRight": {
      const beside =
        key === "ArrowLeft"
          ? column?.previousElementSibling
          : column?.nextElementSibling;
      if (!beside || !grid.contains(beside)) return undefined;
      const { top, height } = from.getBoundingClientRect();
      const middle = top + height / 2;
      const distance = (cell: HTMLElement) => {
        const box = cell.getBoundingClientRect();
        return Math.abs(box.top + box.height / 2 - middle);
      };
      return cellsOf(beside).toSorted((a, b) => distance(a) - distance(b))[0];
    }
    default:
      return undefined;
  }
}

/** Scroll a cell into sight, clear of the headings that stay on top. */
function reveal(grid: HTMLElement, cell: HTMLElement): void {
  const outer = grid.getBoundingClientRect();
  const box = (cell.closest(".cov-cell") ?? cell).getBoundingClientRect();
  const head = grid.querySelector(".cov-head")?.clientHeight ?? 0;
  const over = outer.top + head + 6 - box.top;
  const under = box.bottom + 6 - outer.bottom;
  if (over > 0) grid.scrollTop -= over;
  else if (under > 0) grid.scrollTop += under;
  const left = outer.left + 12 - box.left;
  const right = box.right + 12 - outer.right;
  if (left > 0) grid.scrollLeft -= left;
  else if (right > 0) grid.scrollLeft += right;
}

function TacticHead({
  column: { label, standing },
  onOpen,
}: {
  column: TacticColumn;
  onOpen: () => void;
}) {
  const { used, detected, gaps } = standing;
  return (
    <h2 className="cov-head">
      <button
        type="button"
        onClick={onOpen}
        aria-label={
          used
            ? `${label} ${detected} of ${used} detected`
            : `${label} not used`
        }
        title={`${label}: ${detected} of ${used} detected, ${plural(gaps, "gap")}. Show as a list`}
      >
        <span className="cov-tactic">{hyphenated(label)}</span>
        <span className="cov-count">
          {used ? (
            <>
              <b>{detected}</b> of {used}
            </>
          ) : (
            "not used"
          )}
        </span>
        <span className="cov-bar" aria-hidden="true">
          {detected ? <i style={{ flexGrow: detected }} /> : null}
          {gaps ? <s style={{ flexGrow: gaps }} /> : null}
        </span>
      </button>
    </h2>
  );
}

/** How strongly a gap is drawn, by how many threats use the technique. */
export function gapWeight(threats: number): 1 | 2 | 3 {
  return threats >= 4 ? 3 : threats >= 2 ? 2 : 1;
}

const Cell = memo(function Cell({
  cell,
  technique,
  href,
  name,
  tabStop,
  current,
  children,
}: {
  cell: string;
  technique: AttackTechniqueMapping;
  href: string;
  name: string;
  tabStop: boolean;
  current: boolean;
  children?: ReactNode;
}) {
  const { techniqueId: id, objects } = technique;
  const level = coverageLevel(technique);
  const threats = countOf(objects, "threat");
  const standing = objects.length
    ? `${plural(threats, "threat")}, ${LEVEL_WORDS[level]}`
    : LEVEL_WORDS[level];
  return (
    <div
      className="cov-cell"
      data-level={level}
      data-weight={level === "gap" ? gapWeight(threats) : undefined}
      data-open={current ? "" : undefined}
    >
      <a
        href={href}
        className="cov-link"
        data-cell={cell}
        data-technique={id}
        tabIndex={tabStop ? 0 : -1}
        aria-current={current ? "true" : undefined}
        // Without the soft hyphens, which some screen readers stop at.
        aria-label={`${name}, ${standing}`}
        title={`${id} ${technique.name}: ${standing}`}
      >
        {hyphenated(name)}
      </a>
      <span className="cov-foot">
        <code>{id}</code>
        {children}
      </span>
    </div>
  );
});

function SubsToggle({
  family: { head, subs },
  open,
  onTurn,
}: {
  family: TechniqueFamily;
  open: boolean;
  onTurn: (() => void) | null;
}) {
  const gaps = subs.filter((sub) => coverageLevel(sub) === "gap").length;
  const label = `${plural(subs.length, "sub-technique")} of ${head.name}, ${plural(gaps, "gap")}`;
  return (
    <button
      type="button"
      className="cov-toggle"
      tabIndex={-1}
      aria-expanded={open}
      aria-label={label}
      title={label}
      disabled={!onTurn}
      onClick={onTurn ?? undefined}
    >
      {open ? (
        <span className="cov-hide">hide {subs.length}</span>
      ) : (
        subs.map((sub) => (
          <span
            key={sub.techniqueId}
            aria-hidden="true"
            className="cov-key"
            data-level={coverageLevel(sub)}
          />
        ))
      )}
    </button>
  );
}

function Legend() {
  return (
    <ul className="cov-legend" aria-label="Colours">
      <li>
        <span className="cov-key" data-level="gap" data-weight="1" />
        <span className="cov-key" data-level="gap" data-weight="2" />
        <span className="cov-key" data-level="gap" data-weight="3" />
        Gap: used by 1, 2 or 3, or more threats, detected by nothing
      </li>
      <li>
        <span className="cov-key" data-level="described" />
        An objective describes its detection
      </li>
      <li>
        <span className="cov-key" data-level="rule" />A rule looks for it
      </li>
      <li>
        <span className="cov-key" data-level="none" />
        Not in the library
      </li>
    </ul>
  );
}
