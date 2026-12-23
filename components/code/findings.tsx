"use client";

import { fieldPath } from "@/lib/lsp/corpus-check";
import {
  SEVERITY_LABEL,
  severityOf,
  sortDiagnostics,
  type Diagnostic,
} from "@/lib/lsp/protocol";

/** `2 warnings, 1 info`: how many findings of each severity, worst first. */
export function severityCounts(diagnostics: Diagnostic[]): string {
  const counts = new Map<string, number>();
  for (const d of sortDiagnostics(diagnostics)) {
    const label = SEVERITY_LABEL[severityOf(d)];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts]
    .map(
      ([label, n]) => `${n} ${label}${n === 1 || label === "info" ? "" : "s"}`,
    )
    .join(", ");
}

/** Findings, worst first; each opens its line. `line` is zero-based, as in the protocol. */
export function Findings({
  diagnostics,
  onLine,
}: {
  diagnostics: Diagnostic[];
  onLine: (line: number) => void;
}) {
  return (
    <ul className="findings">
      {sortDiagnostics(diagnostics).map((finding, i) => {
        const label = SEVERITY_LABEL[severityOf(finding)];
        const { line } = finding.range.start;
        const path = fieldPath(finding);
        return (
          <li key={i} data-s={label}>
            <button type="button" onClick={() => onLine(line)}>
              <b>{label}</b>
              <span>
                {finding.message}
                <small>
                  {finding.code === undefined ? null : (
                    <code>{String(finding.code)}</code>
                  )}
                  {path ? <code>{path}</code> : null}
                </small>
              </span>
              <i>line {line + 1}</i>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
