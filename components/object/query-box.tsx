"use client";

import { useMemo, type ReactNode } from "react";
import { CodePanel } from "@/components/code/code-panel";
import { Findings } from "@/components/code/findings";
import type { ObjectAnalysis } from "@/components/code/use-object-analysis";
import { useExplorerActions } from "@/components/shell/explorer-state";
import type { RuleQuery } from "@/lib/explorer/queries";
import { severityOf } from "@/lib/lsp/protocol";

/** A longer query opens at this height, so what follows it is not a long way down. */
const QUERY_LINES = 60;

/**
 * A query of a rule, read where it stands in the rule's analysed YAML: the language server's
 * colours, cards and findings for it are the same here as in the File tab.
 */
export function QueryBox({
  id,
  query,
  document,
  label,
  title,
  note,
}: {
  id: string;
  query: RuleQuery;
  document: ObjectAnalysis;
  label: string;
  title: ReactNode;
  note?: ReactNode;
}) {
  const { openObject } = useExplorerActions();
  const { yaml, module, analysis, lsp, uri } = document;
  const panel = useMemo(() => {
    if (!yaml || !module || !analysis) return null;
    const map = module.mapValueLines(yaml, query.path, query.text);
    const projected = map ? module.projectAnalysis(analysis, map) : null;
    // A query the server reads only as a block of text has one colour from it: the
    // explorer's own highlighter says more.
    const read = projected?.tokens.some(({ type }) => type !== "string");
    return read || projected?.diagnostics.length ? projected : null;
  }, [yaml, module, analysis, query]);
  // Notes and hints are for whoever edits the file; its reader needs what is wrong.
  const problems = panel?.diagnostics.filter((d) => severityOf(d) <= 2) ?? [];
  return (
    <CodePanel
      code={query.text}
      language="query"
      label={label}
      title={title}
      note={note}
      analysis={panel}
      hover={lsp && panel ? (position) => lsp.hover(uri, position) : null}
      collapseAfter={QUERY_LINES}
    >
      {panel && problems.length ? (
        <Findings
          diagnostics={problems}
          onLine={(line) =>
            openObject(id, {
              tab: "file",
              line: panel.toDocument({ line, character: 0 }).line + 1,
            })
          }
        />
      ) : null}
    </CodePanel>
  );
}
