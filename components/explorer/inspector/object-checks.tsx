"use client";

import { useExplorerActions } from "@/components/explorer/explorer-state";
import { useObjectAnalysis } from "@/components/code/use-object-analysis";
import {
  SEVERITY_LABEL,
  severityOf,
  sortDiagnostics,
  type Diagnostic,
} from "@/lib/lsp/protocol";
import type { BundleObjectSummary, ObjectBody } from "@/lib/opentide/types";

/** A finding's field path (`configurations.sentinel.query`), when the server gives one. */
export function fieldPath(diagnostic: Diagnostic): string | null {
  const path = diagnostic.data?.field_path;
  if (!Array.isArray(path) || !path.length) return null;
  return path
    .map((part, i) =>
      typeof part === "number" ? `[${part}]` : i === 0 ? part : `.${part}`,
    )
    .join("");
}

/** How many findings of each severity, worst first, for a heading. */
export function severityCounts(diagnostics: Diagnostic[]): string {
  const counts = new Map<string, number>();
  for (const d of sortDiagnostics(diagnostics)) {
    const label = SEVERITY_LABEL[severityOf(d)];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts]
    .map(
      ([label, n]) =>
        `${n} ${label}${n === 1 ? "" : label === "info" ? "" : "s"}`,
    )
    .join(" · ");
}

/**
 * What the opentide language server finds in the object: its schema, references and every
 * embedded query, checked as `opentide validate` and the editors check them. A click opens
 * the File tab at the finding's line.
 */
export function ObjectChecks({
  summary,
  body,
}: {
  summary: BundleObjectSummary;
  body: ObjectBody;
}) {
  const actions = useExplorerActions();
  const { analysis, status, lsp } = useObjectAnalysis(summary, body);

  if (status === "embedded") {
    return (
      <p className="text-[13px] text-subtle">
        This signal is part of its objective&apos;s file: the language server
        checks it there. Open the objective&apos;s checks.
      </p>
    );
  }
  if (status === "unavailable") {
    return (
      <p className="text-[13px] text-subtle">
        This build has no language server, so the object is not checked here.
        Run <code className="font-mono text-[12px]">opentide validate</code> on
        the corpus.
      </p>
    );
  }
  if (!analysis) {
    return (
      <div className="space-y-2" aria-busy="true">
        <p className="text-[13px] text-subtle">
          Checking with the language server…
        </p>
        <div
          className="h-24 rounded-xl bg-sunken motion-safe:animate-pulse"
          aria-hidden
        />
      </div>
    );
  }

  const findings = sortDiagnostics(analysis.diagnostics);
  const engine = lsp?.engine ? `opentide ${lsp.engine}` : "opentide";

  return (
    <section aria-label="Checks" className="space-y-3">
      <p className="text-[12.5px] text-subtle">
        {findings.length
          ? `${severityCounts(findings)} from the ${engine} language server.`
          : `No findings: the ${engine} language server checked the schema, references and queries.`}
      </p>
      {findings.length ? (
        <ul className="space-y-1.5">
          {findings.map((finding, i) => {
            const label = SEVERITY_LABEL[severityOf(finding)];
            const path = fieldPath(finding);
            const line = finding.range.start.line;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => actions.revealInFile(line)}
                  className="flex w-full items-start gap-2.5 rounded-lg border border-line px-3 py-2 text-left transition-colors hover:bg-hover"
                >
                  <span className={`lsp-badge lsp-badge-${label}`}>
                    {label}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-ink">
                      {finding.message}
                    </span>
                    <span className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[10.5px] text-subtle">
                      {finding.code !== undefined ? (
                        <span>{String(finding.code)}</span>
                      ) : null}
                      <span>line {line + 1}</span>
                      {path ? <span className="truncate">{path}</span> : null}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
