"use client";

import { useMemo, useState } from "react";
import { CodePanel } from "@/components/code/code-panel";
import { Findings, severityCounts } from "@/components/code/findings";
import type { ObjectAnalysis } from "@/components/code/use-object-analysis";
import {
  ObjectLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import type { ObjectProps } from "@/components/object/parts";
import { signalObjective } from "@/lib/opentide/graph";

/** What the language server says about the file, in a line; never in the way of the file. */
function Verdict({
  document: { status, analysis, lsp, module },
  id,
}: {
  document: ObjectAnalysis;
  id: string;
}) {
  const { graph } = useCatalog();
  const checker = lsp?.engine ? `opentide ${lsp.engine}` : "opentide";
  if (status === "embedded") {
    const objective = signalObjective(graph, id);
    const body = objective ? graph.flatIndex[objective] : undefined;
    // The signal's own line in the file it is part of.
    const line =
      module && body
        ? module
            .objectYaml(body, false)
            .split("\n")
            .findIndex((text) => text.includes(id)) + 1
        : 0;
    return objective ? (
      <>
        This signal is part of its objective&apos;s file and is checked there.{" "}
        <ObjectLink id={objective} tab="file" line={line || null}>
          Open that file
        </ObjectLink>
      </>
    ) : (
      <>This signal is part of an objective&apos;s file.</>
    );
  }
  if (status === "unavailable") {
    return (
      <>
        Not checked: this page has no language server.{" "}
        <code>opentide validate</code> checks the library.
      </>
    );
  }
  if (!analysis) return <>Checking the file</>;
  return analysis.diagnostics.length ? (
    <>
      {severityCounts(analysis.diagnostics)} from {checker}
    </>
  ) : (
    <>{checker} finds nothing wrong with the schema, references or queries</>
  );
}

/**
 * The object's file, as the library's export has it: the document the language server reads,
 * with its colours, its findings on their lines and its cards. `line` is one-based.
 */
export function ObjectFile({
  summary,
  document,
  line,
}: Pick<ObjectProps, "summary"> & {
  document: ObjectAnalysis;
  line: number | null;
}) {
  const { openObject } = useExplorerActions();
  const [reveal, setReveal] = useState(0);
  const { yaml, module, analysis, lsp, uri } = document;
  const panel = useMemo(
    () => (analysis && module ? module.wholeDocument(analysis) : null),
    [analysis, module],
  );
  return (
    <div className="ob-file">
      <p className="ob-verdict" role="status">
        <Verdict document={document} id={summary.uuid} />
      </p>
      {panel?.diagnostics.length ? (
        <Findings
          diagnostics={panel.diagnostics}
          onLine={(found) => {
            openObject(summary.uuid, {
              tab: "file",
              line: found + 1,
              replace: true,
            });
            // The line can be the one that is marked already, out of sight.
            setReveal((n) => n + 1);
          }}
        />
      ) : null}
      {yaml === null ? (
        <p className="ob-none">Opening the file</p>
      ) : (
        <CodePanel
          code={yaml}
          language="yaml"
          label={`File of ${summary.name}`}
          title={
            <span className="ob-path" title={summary.path}>
              {summary.path ?? `${summary.uuid}.yaml`}
            </span>
          }
          analysis={panel}
          hover={lsp ? (position) => lsp.hover(uri, position) : null}
          markedLine={line === null ? null : line - 1}
          reveal={reveal}
        />
      )}
    </div>
  );
}
