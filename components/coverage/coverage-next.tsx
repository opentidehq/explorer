"use client";

import { useEffect, useMemo, type ReactNode } from "react";
import { ExportMenu, type CsvTable } from "@/components/coverage/export-menu";
import { ListLink } from "@/components/coverage/list-link";
import { DetectionMark } from "@/components/detection-mark";
import {
  ObjectLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { CheckIcon } from "@/components/shell/icons";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Segments } from "@/components/ui/segments";
import {
  factorsOf,
  nextRows,
  POINTS,
  rankNext,
  showsNext,
  type ScoredRow,
} from "@/lib/explorer/coverage-next";
import {
  NEXT_SHOWS,
  type CoverageView,
  type Factor,
  type NextShow,
} from "@/lib/explorer/route";

const FACTOR_LABELS: Record<Factor, string> = {
  criticality: "Criticality",
  chain: "Chained threats",
  actors: "Actors",
  techniques: "Open techniques",
  data: "Data at hand",
};

/** What a factor's fact is, in a sentence. */
const FACTOR_FACTS: Record<Factor, string> = {
  criticality: "How high it stands among the levels of criticality",
  chain: "How many other threats are chained to it, before or after it",
  actors: "How many actors use it",
  techniques: "How many of its techniques nothing in the library detects",
  data: "How many of its signals have their data; partial data counts half, and a threat without a signal gets nothing",
};

const SHOW_LABELS: Record<NextShow, string> = {
  all: "All without a rule",
  none: "No objective",
  objective: "Objective, no rule",
};

/** One decimal where it says something: `7.5`, `10`. */
const points = (value: number) => String(Math.round(value * 10) / 10);

const LIST = new Intl.ListFormat("en", { type: "conjunction" });
const list = (words: string[]) => LIST.format(words);

function nextColumns(
  known: readonly Factor[],
  on: readonly Factor[],
): Array<Column<ScoredRow>> {
  return [
    {
      key: "rank",
      label: "#",
      numeric: true,
      cell: ({ rank }) => rank,
    },
    {
      key: "name",
      label: "Threat",
      sortable: true,
      cell: ({ threat, name }, tabIndex) => (
        <>
          <DetectionMark
            state={threat.standing === "none" ? "none" : "objective"}
          />
          <ObjectLink
            id={threat.id}
            className="cover cut"
            data-row=""
            tabIndex={tabIndex}
            title={name}
          >
            {name}
          </ObjectLink>
        </>
      ),
    },
    {
      key: "score",
      label: "Score",
      sortable: true,
      numeric: true,
      cell: (row) => <b>{row.score.toFixed(1)}</b>,
    },
    ...known.map((factor): Column<ScoredRow> => ({
      key: factor,
      label: FACTOR_LABELS[factor],
      sortable: true,
      numeric: true,
      cell: (row, tabIndex) => (
        <span
          className="cvg-factor"
          data-off={on.includes(factor) ? undefined : ""}
          title={factorTitle(row, factor)}
        >
          <span className="cvg-points" aria-hidden="true">
            <i style={{ width: `${(100 * row.points[factor]) / POINTS}%` }} />
          </span>
          <FactorValue row={row} factor={factor} tabIndex={tabIndex} />
        </span>
      ),
    })),
  ];
}

/** What to build next, and for each threat why it stands where it does. */
export function CoverageNext({
  view,
  tabs,
}: {
  view: CoverageView;
  tabs: ReactNode;
}) {
  const catalog = useCatalog();
  const { navigate, openObject, setSequence } = useExplorerActions();
  const openId = useExplorer(({ route: { open } }) =>
    open?.kind === "object" ? open.id : null,
  );
  const { off, show, sort } = view;
  const known = useMemo(() => factorsOf(catalog), [catalog]);
  const on = useMemo(
    () => known.filter((factor) => !off.includes(factor)),
    [known, off],
  );
  const rows = useMemo(
    () => rankNext(catalog, on, show, sort),
    [catalog, on, show, sort],
  );
  useEffect(
    () => setSequence(rows.map(({ threat }) => threat.id)),
    [rows, setSequence],
  );
  const change = (next: Partial<CoverageView>) =>
    navigate({ view: { ...view, ...next } }, { replace: true });
  const all = nextRows(catalog);

  const columns = useMemo(() => nextColumns(known, on), [known, on]);

  const table = (): CsvTable => ({
    head: [
      "Rank",
      "Threat",
      "UUID",
      "Objective",
      "Score",
      ...known.flatMap((factor) => [
        FACTOR_LABELS[factor],
        `${FACTOR_LABELS[factor]}, points`,
      ]),
    ],
    rows: rows.map((row) => [
      row.rank,
      row.name,
      row.threat.id,
      row.threat.standing === "none" ? "no" : "yes",
      Number(row.score.toFixed(2)),
      ...known.flatMap((factor) => [
        factorText(row, factor),
        on.includes(factor) ? Number(row.points[factor].toFixed(2)) : 0,
      ]),
    ]),
  });

  return (
    <section className="fill cvg" aria-label="Coverage: what next">
      <div className="toolbar">
        <div className="toolbar-row">
          {tabs}
          <span className="spacer" />
          <ExportMenu name="coverage-next" table={table} />
        </div>
      </div>
      <div className="cvg-by">
        <div className="cvg-dims">
          <Segments
            label="Threats ranked"
            value={show}
            options={NEXT_SHOWS.map((value) => ({
              value,
              label: SHOW_LABELS[value],
              count: all.filter((row) => showsNext(value, row)).length,
            }))}
            onChange={(value) => change({ show: value })}
          />
        </div>
        <div className="cvg-factors" role="group" aria-label="What counts">
          <span className="mut">Score by</span>
          {known.map((factor) => {
            const counts = on.includes(factor);
            return (
              <button
                key={factor}
                type="button"
                className="cvg-switch"
                aria-pressed={counts}
                title={FACTOR_FACTS[factor]}
                onClick={() =>
                  change({
                    off: counts
                      ? [...off, factor]
                      : off.filter((other) => other !== factor),
                  })
                }
              >
                <span>{counts ? <CheckIcon /> : null}</span>
                {FACTOR_LABELS[factor]}
              </button>
            );
          })}
        </div>
        <p className="cvg-note">
          {on.length
            ? `The score is the sum of ${list(on.map((factor) => FACTOR_LABELS[factor].toLowerCase()))}, each 0 to ${POINTS} points: ${POINTS} for the most any threat of this library has, the rest in proportion.${on.includes("data") ? " Partial data counts half." : ""}`
            : "Nothing counts, so every score is 0."}
        </p>
      </div>
      <DataTable
        label="Threats to work on next"
        className="cvg-next"
        columns={columns}
        rows={rows}
        rowKey={({ threat }) => threat.id}
        openKey={({ threat }) => threat.id === openId}
        sort={sort ?? { key: "score", descending: true }}
        onSort={(next) => change({ sort: next })}
        onFollow={({ threat }) => {
          if (openId) openObject(threat.id, { replace: true });
        }}
        empty={
          <p>
            {all.length
              ? "No threat stands there."
              : "A rule looks for every threat of this library."}
          </p>
        }
      />
    </section>
  );
}

function FactorValue({
  row,
  factor,
  tabIndex,
}: {
  row: ScoredRow;
  factor: Factor;
  tabIndex: 0 | -1;
}) {
  if (factor === "chain") {
    return (
      <ListLink
        count={row.chained.length}
        list="chained"
        clauses={{ threat: row.threat.id }}
        tabIndex={tabIndex}
      />
    );
  }
  return (
    <span className={row.values[factor] ? undefined : "wv-zero"}>
      {factorText(row, factor)}
    </span>
  );
}

function factorText(
  { threat, values, data }: ScoredRow,
  factor: Factor,
): string | number {
  if (factor === "criticality") return threat.facts.criticality ?? "none";
  if (factor !== "data") return values[factor];
  if (!data) return "no signal";
  const { ready, partial, missing, unknown } = data;
  const total = ready + partial + missing + unknown;
  return `${points(ready + partial / 2)} of ${total}`;
}

/** The fact behind the points: which actors, which techniques. */
function factorTitle(row: ScoredRow, factor: Factor): string {
  const { threat, techniques, data } = row;
  const lines = [
    `${FACTOR_LABELS[factor]}: ${points(row.points[factor])} of ${POINTS} points`,
  ];
  if (factor === "actors") lines.push(...threat.facts.actors);
  if (factor === "techniques") lines.push(...techniques);
  if (factor === "data" && data) {
    lines.push(
      `${data.ready} complete, ${data.partial} partial, ${data.missing} missing, ${data.unknown} not stated`,
    );
  }
  return lines.join("\n");
}
