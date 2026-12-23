"use client";

import type { ReactNode } from "react";
import { DATA_LABELS, DataBar } from "@/components/coverage/data-bar";
import { ExportMenu, type CsvTable } from "@/components/coverage/export-menu";
import { LevelMark } from "@/components/attack/level-mark";
import { DetectionMark } from "@/components/detection-mark";
import { PlatformLogo } from "@/components/platform-logo";
import {
  ObjectLink,
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { DataTable, type Column } from "@/components/ui/data-table";
import { techniqueName, type Catalog } from "@/lib/explorer/catalog";
import { CHECK_TITLES } from "@/lib/explorer/coverage-lists";
import {
  coverageChecks,
  type CheckName,
  type CheckResult,
  type CheckRow,
} from "@/lib/explorer/coverage-quality";
import { detectionOf } from "@/lib/explorer/detection";
import { dayText } from "@/lib/explorer/fields";
import {
  openObject as objectAt,
  type CoverageView,
} from "@/lib/explorer/route";
import { getType } from "@/lib/opentide/graph";
import { platformLabel } from "@/lib/opentide/platforms";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";

/** Why the question is asked, and what the second column says. */
const ABOUT: Record<CheckName, { why: string; detail: string }> = {
  "objectives-without-rule": {
    why: "They say what to look for, and no rule looks for it. Those that have their data come first.",
    detail: "Data of its signals",
  },
  "signals-without-rule": {
    why: "No rule names them, or an objective that uses them. Those that have their data come first.",
    detail: "Data and objective",
  },
  "rules-without-threat": {
    why: "Their detection model is missing, or its objective names no threat.",
    detail: "",
  },
  "rules-not-in-production": {
    why: "Written, and in production on no platform.",
    detail: "Where it stands",
  },
  "single-rule-techniques": {
    why: "If that one rule stops, nothing looks for the technique.",
    detail: "The rule",
  },
  "single-platform-rules": {
    why: "What they detect is not looked for on any other platform.",
    detail: "Platform",
  },
  "objectives-short-of-data": {
    why: "A signal's data is partial or not available, or its log is not declared.",
    detail: "Data of its signals",
  },
  "rules-by-age": {
    why: "The rules nobody has changed for the longest come first.",
    detail: "Last change",
  },
};

/** `IN_REVIEW` as `in review`. */
const statusText = (status: string | null) =>
  status ? status.toLowerCase().replaceAll("_", " ") : "no status";

function detailText(catalog: Catalog, { detail }: CheckRow): string {
  switch (detail?.kind) {
    case undefined:
      return "";
    case "rule":
      return catalog.summaries.get(detail.id)?.name ?? detail.id;
    case "platform":
      return platformLabel(detail.name);
    case "data": {
      const { ready, partial, missing, unknown } = detail.counts;
      return `${ready} complete, ${partial} partial, ${missing} missing, ${unknown} not stated${detail.partial ? ", partly covered" : ""}`;
    }
    case "signal": {
      const objective = catalog.summaries.get(detail.objective ?? "")?.name;
      return [DATA_LABELS[detail.state], objective].filter(Boolean).join(", ");
    }
    case "status":
      return detail.platforms
        .map(
          ({ name, status }) => `${platformLabel(name)}: ${statusText(status)}`,
        )
        .join(", ");
    case "day":
      return detail.day ?? "";
  }
}

/** What to look at in the detections there are: a list of questions, and one's answer. */
export function CoverageQuality({
  view,
  tabs,
}: {
  view: CoverageView;
  tabs: ReactNode;
}) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const checks = coverageChecks(catalog);
  const check =
    checks.find(({ name }) => name === view.check) ??
    // The first with an answer: nothing is learned from an empty one.
    checks.find(({ rows }) => rows.length) ??
    checks[0];
  const openId = useExplorer(({ route: { open } }) =>
    open && "id" in open ? open.id : null,
  );
  const columns = check ? columnsOf(check) : [];
  if (!check) return null;
  const { name, of, rows } = check;
  const nameOf = (id: string) =>
    catalog.summaries.get(id)?.name ?? techniqueName(catalog.vocab, id);

  const table = (): CsvTable => ({
    head: ["Name", "ID", ABOUT[name].detail || "Note"],
    rows: rows.map((row) => [nameOf(row.id), row.id, detailText(catalog, row)]),
  });

  return (
    <section className="fill cvg" aria-label="Coverage: what we have">
      <div className="toolbar">
        <div className="toolbar-row">
          {tabs}
          <span className="spacer" />
          <ExportMenu name={`coverage-${name}`} table={table} />
        </div>
      </div>
      <div className="cvg-quality">
        <nav className="cvg-checks" aria-label="Questions">
          {checks.map((one) => (
            <RouteLink
              key={one.name}
              view={{ ...view, check: one.name }}
              aria-current={one.name === name ? "true" : undefined}
            >
              <span>{CHECK_TITLES[one.name]}</span>
              <span className="n">
                {one.name === "rules-by-age" ? (
                  one.total
                ) : (
                  <>
                    <b>{one.rows.length}</b> of {one.total}
                  </>
                )}
              </span>
              {one.name === "rules-by-age" ? null : (
                <i aria-hidden="true">
                  <i
                    style={{
                      width: `${one.total ? (100 * one.rows.length) / one.total : 0}%`,
                    }}
                  />
                </i>
              )}
            </RouteLink>
          ))}
        </nav>
        <div className="cvg-answer">
          <p className="cvg-why">{ABOUT[name].why}</p>
          <DataTable
            key={name}
            label={CHECK_TITLES[name]}
            className={
              ABOUT[name].detail || rows.some(({ detail }) => detail)
                ? "cvg-found cvg-detailed"
                : "cvg-found"
            }
            columns={columns}
            rows={rows}
            rowKey={({ id }) => id}
            openKey={({ id }) => id === openId}
            onFollow={({ id }) => {
              if (!openId) return;
              const type = getType(catalog.graph, id);
              navigate(
                {
                  open: type ? objectAt(type, id) : { kind: "technique", id },
                },
                { replace: true },
              );
            }}
            empty={
              <p>
                {check.total
                  ? `None of the ${check.total} ${of === "technique" ? "techniques" : TYPE_PLURALS[of]}.`
                  : "There is nothing of the kind here yet."}
              </p>
            }
          />
        </div>
      </div>
    </section>
  );
}

function columnsOf({ name, of, rows }: CheckResult): Array<Column<CheckRow>> {
  const { detail } = ABOUT[name];
  return [
    {
      key: "name",
      label:
        of === "technique"
          ? "Technique"
          : of.replace(/^./, (letter) => letter.toUpperCase()),
      cell: ({ id }, tabIndex) => (
        <ItemName id={id} technique={of === "technique"} tabIndex={tabIndex} />
      ),
    },
    ...(detail || rows.some((row) => row.detail)
      ? [
          {
            key: "detail",
            label: detail,
            cell: ({ detail: value }: CheckRow, tabIndex: 0 | -1) => (
              <Detail detail={value} tabIndex={tabIndex} />
            ),
          },
        ]
      : []),
  ];
}

function ItemName({
  id,
  technique,
  tabIndex,
}: {
  id: string;
  technique: boolean;
  tabIndex: 0 | -1;
}) {
  const { graph, summaries, vocab } = useCatalog();
  if (technique) {
    return (
      <>
        <LevelMark level="rule" />
        <RouteLink
          open={{ kind: "technique", id }}
          className="cover cut"
          data-row=""
          tabIndex={tabIndex}
        >
          <code>{id}</code> {techniqueName(vocab, id)}
        </RouteLink>
      </>
    );
  }
  const name = summaries.get(id)?.name ?? id;
  return (
    <>
      <DetectionMark state={detectionOf(graph, id)} />
      <ObjectLink
        id={id}
        className="cover cut"
        data-row=""
        tabIndex={tabIndex}
        title={name}
      >
        {name}
      </ObjectLink>
    </>
  );
}

function Detail({
  detail,
  tabIndex,
}: {
  detail: CheckRow["detail"];
  tabIndex: 0 | -1;
}) {
  const { summaries } = useCatalog();
  switch (detail?.kind) {
    case undefined:
      return null;
    case "rule":
      return (
        <ObjectLink id={detail.id} className="cvg-n" tabIndex={tabIndex}>
          {summaries.get(detail.id)?.name}
        </ObjectLink>
      );
    case "platform":
      return (
        <span className="tel-system">
          <PlatformLogo platform={detail.name} size={16} decorative />
          {platformLabel(detail.name)}
        </span>
      );
    case "data":
      return (
        <>
          <DataBar counts={detail.counts} />
          {detail.partial ? (
            <span className="cvg-partly">
              <i data-standing="partial" />
              partly covered
            </span>
          ) : null}
        </>
      );
    case "signal":
      return (
        <>
          <span className="cvg-state cvg-state-wide">
            <i className="cvg-square" data-state={detail.state} />
            {DATA_LABELS[detail.state]}
          </span>
          {detail.objective ? (
            <ObjectLink
              id={detail.objective}
              className="cvg-n cut"
              tabIndex={tabIndex}
            >
              {summaries.get(detail.objective)?.name}
            </ObjectLink>
          ) : null}
        </>
      );
    case "status":
      return (
        <span className="cvg-statuses">
          {detail.platforms.map(({ name, status }) => (
            <span key={name} className="tel-system">
              <PlatformLogo platform={name} size={16} decorative />
              {platformLabel(name)}
              <span className="mut">{statusText(status)}</span>
            </span>
          ))}
        </span>
      );
    case "day":
      return detail.day ? (
        <time className="num" dateTime={detail.day}>
          {dayText(detail.day)}
        </time>
      ) : (
        <span className="wv-zero">no date</span>
      );
  }
}
