"use client";

import { useMemo } from "react";
import { ArrowUpRight } from "lucide-react";
import { useCatalog, useExplorer } from "@/components/explorer/explorer-state";
import { CodePanel } from "@/components/code/code-panel";
import { useObjectAnalysis } from "@/components/code/use-object-analysis";
import { sourceUrl } from "@/lib/explorer/fields";
import type { BundleObjectSummary, ObjectBody } from "@/lib/opentide/types";

/**
 * The object as YAML, in a deep-tide panel, with a link to the file at the bundle's commit.
 * It is the document the language server analyses: its tokens, findings and hovers show here.
 */
export function ObjectFile({
  summary,
  body,
}: {
  summary: BundleObjectSummary;
  body: ObjectBody;
}) {
  const { bundle } = useCatalog();
  const reveal = useExplorer((s) => s.revealLine);
  const { yaml, embedded, module, lsp, analysis, uri } = useObjectAnalysis(
    summary,
    body,
  );

  const panel = useMemo(
    () => (analysis && module ? module.wholeDocument(analysis) : null),
    [analysis, module],
  );

  const url = sourceUrl(bundle.source, summary.path);
  const caption = summary.path
    ? `${summary.path}${embedded ? " · objective.signals[]" : ""}`
    : `${summary.type}::${summary.uuid}`;

  if (yaml == null) {
    return (
      <div
        className="h-64 rounded-2xl bg-code/90 motion-safe:animate-pulse"
        aria-hidden
      />
    );
  }

  return (
    <CodePanel
      code={yaml}
      language="yaml"
      caption={caption}
      lineNumbers
      maxHeight="none"
      analysis={panel}
      hover={lsp ? (position) => lsp.hover(uri, position) : null}
      revealLine={reveal?.line ?? null}
      key={reveal?.nonce ?? 0}
      aside={
        url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-code-dim transition-colors hover:bg-white/10 hover:text-code-ink"
          >
            github <ArrowUpRight className="size-3" aria-hidden />
          </a>
        ) : null
      }
    />
  );
}
