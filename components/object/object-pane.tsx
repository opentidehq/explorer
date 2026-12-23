"use client";

import { nameOf } from "@/lib/explorer/catalog";
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import {
  useObjectAnalysis,
  type ObjectAnalysis,
} from "@/components/code/use-object-analysis";
import { DetectionMark } from "@/components/detection-mark";
import { ObjectFile } from "@/components/object/object-file";
import { ObjectLinks } from "@/components/object/object-links";
import {
  Platforms,
  sentence,
  type ObjectProps,
} from "@/components/object/parts";
import { ReadObjective } from "@/components/object/read-objective";
import { ReadRule } from "@/components/object/read-rule";
import { ReadSignal } from "@/components/object/read-signal";
import { ReadThreat } from "@/components/object/read-threat";
import { SearchLink } from "@/components/object/term";
import {
  RouteLink,
  useCatalog,
  useCopy,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import {
  CloseIcon,
  GraphIcon,
  LinkIcon,
  NextIcon,
  OutIcon,
  PreviousIcon,
} from "@/components/shell/icons";
import { NARROW, useMedia } from "@/components/shell/use-media";
import { detectionOf } from "@/lib/explorer/detection";
import { sourceUrl, valueQuery } from "@/lib/explorer/fields";
import { chainSteps, linkedCount } from "@/lib/explorer/links";
import { huntSearches, platformQueries } from "@/lib/explorer/queries";
import {
  hrefFor,
  inGraph,
  LIBRARY,
  openObject,
  type ObjectTab,
  type OpenObject,
} from "@/lib/explorer/route";
import { objectiveRules } from "@/lib/opentide/coverage";
import { childs } from "@/lib/opentide/graph";
import { asRecord } from "@/lib/opentide/json";
import { TYPE_LABELS } from "@/lib/opentide/type-names";
import type { BundleObjectSummary, ObjectBody } from "@/lib/opentide/types";

/** The step button that was pressed: pressing it opens another pane, whose own takes over. */
let pressed: "previous" | "next" | null = null;

/** The object before and after this one, in the order of the view beside it. */
function Steps({ id }: { id: string }) {
  const sequence = useExplorer((s) => s.sequence);
  const { openObject: open } = useExplorerActions();
  const catalog = useCatalog();
  const ref = useRef<HTMLSpanElement>(null);
  const at = sequence.indexOf(id);

  useLayoutEffect(() => {
    if (!pressed) return;
    const button = ref.current?.querySelector<HTMLButtonElement>(
      `[data-step="${pressed}"]`,
    );
    pressed = null;
    // At the end of the list the button is off, and the shell puts the focus on the pane.
    if (button && !button.disabled) button.focus({ preventScroll: true });
  }, []);

  if (at < 0 || sequence.length < 2) return null;
  const step = (which: "previous" | "next", icon: ReactNode) => {
    const to = sequence[which === "next" ? at + 1 : at - 1];
    const name = to ? nameOf(catalog, to) : null;
    const key = which === "next" ? "J" : "K";
    return (
      <button
        type="button"
        className="icon"
        data-step={which}
        disabled={!to}
        aria-label={`${sentence(which)}${name ? `: ${name}` : ""}`}
        title={name ? `${name} (${key})` : undefined}
        onClick={() => {
          if (!to) return;
          pressed = which;
          open(to, { replace: true });
        }}
      >
        {icon}
      </button>
    );
  };
  return (
    <span className="ob-steps" ref={ref}>
      {step("previous", <PreviousIcon />)}
      <span className="num mut">
        {at + 1}
        <i> of {sequence.length}</i>
      </span>
      {step("next", <NextIcon />)}
    </span>
  );
}

function Tools({ summary, open }: ObjectProps & { open: OpenObject }) {
  const { bundle } = useCatalog();
  const copy = useCopy();
  const source = sourceUrl(bundle.source, summary.path);
  // The object's own address, without the search that led its sender to it.
  const link = () =>
    new URL(hrefFor({ view: LIBRARY, open }), window.location.href).href;
  const narrow = useMedia(NARROW);
  return (
    <>
      <RouteLink
        {...inGraph("around", summary.uuid, narrow)}
        className="btn ghost ob-tool"
        title="Show in the graph (G)"
      >
        <GraphIcon />
        <span>Graph</span>
      </RouteLink>
      <button
        type="button"
        className="btn ghost ob-tool"
        title="Copy a link to this object"
        onClick={() => copy(link(), "Link copied")}
      >
        <LinkIcon />
        <span>Copy link</span>
      </button>
      <button
        type="button"
        className="btn ghost"
        title={`Copy the id ${summary.uuid}`}
        aria-label="Copy id"
        onClick={() => copy(summary.uuid, "Id copied")}
      >
        ID
      </button>
      {source ? (
        <a
          className="btn ghost ob-tool"
          href={source}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open ${summary.path} in its repository`}
        >
          <OutIcon />
          <span>Source</span>
        </a>
      ) : null}
      <RouteLink
        open={null}
        className="icon"
        aria-label="Close"
        title="Close (Esc)"
      >
        <CloseIcon />
      </RouteLink>
    </>
  );
}

/** How far detection gets for it, in words, and on what. */
function State({ summary }: Pick<ObjectProps, "summary">) {
  const { graph, summaries } = useCatalog();
  const { type, uuid: id } = summary;
  const state = detectionOf(graph, id);
  if (type === "rule") {
    const { status } = summary;
    const alike = status ? valueQuery("status", status) : null;
    return (
      <p className="ob-state">
        {alike && status ? (
          <SearchLink query={alike} show="rule">
            {sentence(status)}
          </SearchLink>
        ) : (
          "No status"
        )}
        <Platforms platforms={summary.platforms} />
      </p>
    );
  }
  const objectives = type === "threat" ? childs(graph, id) : [id];
  const rules = [
    ...new Set(objectives.flatMap((o) => objectiveRules(graph, o).direct)),
  ];
  const platforms = [
    ...new Set(rules.flatMap((rule) => summaries.get(rule)?.platforms ?? [])),
  ];
  const words = {
    none: "Nothing watches for this yet",
    objective:
      type === "threat"
        ? "An objective watches for it, no rule yet"
        : "No rule looks for it yet",
    rule:
      type === "objective"
        ? "Rules look for it"
        : type === "signal"
          ? "A rule looks for it"
          : "Detected by a rule",
  }[state];
  return (
    <p className="ob-state" data-state={state}>
      <DetectionMark state={state} decorative />
      {state === "rule" && rules.length > 1 && type !== "signal"
        ? type === "threat"
          ? `Detected by ${rules.length} rules`
          : `${rules.length} rules look for it`
        : words}
      {state === "rule" ? <Platforms platforms={platforms} /> : null}
    </p>
  );
}

const READ = {
  threat: ReadThreat,
  objective: ReadObjective,
  signal: ReadSignal,
};

function Read({
  document,
  ...object
}: ObjectProps & { document: ObjectAnalysis }) {
  const { type } = object.summary;
  if (type === "rule") return <ReadRule {...object} document={document} />;
  const Page = READ[type];
  return <Page {...object} />;
}

const EMPTY: ObjectBody = {};

/** One object beside the view: its page, its links and its file. */
export function ObjectPane({ open }: { open: OpenObject }) {
  const catalog = useCatalog();
  const summary = catalog.summaries.get(open.id);
  if (!summary) {
    return (
      <p className="empty">
        This library lists no object with the id <code>{open.id}</code>.
      </p>
    );
  }
  return (
    <OpenedObject
      open={open}
      summary={summary}
      body={asRecord(catalog.bundle.flatIndex[open.id]) ?? EMPTY}
    />
  );
}

function OpenedObject({
  open,
  summary,
  body,
}: {
  open: OpenObject;
  summary: BundleObjectSummary;
  body: ObjectBody;
}) {
  const catalog = useCatalog();
  const { tab, line } = open;
  const ref = useRef<HTMLElement>(null);
  const steps = useMemo(
    () => chainSteps(catalog, summary.uuid),
    [catalog, summary.uuid],
  );
  // The language server starts for a query to read, or for the file itself.
  const queried = useMemo(
    () =>
      summary.type === "rule" &&
      (huntSearches(body).length > 0 ||
        Object.keys(asRecord(body["configurations"]) ?? {}).some(
          (platform) => platformQueries(body, platform).length > 0,
        )),
    [summary.type, body],
  );
  const document = useObjectAnalysis(summary, body, queried || tab === "file");

  // The pane outlives what is open in it: each object, and each tab, starts at its top.
  useLayoutEffect(() => {
    ref.current?.closest(".pane")?.scrollTo?.({ top: 0 });
  }, [tab]);

  const found = document.analysis?.diagnostics.length;
  const count = linkedCount(steps);
  const link = (to: ObjectTab, label: string, n?: number) => (
    <RouteLink
      open={openObject(summary.type, summary.uuid, { tab: to })}
      aria-current={tab === to ? "page" : undefined}
    >
      {label}
      {n ? <span className="n">{n}</span> : null}
    </RouteLink>
  );
  return (
    <article className="ob" ref={ref} aria-labelledby="ob-name">
      <header className="ob-head">
        <div className="toolbar-row ob-bar">
          <span className="ob-type">{TYPE_LABELS[summary.type]}</span>
          <Steps id={summary.uuid} />
          <span className="spacer" />
          <Tools summary={summary} body={body} open={open} />
        </div>
        <h1 id="ob-name" title={summary.name}>
          {summary.name || summary.uuid}
        </h1>
        <State summary={summary} />
        <nav className="tabs ob-tabs" aria-label={`This ${summary.type}`}>
          {link("read", "Read")}
          {link("links", "Links", count)}
          {link("file", "File", found)}
        </nav>
      </header>
      {tab === "read" ? (
        <Read summary={summary} body={body} document={document} />
      ) : tab === "links" ? (
        <ObjectLinks id={summary.uuid} steps={steps} />
      ) : (
        <ObjectFile summary={summary} document={document} line={line} />
      )}
    </article>
  );
}
