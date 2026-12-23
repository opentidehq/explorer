"use client";

import { useMemo, type ReactNode } from "react";
import { LevelMark } from "@/components/attack/level-mark";
import { RouteLink } from "@/components/shell/explorer-state";
import { DataTable, type Column } from "@/components/ui/data-table";
import type { AttackShow } from "@/lib/explorer/route";
import {
  sortTechniqueRows,
  techniqueRows,
  type TechniqueRow,
  type TechniqueSort,
  type TechniqueSortKey,
} from "@/lib/graph/attack-columns";
import {
  formatTacticLabel,
  type AttackMatrixModel,
} from "@/lib/graph/attack-mapping";

const COLUMNS: ReadonlyArray<Column<TechniqueRow>> = [
  {
    key: "name",
    label: "Technique",
    sortable: true,
    cell: ({ technique: { techniqueId: id, name }, level }, tabIndex) => (
      <>
        <LevelMark level={level} />
        <RouteLink
          open={{ kind: "technique", id }}
          className="cover cut"
          data-row=""
          tabIndex={tabIndex}
          title={name}
        >
          <code>{id}</code> {name}
        </RouteLink>
      </>
    ),
  },
  {
    key: "tactics",
    label: "Tactics",
    cell: ({ tactics }) => tactics.map(formatTacticLabel).join(", "),
  },
  ...(
    [
      ["threat", "Threats"],
      ["objective", "Objectives"],
      ["signal", "Signals"],
      ["rule", "Rules"],
    ] as const
  ).map(([key, label]): Column<TechniqueRow> => ({
    key,
    label,
    sortable: true,
    numeric: true,
    cell: ({ counts }) => <Count value={counts[key]} />,
  })),
];

/** Nothing detects a gap: three columns of zeros would only repeat it. */
const GAP_COLUMNS = COLUMNS.slice(0, 3);

/** A zero is an answer, but not one to read first. */
function Count({ value }: { value: number }) {
  return <span className={value ? undefined : "wv-zero"}>{value}</span>;
}

/** The techniques as a table: the gaps most threats share come first. */
export function TechniqueList({
  model,
  show,
  text,
  tactic,
  theirs,
  sort,
  onSort,
  openId,
  onFollow,
  empty,
}: {
  model: AttackMatrixModel;
  show: AttackShow;
  text: string;
  tactic: string | null;
  /** The techniques of the actors picked. */
  theirs: ReadonlySet<string> | null;
  sort: TechniqueSort;
  onSort: (sort: TechniqueSort) => void;
  openId: string | null;
  onFollow: (id: string) => void;
  empty: ReactNode;
}) {
  const rows = useMemo(
    () =>
      sortTechniqueRows(
        techniqueRows(model, { show, text, tactic, theirs }),
        sort,
      ),
    [model, show, text, tactic, theirs, sort],
  );
  return (
    <DataTable
      label={`${model.matrix} techniques`}
      className={show === "gaps" ? "cov-list cov-gaps" : "cov-list"}
      columns={show === "gaps" ? GAP_COLUMNS : COLUMNS}
      rows={rows}
      rowKey={(row) => row.technique.techniqueId}
      openKey={(row) => row.technique.techniqueId === openId}
      sort={sort}
      onSort={({ key, descending }) =>
        onSort({ key: key as TechniqueSortKey, descending })
      }
      onFollow={(row) => onFollow(row.technique.techniqueId)}
      empty={empty}
    />
  );
}
