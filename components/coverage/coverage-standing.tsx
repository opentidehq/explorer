"use client";

import { useMemo, type ReactNode } from "react";
import { ExportMenu, type CsvTable } from "@/components/coverage/export-menu";
import { ListLink } from "@/components/coverage/list-link";
import {
  detectedShare,
  StandingBar,
  StandingLegend,
  STANDING_LABELS,
} from "@/components/coverage/standing-bar";
import { PlatformLogo } from "@/components/platform-logo";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { DownIcon, NextIcon } from "@/components/shell/icons";
import { DataTable, type Column } from "@/components/ui/data-table";
import { useOpenKey } from "@/components/ui/pane-parts";
import { Segments } from "@/components/ui/segments";
import {
  breakdown,
  cellsOf,
  columnValue,
  crossTable,
  detectedOf,
  sortBreakdown,
  unfolded,
  type BreakdownRow,
  type CrossCell,
} from "@/lib/explorer/coverage-breakdown";
import { csvShare } from "@/lib/explorer/coverage-csv";
import {
  listKey,
  type ListClauses,
  type ListName,
} from "@/lib/explorer/coverage-lists";
import { coverageChecks } from "@/lib/explorer/coverage-quality";
import { coveragePath, type Step } from "@/lib/explorer/coverage-standing";
import {
  DIMENSIONS,
  type CoverageView,
  type Dimension,
} from "@/lib/explorer/route";
import { useViewMemory } from "@/lib/explorer/view-memory";
import { countScale, stepOfCount } from "@/lib/graph/attack-overlay";

export const DIMENSION_LABELS: Record<Dimension, string> = {
  stage: "Kill chain",
  tactic: "Tactic",
  actor: "Actor",
  surface: "Surface",
  platform: "Platform",
  criticality: "Criticality",
};

/** A phone has room for 100 actors under each other, not beside each other. */
const ACROSS = DIMENSIONS.filter((dimension) => dimension !== "actor");

/** How far the threats get, and the same by one or two of their properties. */
export function CoverageStanding({
  view,
  tabs,
}: {
  view: CoverageView;
  tabs: ReactNode;
}) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const { by, across, sort } = view;
  const [open, setOpen] = useViewMemory<ReadonlySet<string>>(
    catalog,
    "coverage.surfaces",
    new Set(),
  );
  const sorted = useMemo(
    () => sortBreakdown(catalog, breakdown(catalog, by), by, sort),
    [catalog, by, sort],
  );
  const rows = useMemo(() => unfolded(sorted, open), [sorted, open]);
  const cross = useMemo(
    () => (across ? crossTable(catalog, by, across) : null),
    [catalog, by, across],
  );
  const total = catalog.byType.threat.length;
  const change = (next: Partial<CoverageView>) =>
    navigate({ view: { ...view, ...next } }, { replace: true });

  const table = (): CsvTable => {
    if (cross) {
      return {
        head: [
          DIMENSION_LABELS[by],
          ...cross.columns.flatMap(({ title }) => [
            `${title}, threats`,
            `${title}, detected`,
          ]),
        ],
        rows: sorted.map((row) => {
          const cells = cellsOf(cross, row.value);
          return [
            row.title,
            ...cross.columns.flatMap(({ value }) => [
              cells.get(value)?.threats ?? 0,
              cells.get(value)?.detected ?? 0,
            ]),
          ];
        }),
      };
    }
    return {
      head: [
        DIMENSION_LABELS[by],
        "Threats",
        "Detected",
        "Detected, share",
        STANDING_LABELS.production,
        STANDING_LABELS.rule,
        STANDING_LABELS.objective,
        STANDING_LABELS.partial,
        STANDING_LABELS.none,
      ],
      rows: sorted.map(({ title, threats, counts }) => [
        title,
        threats,
        detectedOf(counts),
        csvShare(detectedOf(counts), threats),
        counts.production,
        counts.rule,
        counts.objective,
        counts.partial,
        counts.none,
      ]),
    };
  };

  return (
    <section className="fill cvg" aria-label="Coverage: where we stand">
      <div className="toolbar">
        <div className="toolbar-row">
          {tabs}
          <span className="spacer" />
          <ExportMenu
            name={across ? `coverage-${by}-by-${across}` : `coverage-${by}`}
            table={table}
          />
        </div>
      </div>
      {total ? <Path /> : null}
      <div className="cvg-by">
        <div className="cvg-dims">
          <Segments
            label="Break down by"
            value={by}
            options={DIMENSIONS.map((value) => ({
              value,
              label: DIMENSION_LABELS[value],
            }))}
            onChange={(value) =>
              change({
                by: value,
                across: across === value ? null : across,
                sort: null,
              })
            }
          />
        </div>
        <label className="cvg-across">
          against
          <select
            className="input wv-select"
            value={across ?? ""}
            onChange={(event) =>
              change({
                across: (event.target.value || null) as Dimension | null,
                sort: null,
              })
            }
          >
            <option value="">nothing else</option>
            {ACROSS.filter((dimension) => dimension !== by).map((dimension) => (
              <option key={dimension} value={dimension}>
                {DIMENSION_LABELS[dimension]}
              </option>
            ))}
          </select>
        </label>
        <p className="cvg-note">
          {by === "platform" || across === "platform"
            ? "What each platform's own rules detect. A threat with a rule elsewhere counts as objective only."
            : [by, across].every(
                  (one) => !one || one === "stage" || one === "criticality",
                )
              ? ""
              : "A threat with several counts under each."}
          {across
            ? " Detected of threats known: redder where more are not."
            : ""}
        </p>
      </div>
      <Breakdown
        view={view}
        rows={rows}
        cross={cross}
        open={open}
        onOpen={(value) => {
          const next = new Set(open);
          if (!next.delete(value)) next.add(value);
          setOpen(next);
        }}
        onSort={(next) => change({ sort: next })}
      />
    </section>
  );
}

/* The path ------------------------------------------------------------------------------- */

const STEP_LABELS: Record<Step, string> = {
  known: "Threats known",
  watched: "With an objective",
  signals: "With a signal",
  detected: "With a rule",
  production: "Rule in production",
};
const STEP_LISTS: Record<Step, ListName> = {
  known: "threats",
  watched: "watched",
  signals: "with-signals",
  detected: "detected",
  production: "production",
};
/** What is missing for those that stop at a step. */
const STOPS: Record<Step, { list: ListName; says: string } | null> = {
  known: { list: "none", says: "no objective" },
  watched: { list: "without-signals", says: "no signal" },
  signals: { list: "without-rule", says: "no rule" },
  detected: { list: "rule", says: "not in production" },
  production: null,
};

const LOOSE = [
  ["objectives-without-rule", "Objectives without a rule"],
  ["signals-without-rule", "Signals no rule implements"],
  ["rules-without-threat", "Rules linked to no threat"],
  ["rules-not-in-production", "Rules not in production"],
] as const;

function Path() {
  const catalog = useCatalog();
  const steps = coveragePath(catalog);
  const [known] = steps;
  const checks = coverageChecks(catalog);
  const partial = known!.counts.partial;
  return (
    <div className="cvg-top">
      <section aria-labelledby="cvg-path">
        <h2 id="cvg-path" className="vh">
          From a known threat to a rule in production
        </h2>
        <ol className="cvg-path">
          {steps.map(({ step, count, stops, counts }) => {
            const stop = STOPS[step];
            return (
              <li key={step}>
                <span className="cvg-step">{STEP_LABELS[step]}</span>
                <b>
                  <ListLink count={count} list={STEP_LISTS[step]} />
                </b>
                <StandingBar counts={counts} total={count} of={known!.count} />
                <span className="cvg-stops">
                  {stop && stops ? (
                    <>
                      <ListLink count={stops} list={stop.list}>
                        {stops} {stop.says}
                      </ListLink>
                      {step === "signals" && partial ? (
                        <>
                          {", "}
                          <ListLink count={partial} list="partial">
                            {partial} partly covered
                          </ListLink>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
        <StandingLegend counts={known!.counts} />
      </section>
      <section aria-labelledby="cvg-loose">
        <h2 id="cvg-loose">Loose ends</h2>
        <ul className="cvg-loose">
          {LOOSE.map(([name, label]) => {
            const check = checks.find((one) => one.name === name);
            return check?.total ? (
              <li key={name}>
                <span>{label}</span>
                <span className="num">
                  <ListLink count={check.rows.length} list={name}>
                    <b>{check.rows.length}</b>
                  </ListLink>{" "}
                  of {check.total}
                </span>
              </li>
            ) : null;
          })}
        </ul>
      </section>
    </div>
  );
}

/* The table ------------------------------------------------------------------------------ */

const clausesFor = (by: Dimension, value: string): ListClauses => ({
  [by]: value,
});

/** What a list's key narrows by: the row it was opened from. */
const narrowing = (key: string) => key.slice(key.indexOf(" ") + 1);

interface Columns {
  by: Dimension;
  across: Dimension | null;
  cross: ReturnType<typeof crossTable> | null;
  open: ReadonlySet<string>;
  onOpen: (value: string) => void;
}

function breakdownColumns({
  by,
  across,
  cross,
  open,
  onOpen,
}: Columns): Array<Column<BreakdownRow>> {
  const name: Column<BreakdownRow> = {
    key: "name",
    label: DIMENSION_LABELS[by],
    sortable: true,
    cell: (row, tabIndex) => (
      <RowName
        row={row}
        by={by}
        open={open.has(row.value)}
        onOpen={onOpen}
        tabIndex={tabIndex}
      />
    ),
  };
  const number = (
    key: "threats" | "production" | "rule" | "objective" | "none",
    label: string,
  ): Column<BreakdownRow> => ({
    key,
    label,
    sortable: true,
    numeric: true,
    cell: (row, tabIndex) => (
      <>
        {key === "objective" && row.counts.partial ? (
          <span className="cvg-partly">
            <i data-standing="partial" />
            <ListLink
              count={row.counts.partial}
              list="partial"
              clauses={clausesFor(by, row.value)}
              tabIndex={tabIndex}
            >
              {row.counts.partial} partly
            </ListLink>
          </span>
        ) : null}
        <ListLink
          count={columnValue(row, key)}
          list={key}
          clauses={clausesFor(by, row.value)}
          tabIndex={tabIndex}
        />
      </>
    ),
  });

  return cross
    ? [name, number("threats", "Threats"), ...crossColumns(cross, by, across!)]
    : [
        name,
        number("threats", "Threats"),
        {
          key: "share",
          label: "Detected",
          sortable: true,
          numeric: true,
          cell: ({ counts, threats }) => (
            <>
              <StandingBar counts={counts} total={threats} />
              <span className="cvg-share">
                {detectedShare(counts, threats)}
              </span>
            </>
          ),
        },
        number("production", "In production"),
        number("rule", "Not in production"),
        number("objective", "Objective, no rule"),
        number("none", "No objective"),
      ];
}

function Breakdown({
  view: { by, across, sort },
  rows,
  cross,
  open,
  onOpen,
  onSort,
}: {
  view: CoverageView;
  rows: readonly BreakdownRow[];
  cross: ReturnType<typeof crossTable> | null;
  open: ReadonlySet<string>;
  onOpen: (value: string) => void;
  onSort: (sort: CoverageView["sort"]) => void;
}) {
  const { navigate } = useExplorerActions();
  const openList = useOpenKey("list");
  const columns = breakdownColumns({ by, across, cross, open, onOpen });

  return (
    <div
      className="cvg-table"
      style={
        cross
          ? ({
              "--cols": `minmax(150px, 220px) 62px repeat(${cross.columns.length}, minmax(86px, 1fr))`,
              "--wide": `${340 + cross.columns.length * 96}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <DataTable
        key={`${by} ${across ?? ""}`}
        label={
          across
            ? `Threats by ${DIMENSION_LABELS[by].toLowerCase()} and ${DIMENSION_LABELS[across].toLowerCase()}`
            : `Threats by ${DIMENSION_LABELS[by].toLowerCase()}`
        }
        className={cross ? "cvg-cross" : "cvg-rows"}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.value}
        openKey={(row) =>
          openList !== null &&
          narrowing(openList) ===
            narrowing(listKey("threats", clausesFor(by, row.value)))
        }
        sort={sort ?? undefined}
        onSort={onSort}
        onFollow={(row) => {
          if (openList === null) return;
          navigate(
            {
              open: {
                kind: "list",
                key: listKey("threats", clausesFor(by, row.value)),
              },
            },
            { replace: true },
          );
        }}
        empty={
          <p>
            {by === "platform"
              ? "No rule here is for a platform yet."
              : "This library has no threats yet."}
          </p>
        }
      />
    </div>
  );
}

function RowName({
  row: { value, label, title, depth, children },
  by,
  open,
  onOpen,
  tabIndex,
}: {
  row: BreakdownRow;
  by: Dimension;
  open: boolean;
  onOpen: (value: string) => void;
  tabIndex: 0 | -1;
}) {
  return (
    <>
      {by === "surface" ? (
        <span className="cvg-fold" style={{ marginLeft: depth * 16 }}>
          {children ? (
            <button
              type="button"
              aria-expanded={open}
              aria-label={`What is under ${label}`}
              tabIndex={tabIndex}
              onClick={() => onOpen(value)}
            >
              {open ? <DownIcon /> : <NextIcon />}
            </button>
          ) : null}
        </span>
      ) : null}
      {by === "platform" ? (
        <PlatformLogo platform={value} size={16} decorative />
      ) : null}
      <RouteLink
        open={{ kind: "list", key: listKey("threats", clausesFor(by, value)) }}
        className="cover cut"
        data-row=""
        tabIndex={tabIndex}
        title={title}
      >
        {label}
      </RouteLink>
    </>
  );
}

/** Red by how many of a cell's threats nothing detects, as the matrix does its gaps. */
const HEAT = 4;

function crossColumns(
  cross: ReturnType<typeof crossTable>,
  by: Dimension,
  across: Dimension,
): Array<Column<BreakdownRow>> {
  let most = 0;
  for (const cells of cross.cells.values()) {
    for (const { threats, detected } of cells.values()) {
      most = Math.max(most, threats - detected);
    }
  }
  const scale = countScale(most);
  return cross.columns.map((column) => ({
    key: `x-${column.value}`,
    label: column.label,
    cell: (row, tabIndex) => {
      const cell = cellsOf(cross, row.value).get(column.value);
      return cell ? (
        <Cell
          cell={cell}
          heat={Math.min(
            HEAT,
            stepOfCount(scale, cell.threats - cell.detected),
          )}
          clauses={{ [by]: row.value, [across]: column.value }}
          title={`${row.title}, ${column.title}: ${cell.detected} of ${cell.threats} detected`}
          tabIndex={tabIndex}
        />
      ) : null;
    },
  }));
}

function Cell({
  cell: { threats, detected },
  heat,
  clauses,
  title,
  tabIndex,
}: {
  cell: CrossCell;
  heat: number;
  clauses: ListClauses;
  title: string;
  tabIndex: 0 | -1;
}) {
  return (
    <RouteLink
      open={{ kind: "list", key: listKey("threats", clauses) }}
      className="cvg-cell"
      data-heat={heat}
      tabIndex={tabIndex}
      title={title}
    >
      <span aria-hidden="true">
        <b>{detected}</b>/{threats}
      </span>
      <span className="vh">{title}</span>
      <i style={{ width: `${(100 * detected) / threats}%` }} />
    </RouteLink>
  );
}
