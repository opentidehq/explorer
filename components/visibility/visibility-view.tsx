"use client";

import { useDeferredValue, useMemo, type ReactNode } from "react";
import { DATA_LABELS, DataBar } from "@/components/coverage/data-bar";
import { ExportMenu, type CsvTable } from "@/components/coverage/export-menu";
import { ListLink } from "@/components/coverage/list-link";
import { DetectionMark } from "@/components/detection-mark";
import { PlatformLogo } from "@/components/platform-logo";
import {
  ObjectLink,
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { Tabs } from "@/components/ui/tabs";
import { TlpBadge } from "@/components/visibility/tlp-badge";
import { DataTable, type Column } from "@/components/ui/data-table";
import { useOpenKey } from "@/components/ui/pane-parts";
import { usePaneSequence } from "@/components/ui/use-pane-sequence";
import { FilterBox, Segments } from "@/components/ui/segments";
import type { Catalog } from "@/lib/explorer/catalog";
import {
  DATA_STATES,
  dataOfSignals,
  hasSignalData,
  undetectedNeeds,
  type DataState,
  type SignalData,
  type ThreatNeed,
} from "@/lib/explorer/coverage-data";
import { objectList } from "@/lib/explorer/coverage-lists";
import {
  sourceImpacts,
  sourceTactics,
  type SourceImpact,
  type SourceTactics,
} from "@/lib/explorer/coverage-sources";
import { detectionOf } from "@/lib/explorer/detection";
import {
  VISIBILITY_PARTS,
  type VisibilityPart,
  type VisibilityView as Visibility,
} from "@/lib/explorer/route";
import { useViewMemory } from "@/lib/explorer/view-memory";
import { signalRules } from "@/lib/opentide/coverage";
import { signalObjective } from "@/lib/opentide/graph";
import { platformLabel } from "@/lib/opentide/platforms";
import {
  matchesLogSource,
  objectsOfSource,
  showsTelemetry,
  sortTelemetry,
  TELEMETRY_SHOWS,
  type TelemetryRow,
  type TelemetryShow,
  type TelemetrySort,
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

const COLUMNS: ReadonlyArray<Column<SourceImpact>> = [
  {
    key: "name",
    label: "Log source",
    sortable: true,
    cell: ({ row: { key, name, source } }, tabIndex) => (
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
    cell: ({ row: { system } }) => <SystemName system={system} />,
  },
  {
    key: "status",
    label: "Declared",
    sortable: true,
    cell: ({ row: { status } }) => (
      <span className="tel-status" data-status={status}>
        {STATUS_WORDS[status]}
      </span>
    ),
  },
  {
    key: "columns",
    label: "Columns",
    numeric: true,
    cell: ({ row: { source } }) =>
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
      ["techniques", "Techniques"],
      ["threats", "Threats"],
      ["blind", "Left blind"],
    ] as const
  ).map(([key, label]): Column<SourceImpact> => ({
    key,
    label,
    sortable: true,
    numeric: true,
    cell: (impact) => (
      <span
        className={
          !impact[key].length
            ? "wv-zero"
            : key === "blind"
              ? "tel-warn"
              : undefined
        }
      >
        {impact[key].length}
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

const PARTS: Record<VisibilityPart, string> = {
  sources: "Log sources",
  signals: "What signals need",
  threats: "Undetected threats",
  tactics: "By tactic",
};

/** The parts this library has something to say in. */
function partsOf(catalog: Catalog): VisibilityPart[] {
  return VISIBILITY_PARTS.filter((part) => {
    switch (part) {
      case "sources":
        return catalog.visibility !== null || sourceImpacts(catalog).length > 0;
      case "tactics":
        return sourceTactics(catalog).rows.length > 0;
      default:
        return hasSignalData(catalog);
    }
  });
}

/**
 * What detection sees: the log sources and what goes blind without each, the data the signals
 * say they need, and the threats nothing detects yet by whether their data is there. An export
 * of the log sources adds which are declared; the needs are the library's own.
 */
export function VisibilityView({ view }: { view: Visibility }) {
  const catalog = useCatalog();
  const parts = partsOf(catalog);
  const part = parts.find((name) => name === view.part) ?? parts[0];
  usePaneSequence("visibility", (open) => {
    if (open.kind === "list") {
      const list = objectList(catalog, open.key);
      return list && list.of !== "technique" ? list.ids : [];
    }
    const impact =
      open.kind === "source"
        ? sourceImpacts(catalog).find(({ row }) => row.key === open.key)
        : undefined;
    return impact
      ? objectsOfSource(impact.row).filter((id) => catalog.summaries.has(id))
      : [];
  });
  const tabs = (
    <Tabs label="Visibility">
      {parts.map((name) => (
        <RouteLink
          key={name}
          view={{ page: "visibility", part: name === parts[0] ? null : name }}
          aria-current={name === part ? "page" : undefined}
        >
          {PARTS[name]}
        </RouteLink>
      ))}
    </Tabs>
  );
  switch (part) {
    case "sources":
      return <Sources tabs={tabs} />;
    case "signals":
      return <SignalNeeds tabs={tabs} />;
    case "threats":
      return <ThreatNeeds tabs={tabs} />;
    case "tactics":
      return <SourcesByTactic tabs={tabs} />;
    case undefined:
      return null;
  }
}

function Head({
  tabs,
  name,
  table,
  children,
}: {
  tabs: ReactNode;
  name: string;
  table: () => CsvTable;
  children?: ReactNode;
}) {
  const { visibility } = useCatalog();
  return (
    <div className="toolbar">
      <div className="toolbar-row">
        {tabs}
        <span className="spacer" />
        {visibility ? <TlpBadge tlp={visibility.tlp} /> : null}
        <ExportMenu name={name} table={table} />
      </div>
      {children ? <div className="toolbar-row wv-tools">{children}</div> : null}
    </div>
  );
}

const SOURCE_SORTS = ["techniques", "threats", "blind"] as const;

/** By what depends on a source, or by what the export says of it. */
function sortSources(
  impacts: readonly SourceImpact[],
  sort: SourceSort,
): SourceImpact[] {
  const byRow = new Map(impacts.map((impact) => [impact.row, impact]));
  const counted = (
    ["rules", "signals", "objectives", ...SOURCE_SORTS] as const
  ).find((key) => key === sort.key);
  if (!counted) {
    return sortTelemetry(
      impacts.map(({ row }) => row),
      sort as TelemetrySort,
    ).map((row) => byRow.get(row)!);
  }
  const way = sort.descending ? -1 : 1;
  return impacts.toSorted(
    (a, b) =>
      way * (a[counted].length - b[counted].length) ||
      b.rules.length - a.rules.length ||
      a.row.name.localeCompare(b.row.name),
  );
}

interface SourceSort {
  key: string;
  descending: boolean;
}

function Sources({ tabs }: { tabs: ReactNode }) {
  const catalog = useCatalog();
  const { visibility } = catalog;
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
  const [sort, setSort] = useViewMemory<SourceSort>(
    catalog,
    "telemetry.sort",
    FIRST,
  );
  const [text, setText] = useViewMemory(catalog, "telemetry.text", "");
  const shownText = useDeferredValue(text);
  const openKey = useOpenKey("source");

  const all = sourceImpacts(catalog);
  const systems = useMemo(
    () => [...new Set(all.map(({ row }) => row.system))].toSorted(),
    [all],
  );
  const inSystem = useMemo(
    () =>
      system === null
        ? all
        : all.filter(({ row }) => (row.system || NO_SYSTEM) === system),
    [all, system],
  );
  const rows = useMemo(
    () =>
      sortSources(
        inSystem.filter(
          ({ row }) =>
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

  const table = (): CsvTable => ({
    head: [
      "Log source",
      "System",
      "Declared",
      "Columns",
      "Rules",
      "Signals",
      "Objectives",
      "Techniques",
      "Threats",
      "Left blind",
    ],
    rows: rows.map(
      ({
        row: { name, system: from, status, source },
        rules,
        signals,
        objectives,
        techniques,
        threats,
        blind,
      }) => [
        name,
        from ? platformLabel(from) : "",
        status === "declared" ? "yes" : "no",
        source?.columns.length ?? null,
        rules.length,
        signals.length,
        objectives.length,
        techniques.length,
        threats.length,
        blind.length,
      ],
    ),
  });

  return (
    <section className="fill" aria-label="Log sources">
      <Head tabs={tabs} name="log-sources" table={table}>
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
            const count = inSystem.filter(({ row }) =>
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
      </Head>
      {visibility ? <Notes visibility={visibility} /> : null}
      <DataTable
        label="Log sources"
        className="tel-table"
        columns={COLUMNS}
        rows={rows}
        rowKey={({ row }) => row.key}
        openKey={({ row }) => row.key === openKey}
        sort={sort}
        onSort={setSort}
        onFollow={({ row }) => {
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

/* What the signals need -------------------------------------------------------------------- */

const ALL = "all";
type Shown = DataState | typeof ALL;

/** Segments of the states there are, each with its count. */
function stateOptions<Row extends { state: DataState | null }>(
  rows: readonly Row[],
) {
  return [
    { value: ALL as Shown, label: "All", count: rows.length },
    ...DATA_STATES.flatMap((state) => {
      const count = rows.filter((row) => row.state === state).length;
      return count
        ? {
            value: state as Shown,
            label: DATA_LABELS[state],
            count,
            mark: <i className="cvg-square" data-state={state} />,
          }
        : [];
    }),
  ];
}

function useOpenObject(): string | null {
  return useExplorer(({ route: { open } }) =>
    open?.kind === "object" ? open.id : null,
  );
}

function signalColumns(
  catalog: Catalog,
  named: boolean,
): Array<Column<SignalData>> {
  const nameOf = (id: string) => catalog.summaries.get(id)?.name ?? id;
  return [
    {
      key: "name",
      label: "Signal",
      cell: ({ id }, tabIndex) => (
        <>
          <DetectionMark state={detectionOf(catalog.graph, id)} />
          <ObjectLink
            id={id}
            className="cover cut"
            data-row=""
            tabIndex={tabIndex}
            title={nameOf(id)}
          >
            {nameOf(id)}
          </ObjectLink>
        </>
      ),
    },
    {
      key: "state",
      label: "Data",
      cell: ({ state, availability }) => (
        <span
          className="cvg-state"
          title={availability ? `The signal says: ${availability}` : undefined}
        >
          <i className="cvg-square" data-state={state} />
          {DATA_LABELS[state]}
        </span>
      ),
    },
    ...(named
      ? [
          {
            key: "logs",
            label: "Log sources",
            cell: ({ sources }: SignalData) => (
              <span className="cut">
                {sources.map(({ name, declared }, i) => (
                  <span key={name}>
                    {i ? ", " : null}
                    <code
                      className={declared === false ? "tel-warn" : undefined}
                    >
                      {name}
                    </code>
                    {declared === false ? " (not declared)" : null}
                  </span>
                ))}
              </span>
            ),
          },
        ]
      : []),
    {
      key: "needs",
      label: "What it needs",
      cell: ({ requirements }) => (
        <span title={requirements ?? undefined}>
          {requirements?.replace(/^[-*]\s+/, "").replace(/\n[-*]\s+/g, " · ")}
        </span>
      ),
    },
    {
      key: "rules",
      label: "Rules",
      numeric: true,
      cell: ({ id }) => {
        const { length } = signalRules(catalog.graph, id);
        return <span className={length ? undefined : "wv-zero"}>{length}</span>;
      },
    },
  ];
}

/** Each signal with whether its data is there and what it needs, in its author's words. */
function SignalNeeds({ tabs }: { tabs: ReactNode }) {
  const catalog = useCatalog();
  const { openObject } = useExplorerActions();
  const [show, setShow] = useViewMemory<Shown>(catalog, "needs.show", ALL);
  const [text, setText] = useViewMemory(catalog, "needs.text", "");
  const shownText = useDeferredValue(text);
  const openId = useOpenObject();
  const all = useMemo(() => [...dataOfSignals(catalog).values()], [catalog]);
  const named = all.some(({ sources }) => sources.length);
  const nameOf = (id: string) => catalog.summaries.get(id)?.name ?? id;
  const matching = useMemo(
    () =>
      all.filter((data) =>
        matchesLogSource(
          {
            name: catalog.summaries.get(data.id)?.name ?? "",
            description: [
              data.requirements,
              ...data.sources.map(({ name }) => name),
            ].join(" "),
          },
          shownText,
        ),
      ),
    [all, catalog, shownText],
  );
  const rows = useMemo(
    () =>
      matching
        .filter(({ state }) => show === ALL || state === show)
        // The least covered first: what is missing is what there is to do.
        .toSorted(
          (a, b) => DATA_STATES.indexOf(b.state) - DATA_STATES.indexOf(a.state),
        ),
    [matching, show],
  );
  const columns = signalColumns(catalog, named);
  const table = (): CsvTable => ({
    head: [
      "Signal",
      "UUID",
      "Objective",
      "Data",
      "Availability",
      "Log sources",
      "Needs",
      "Rules",
    ],
    rows: rows.map(({ id, state, availability, sources, requirements }) => [
      nameOf(id),
      id,
      nameOf(signalObjective(catalog.graph, id) ?? ""),
      DATA_LABELS[state],
      availability,
      sources.map(({ name }) => name).join(", "),
      requirements,
      signalRules(catalog.graph, id).length,
    ]),
  });
  return (
    <section className="fill" aria-label="What signals need">
      <Head tabs={tabs} name="signal-data" table={table}>
        <FilterBox
          label="Filter by what is needed"
          placeholder="Sysmon, DNS, proxy…"
          value={text}
          onChange={setText}
        />
        <Segments
          label="Data"
          value={show}
          options={stateOptions(matching)}
          onChange={setShow}
        />
      </Head>
      <DataTable
        label="What signals need"
        className={named ? "vis-signals vis-named" : "vis-signals"}
        columns={columns}
        rows={rows}
        rowKey={({ id }) => id}
        openKey={({ id }) => id === openId}
        onFollow={({ id }) => {
          if (openId) openObject(id, { replace: true });
        }}
        empty={
          <>
            <p>No signal matches.</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setText("");
                setShow(ALL);
              }}
            >
              Show all {all.length}
            </button>
          </>
        }
      />
    </section>
  );
}

function threatColumns(catalog: Catalog): Array<Column<ThreatNeed>> {
  const nameOf = (id: string) => catalog.summaries.get(id)?.name ?? id;
  return [
    {
      key: "name",
      label: "Threat",
      cell: ({ id }, tabIndex) => (
        <>
          <DetectionMark state={detectionOf(catalog.graph, id)} />
          <ObjectLink
            id={id}
            className="cover cut"
            data-row=""
            tabIndex={tabIndex}
            title={nameOf(id)}
          >
            {nameOf(id)}
          </ObjectLink>
        </>
      ),
    },
    {
      key: "criticality",
      label: "Criticality",
      cell: ({ id }) => catalog.facts.get(id)?.criticality,
    },
    {
      key: "signals",
      label: "Signals",
      numeric: true,
      cell: ({ signals }) => signals.length,
    },
    {
      key: "data",
      label: "Their data",
      cell: ({ counts }) => <DataBar counts={counts} />,
    },
  ];
}

/** Threats no rule looks for that have signals: which could be built with the data there is. */
function ThreatNeeds({ tabs }: { tabs: ReactNode }) {
  const catalog = useCatalog();
  const { openObject } = useExplorerActions();
  const [show, setShow] = useViewMemory<Shown>(
    catalog,
    "needs.threats.show",
    ALL,
  );
  const openId = useOpenObject();
  const needs = undetectedNeeds(catalog);
  const withSignals = useMemo(
    () => needs.filter(({ state }) => state !== null),
    [needs],
  );
  const without = needs.length - withSignals.length;
  const rows = useMemo(
    () =>
      withSignals
        .filter(({ state }) => show === ALL || state === show)
        // The most that could be built today comes first.
        .toSorted(
          (a, b) =>
            DATA_STATES.indexOf(a.state!) - DATA_STATES.indexOf(b.state!) ||
            b.counts.ready - a.counts.ready ||
            catalog.facts.get(a.id)!.rank - catalog.facts.get(b.id)!.rank,
        ),
    [withSignals, show, catalog],
  );
  const nameOf = (id: string) => catalog.summaries.get(id)?.name ?? id;
  const columns = threatColumns(catalog);
  const table = (): CsvTable => ({
    head: [
      "Threat",
      "UUID",
      "Criticality",
      "Signals",
      ...DATA_STATES.map((state) => DATA_LABELS[state]),
    ],
    rows: rows.map(({ id, signals, counts }) => [
      nameOf(id),
      id,
      catalog.facts.get(id)?.criticality ?? null,
      signals.length,
      ...DATA_STATES.map((state) => counts[state]),
    ]),
  });
  return (
    <section className="fill" aria-label="Undetected threats">
      <Head tabs={tabs} name="undetected-threat-data" table={table}>
        <Segments
          label="Best data of their signals"
          value={show}
          options={stateOptions(withSignals)}
          onChange={setShow}
        />
        <p className="cvg-note">
          No rule looks for them yet, and their signals say what data one needs.{" "}
          {without ? (
            <ListLink count={without} list="no-signal">
              {without} more have no signal
            </ListLink>
          ) : null}
        </p>
      </Head>
      <DataTable
        label="Undetected threats and their data"
        className="vis-threats"
        columns={columns}
        rows={rows}
        rowKey={({ id }) => id}
        openKey={({ id }) => id === openId}
        onFollow={({ id }) => {
          if (openId) openObject(id, { replace: true });
        }}
        empty={<p>No undetected threat has a signal like that.</p>}
      />
    </section>
  );
}

/* Log sources by tactic -------------------------------------------------------------------- */

function tacticColumns(
  tactics: readonly string[],
): Array<Column<SourceTactics>> {
  return [
    {
      key: "name",
      label: "Log source",
      cell: ({ impact: { row } }, tabIndex) => (
        <>
          <PlatformLogo platform={row.system} size={16} decorative />
          <RouteLink
            open={{ kind: "source", key: row.key }}
            className="cover cut"
            data-row=""
            tabIndex={tabIndex}
            title={
              row.system
                ? `${platformLabel(row.system)}: ${row.name}`
                : row.name
            }
          >
            <code>{row.name}</code>
          </RouteLink>
        </>
      ),
    },
    ...tactics.map((tactic): Column<SourceTactics> => ({
      key: `x-${tactic}`,
      label: tactic,
      cell: ({ impact: { row }, cells }, tabIndex) => {
        const cell = cells.get(tactic);
        if (!cell) return null;
        const list = cell.rules ? "rules-reading" : "signals-naming";
        return (
          <span className="vis-cell" data-by={cell.rules ? "rules" : "signals"}>
            <ListLink
              count={cell.rules || cell.signals}
              list={list}
              clauses={{ source: row.key, tactic }}
              tabIndex={tabIndex}
            />
          </span>
        );
      },
    })),
  ];
}

/** What each log is needed for: the rules that use it by tactic, or only signals so far. */
function SourcesByTactic({ tabs }: { tabs: ReactNode }) {
  const catalog = useCatalog();
  const openKey = useOpenKey("source");
  const { tactics, rows } = sourceTactics(catalog);
  const columns = tacticColumns(tactics);
  const table = (): CsvTable => ({
    head: [
      "Log source",
      "System",
      ...tactics.flatMap((tactic) => [
        `${tactic}, rules`,
        `${tactic}, signals`,
      ]),
    ],
    rows: rows.map(({ impact: { row }, cells }) => [
      row.name,
      row.system ? platformLabel(row.system) : "",
      ...tactics.flatMap((tactic) => {
        const cell = cells.get(tactic);
        return [cell?.rules ?? 0, cell?.signals ?? 0];
      }),
    ]),
  });
  return (
    <section className="fill" aria-label="Log sources by tactic">
      <Head tabs={tabs} name="log-sources-by-tactic" table={table}>
        <ul className="cvg-legend">
          <li>
            <i data-by="rules" /> Rules that depend on it
          </li>
          <li>
            <i data-by="signals" /> Signals that name it, no rule yet
          </li>
        </ul>
      </Head>
      <div
        className="cvg-table"
        style={
          {
            "--cols": `minmax(180px, 260px) repeat(${tactics.length}, minmax(86px, 1fr))`,
            "--wide": `${240 + tactics.length * 96}px`,
          } as React.CSSProperties
        }
      >
        <DataTable
          label="Log sources by tactic"
          className="cvg-cross"
          columns={columns}
          rows={rows}
          rowKey={({ impact }) => impact.row.key}
          openKey={({ impact }) => impact.row.key === openKey}
          empty={<p>No log source serves a tactic.</p>}
        />
      </div>
    </section>
  );
}
