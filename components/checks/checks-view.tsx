"use client";

import { nameOf } from "@/lib/explorer/catalog";
import { useDeferredValue, useEffect, useMemo } from "react";
import {
  ObjectLink,
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { DownIcon } from "@/components/shell/icons";
import { Tabs } from "@/components/ui/tabs";
import { DataTable, type Column } from "@/components/ui/data-table";
import { plural } from "@/lib/explorer/numbers";
import { FilterBox, Segments } from "@/components/ui/segments";
import { searchView, type View } from "@/lib/explorer/route";
import { useStoreSlice } from "@/lib/explorer/store";
import { useViewMemory } from "@/lib/explorer/view-memory";
import { checkRunOf, type CheckRun } from "@/lib/lsp/check-run";
import { objectsAtLeast, type CorpusResult } from "@/lib/lsp/corpus-check";
import {
  filterFindings,
  findingRows,
  groupFindings,
  severityCounts,
  severityWord,
  type FindingGroup,
  type FindingGrouping,
  type FindingRow,
} from "@/lib/lsp/finding-rows";
import { SEVERITY_LABEL, type Severity } from "@/lib/lsp/protocol";
import { withUuids } from "@/lib/search/filters";

/** More objects than this would make a search, and its address, too long to share. */
const MAX_SEARCHED = 100;

const NOTHING: CorpusResult["findings"] = {};
const NONE_CLOSED: ReadonlySet<string> = new Set();

const GROUPINGS: ReadonlyArray<[FindingGrouping, string]> = [
  ["code", "By code"],
  ["object", "By object"],
];

type Row = FindingGroup | FindingRow;

/**
 * What the language server finds in every object of the library, as `opentide validate`
 * checks a repository. It starts by itself, shows findings as they come in, and goes on
 * while the reader is in another view.
 */
export function ChecksView({
  view: { code },
}: {
  view: Extract<View, { page: "checks" }>;
}) {
  const catalog = useCatalog();
  const { navigate, openObject, setSequence } = useExplorerActions();
  const open = useExplorer((s) => s.route.open);
  const run = checkRunOf(catalog);
  const phase = useStoreSlice(run.store, (s) => s.phase);
  const findings = useStoreSlice(
    run.store,
    (s) => s.partial ?? s.result?.findings ?? NOTHING,
  );
  const [by, setBy] = useViewMemory<FindingGrouping>(
    catalog,
    "checks.by",
    "code",
  );
  const [severity, setSeverity] = useViewMemory<Severity | null>(
    catalog,
    "checks.severity",
    null,
  );
  const [closed, setClosed] = useViewMemory(
    catalog,
    "checks.closed",
    NONE_CLOSED,
  );
  const [text, setText] = useViewMemory(catalog, "checks.text", "");
  const shownText = useDeferredValue(text);

  useEffect(() => {
    const state = run.store.get();
    if (state.phase === "idle" && !state.result && !state.partial) {
      void run.start();
    }
  }, [run]);

  const all = useMemo(
    () => findingRows(findings, (id) => nameOf(catalog, id)),
    [findings, catalog],
  );
  // The severities count what the other filters leave, so none leads to an empty table.
  const found = useMemo(
    () => filterFindings(all, { code, severity: null, text: shownText }),
    [all, code, shownText],
  );
  const severities = useMemo(() => severityCounts(found), [found]);
  const only = severities.some((s) => s.severity === severity)
    ? severity
    : null;
  const rows = useMemo(
    () =>
      groupFindings(
        only ? found.filter((row) => row.severity === only) : found,
        by,
        closed,
      ),
    [found, only, by, closed],
  );

  // j and k go from object to object, in the order the table first names them, and open
  // each at the finding it is named for.
  useEffect(() => {
    const lines = new Map<string, number | null>();
    for (const row of rows) {
      if (row.kind === "finding" && !lines.has(row.uuid)) {
        lines.set(row.uuid, row.line ?? null);
      }
    }
    setSequence([...lines.keys()], (id) => ({
      tab: "file",
      line: lines.get(id) ?? null,
    }));
  }, [rows, setSequence]);

  const toggle = (key: string) => {
    const next = new Set(closed);
    if (!next.delete(key)) next.add(key);
    setClosed(next);
  };
  const running = phase === "starting" || phase === "running";
  const isOpen = (row: Row) =>
    row.kind === "finding" &&
    open?.kind === "object" &&
    open.id === row.uuid &&
    open.tab === "file" &&
    open.line === (row.line ?? null);

  return (
    <section className="fill" aria-label="Checks">
      <div className="toolbar">
        <div className="toolbar-row">
          <Tabs label="Findings">
            {GROUPINGS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-current={value === by ? "true" : undefined}
                onClick={() => setBy(value)}
              >
                {label}
              </button>
            ))}
          </Tabs>
          <Status run={run} />
          <button
            type="button"
            className="btn ghost"
            onClick={() => (running ? run.cancel() : void run.start())}
          >
            {running ? "Cancel" : "Check again"}
          </button>
        </div>
        <div className="toolbar-row wv-tools">
          <FilterBox
            label="Filter findings"
            placeholder="Object, code or words"
            value={text}
            onChange={setText}
          />
          {severities.length > 1 || only ? (
            <Segments
              label="Severity"
              value={String(only ?? "all")}
              options={[
                { value: "all", label: "All", count: found.length },
                ...severities.map(({ severity: s, count }) => ({
                  value: String(s),
                  label: capital(severityWord(s, count)),
                  count,
                  mark: <SeverityMark severity={s} />,
                })),
              ]}
              onChange={(value) =>
                setSeverity(
                  value === "all" ? null : (Number(value) as Severity),
                )
              }
            />
          ) : null}
          {code ? (
            <RouteLink
              view={{ page: "checks", code: null }}
              className="chip"
              aria-label={`Only ${code}. Show every code`}
              title="Show every code"
            >
              <code>{code}</code>
              <span aria-hidden="true">×</span>
            </RouteLink>
          ) : null}
        </div>
      </div>
      <DataTable
        label="Findings"
        className={`chk-table chk-by-${by}`}
        columns={by === "code" ? BY_CODE : BY_OBJECT}
        rows={rows}
        rowKey={(row) => row.key}
        openKey={isOpen}
        renderGroup={(row, tabIndex) =>
          row.kind === "group" ? (
            <GroupHead
              group={row}
              code={code}
              closed={closed.has(row.key)}
              tabIndex={tabIndex}
              onToggle={() => toggle(row.key)}
            />
          ) : null
        }
        onFollow={(row) => {
          if (row.kind !== "finding" || open?.kind !== "object") return;
          openObject(row.uuid, {
            tab: "file",
            line: row.line,
            replace: true,
          });
        }}
        empty={
          all.length ? (
            <>
              <p>No finding matches.</p>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setText("");
                  setSeverity(null);
                  navigate({ view: { page: "checks", code: null } });
                }}
              >
                Show all {all.length}
              </button>
            </>
          ) : null
        }
      />
    </section>
  );
}

/** A finding's link, drawn over its row: it opens the object's file at the line. */
function FindingLink({
  row,
  tabIndex,
  children,
}: {
  row: FindingRow;
  tabIndex: 0 | -1;
  children: string;
}) {
  return (
    <>
      <SeverityMark severity={row.severity} />
      <ObjectLink
        id={row.uuid}
        tab="file"
        line={row.line ?? null}
        className="cover cut"
        data-row=""
        tabIndex={tabIndex}
        title={row.message}
      >
        {children}
      </ObjectLink>
    </>
  );
}

const FIELD: Column<Row> = {
  key: "field",
  label: "Field",
  cell: (row) =>
    row.kind === "finding" && row.field ? (
      <code title={row.field}>{row.field}</code>
    ) : null,
};
const LINE: Column<Row> = {
  key: "line",
  label: "Line",
  numeric: true,
  cell: (row) => (row.kind === "finding" ? row.line : null),
};
/** Under one code the messages are much alike: the object comes first. */
const BY_CODE: ReadonlyArray<Column<Row>> = [
  {
    key: "name",
    label: "Object",
    cell: (row, tabIndex) =>
      row.kind === "finding" ? (
        <FindingLink row={row} tabIndex={tabIndex}>
          {row.name}
        </FindingLink>
      ) : null,
  },
  {
    key: "message",
    label: "Finding",
    cell: (row) =>
      row.kind === "finding" ? (
        <span title={row.message}>{row.message}</span>
      ) : null,
  },
  FIELD,
  LINE,
];
const BY_OBJECT: ReadonlyArray<Column<Row>> = [
  {
    key: "name",
    label: "Finding",
    cell: (row, tabIndex) =>
      row.kind === "finding" ? (
        <FindingLink row={row} tabIndex={tabIndex}>
          {row.message}
        </FindingLink>
      ) : null,
  },
  {
    key: "code",
    label: "Code",
    cell: (row) => (row.kind === "finding" ? <code>{row.code}</code> : null),
  },
  FIELD,
  LINE,
];

function GroupHead({
  group,
  code,
  closed,
  tabIndex,
  onToggle,
}: {
  group: FindingGroup;
  /** The only code shown, if one is. */
  code: string | null;
  closed: boolean;
  tabIndex: 0 | -1;
  onToggle: () => void;
}) {
  const { label, uuid, severity, count, objects } = group;
  return (
    <>
      <button
        type="button"
        className="chk-fold"
        data-row=""
        tabIndex={tabIndex}
        aria-expanded={!closed}
        onClick={onToggle}
      >
        <DownIcon />
        <SeverityMark severity={severity} />
        {uuid ? (
          <b className="cut">{label}</b>
        ) : (
          <code className="cut">{label}</code>
        )}
        <span className="n">
          {uuid
            ? plural(count, "finding")
            : count === objects.length
              ? plural(objects.length, "object")
              : `${plural(count, "finding")} in ${plural(objects.length, "object")}`}
        </span>
      </button>
      {uuid ? null : (
        <span className="chk-acts">
          {code ? null : (
            <RouteLink view={{ page: "checks", code: label }}>
              Only this code
            </RouteLink>
          )}
          {objects.length <= MAX_SEARCHED ? (
            <RouteLink view={searchView(withUuids("", objects))}>
              Show in the library
            </RouteLink>
          ) : null}
        </span>
      )}
    </>
  );
}

function SeverityMark({ severity }: { severity: Severity }) {
  return (
    <span className="chk-mark" data-severity={severity}>
      <span className="vh">{SEVERITY_LABEL[severity]}: </span>
    </span>
  );
}

/** One line on how the check stands, and its progress while it runs. */
function Status({ run }: { run: CheckRun }) {
  const { phase, done, total, result, partial, message } = useStoreSlice(
    run.store,
    (s) => s,
  );
  const running = phase === "starting" || phase === "running";
  const failing = result ? objectsAtLeast(result, 1).length : 0;
  const say = () => {
    switch (phase) {
      case "starting":
        return "Starting the language server.";
      case "running":
        return `Checking ${done} of ${total} objects.`;
      case "unavailable":
        return "This build of the explorer has no language server, so it cannot check the library.";
      case "failed":
        return `The check stopped: ${message}`;
      case "idle":
        if (partial) return `Stopped after ${done} of ${total} objects.`;
        if (!result) return "Not checked.";
        return [
          Object.keys(result.findings).length
            ? `${plural(result.checked, "object")} checked, ${failing || "none"} with errors.`
            : `No findings in ${plural(result.checked, "object")}.`,
          result.unchecked.length
            ? `${result.unchecked.length} could not be checked.`
            : "",
          result.engine ? `opentide ${result.engine}` : "",
        ]
          .filter(Boolean)
          .join(" ");
    }
  };
  return (
    <div className="chk-status">
      {/* Every number of a run would be read out; its start and its end are enough. */}
      <p role="status" aria-live={phase === "running" ? "off" : "polite"}>
        {say()}
      </p>
      {running ? (
        <div
          role="progressbar"
          aria-label="Checking the library"
          aria-valuemin={0}
          aria-valuemax={total || 1}
          aria-valuenow={done}
        >
          <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function capital(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
