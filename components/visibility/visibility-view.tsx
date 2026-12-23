"use client";

import { useDeferredValue, useMemo } from "react";
import { PlatformLogo } from "@/components/platform-logo";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { TlpBadge } from "@/components/visibility/tlp-badge";
import { DataTable, type Column } from "@/components/ui/data-table";
import { useOpenKey } from "@/components/ui/pane-parts";
import { usePaneSequence } from "@/components/ui/use-pane-sequence";
import { FilterBox, Segments } from "@/components/ui/segments";
import { useViewMemory } from "@/lib/explorer/view-memory";
import { platformLabel } from "@/lib/opentide/platforms";
import {
  matchesLogSource,
  objectsOfSource,
  showsTelemetry,
  sortTelemetry,
  TELEMETRY_SHOWS,
  telemetryRows,
  type TelemetryRow,
  type TelemetryShow,
  type TelemetrySort,
  type TelemetrySortKey,
  type VisibilityExport,
} from "@/lib/opentide/visibility";

const SHOW_LABELS: Record<TelemetryShow, string> = {
  all: "All",
  undeclared: "Not declared",
  unused: "Used by nothing",
  "no-columns": "No columns",
};

const FIRST: TelemetrySort = { key: "status", descending: false };

/** What needs a system but has none written: a search in a response procedure, say. */
const NO_SYSTEM = "(none)";

const STATUS_WORDS: Record<TelemetryRow["status"], string> = {
  declared: "Declared",
  undeclared: "Not declared",
  named: "Not declared",
};

const COLUMNS: ReadonlyArray<Column<TelemetryRow>> = [
  {
    key: "name",
    label: "Log source",
    sortable: true,
    cell: ({ key, name, source }, tabIndex) => (
      <>
        <RouteLink
          open={{ kind: "source", key }}
          className="cover"
          data-row=""
          tabIndex={tabIndex}
          title={name}
        >
          <code>{name}</code>
        </RouteLink>
        {source?.description ? (
          <span className="tel-what cut">{source.description}</span>
        ) : null}
      </>
    ),
  },
  {
    key: "system",
    label: "System",
    sortable: true,
    cell: ({ system }) => <SystemName system={system} />,
  },
  {
    key: "status",
    label: "Declared",
    sortable: true,
    cell: ({ status }) => (
      <span className="tel-status" data-status={status}>
        {STATUS_WORDS[status]}
      </span>
    ),
  },
  {
    key: "columns",
    label: "Columns",
    numeric: true,
    cell: ({ source }) =>
      source ? (
        source.columns.length || <span className="tel-warn">none</span>
      ) : (
        <span className="wv-zero">–</span>
      ),
  },
  ...(
    [
      ["rules", "Rules"],
      ["signals", "Signals"],
      ["objectives", "Objectives"],
    ] as const
  ).map(([key, label]): Column<TelemetryRow> => ({
    key,
    label,
    sortable: true,
    numeric: true,
    cell: (row) => (
      <span className={row[key].length ? undefined : "wv-zero"}>
        {row[key].length}
      </span>
    ),
  })),
];

export function SystemName({ system }: { system: string }) {
  if (!system) return <span className="wv-zero">not stated</span>;
  return (
    <span className="tel-system">
      <PlatformLogo platform={system} size={16} decorative />
      <span className="cut">{platformLabel(system)}</span>
    </span>
  );
}

/**
 * The log sources the library declares and the ones its rules read: which of the first
 * nothing uses, which of the second nobody declared. Only with a visibility export.
 */
export function VisibilityView() {
  const { visibility } = useCatalog();
  return visibility ? <Sources visibility={visibility} /> : null;
}

function Sources({ visibility }: { visibility: VisibilityExport }) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const [show, setShow] = useViewMemory<TelemetryShow>(
    catalog,
    "telemetry.show",
    "all",
  );
  const [system, setSystem] = useViewMemory<string | null>(
    catalog,
    "telemetry.system",
    null,
  );
  const [sort, setSort] = useViewMemory(catalog, "telemetry.sort", FIRST);
  const [text, setText] = useViewMemory(catalog, "telemetry.text", "");
  const shownText = useDeferredValue(text);
  const openKey = useOpenKey("source");

  const all = useMemo(() => telemetryRows(visibility), [visibility]);
  usePaneSequence("visibility", (open) => {
    const row =
      open.kind === "source"
        ? all.find(({ key }) => key === open.key)
        : undefined;
    return row
      ? objectsOfSource(row).filter((id) => catalog.summaries.has(id))
      : [];
  });
  const systems = useMemo(
    () => [...new Set(all.map((row) => row.system))].toSorted(),
    [all],
  );
  const inSystem = useMemo(
    () =>
      system === null
        ? all
        : all.filter((row) => (row.system || NO_SYSTEM) === system),
    [all, system],
  );
  const rows = useMemo(
    () =>
      sortTelemetry(
        inSystem.filter(
          (row) =>
            showsTelemetry(show, row) &&
            matchesLogSource(
              { name: row.name, description: row.source?.description },
              shownText,
            ),
        ),
        sort,
      ),
    [inSystem, show, shownText, sort],
  );

  const clear = () => {
    setShow("all");
    setSystem(null);
    setText("");
  };

  return (
    <section className="fill" aria-label="Log sources">
      <div className="toolbar">
        <div className="toolbar-row wv-tools">
          <FilterBox
            label="Filter log sources"
            placeholder="Log source"
            value={text}
            onChange={setText}
          />
          <Segments
            label="Log sources shown"
            value={show}
            options={TELEMETRY_SHOWS.flatMap((value) => {
              const count = inSystem.filter((row) =>
                showsTelemetry(value, row),
              ).length;
              // A question with nothing to answer is not asked.
              return count || value === "all" || value === show
                ? { value, label: SHOW_LABELS[value], count }
                : [];
            })}
            onChange={setShow}
          />
          {systems.length > 1 ? (
            <select
              className="input wv-select"
              aria-label="System"
              value={system ?? ""}
              onChange={(event) => setSystem(event.target.value || null)}
            >
              <option value="">Every system</option>
              {systems.map((name) => (
                <option key={name} value={name || NO_SYSTEM}>
                  {name ? platformLabel(name) : "System not stated"}
                </option>
              ))}
            </select>
          ) : null}
          <span className="spacer" />
          <TlpBadge tlp={visibility.tlp} />
        </div>
      </div>
      <Notes visibility={visibility} />
      <DataTable
        label="Log sources"
        className="tel-table"
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.key}
        openKey={(row) => row.key === openKey}
        sort={sort}
        onSort={({ key, descending }) =>
          setSort({ key: key as TelemetrySortKey, descending })
        }
        onFollow={(row) => {
          if (openKey === null) return;
          navigate(
            { open: { kind: "source", key: row.key } },
            { replace: true },
          );
        }}
        empty={
          all.length ? (
            <>
              <p>No log source matches.</p>
              <button type="button" className="btn" onClick={clear}>
                Show all {all.length}
              </button>
            </>
          ) : (
            <p>No log source is declared, and no rule here reads one.</p>
          )
        }
      />
    </section>
  );
}

/** What the export says of itself: why something is missing from the table. */
function Notes({ visibility }: { visibility: VisibilityExport }) {
  const notes = [
    visibility.problem,
    visibility.reads_unavailable
      ? `What the rules read is not known: ${visibility.reads_unavailable}`
      : null,
    visibility.present ? null : (
      <>
        No log source is declared in{" "}
        <code>.opentide/configurations/visibility.toml</code>, so opentide does
        not warn when a rule reads one you do not have.
      </>
    ),
  ].filter((note) => note !== null);
  return notes.map((note, i) => (
    <p key={i} className="wv-note">
      {note}
    </p>
  ));
}
