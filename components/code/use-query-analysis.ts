"use client";

import { useEffect, useState } from "react";
import { useCatalog } from "@/components/explorer/explorer-state";
import type { LspClient } from "@/lib/lsp/client";
import type { Analysis } from "@/lib/lsp/protocol";

/** A query analysed on its own: the server, once up, and its tokens (no findings). */
export interface QueryAnalysis {
  lsp: LspClient | null;
  analysis: Analysis | null;
}

/**
 * `text` opened on the language server as a standalone `languageId` document. Only its
 * tokens are kept: a standalone query, such as an example, can be a fragment, and its
 * findings would be noise. Nothing happens when `languageId` is null.
 */
export function useQueryAnalysis(
  uri: string,
  languageId: string | null,
  text: string,
): QueryAnalysis {
  const { summaries } = useCatalog();
  const key = `${uri} ${languageId} ${text}`;
  const [state, setState] = useState<{ key: string } & QueryAnalysis>({
    key,
    lsp: null,
    analysis: null,
  });

  useEffect(() => {
    if (!languageId) return;
    let cancelled = false;
    (async () => {
      const { languageServer } = await import("@/lib/lsp/browser");
      const lsp = await languageServer(summaries.values());
      if (!lsp || cancelled) return;
      const analysis = await lsp.analyse(uri, languageId, text);
      if (!cancelled) {
        setState({
          key,
          lsp,
          analysis: { tokens: analysis.tokens, diagnostics: [] },
        });
      }
    })().catch(() => {
      // No server, or it failed: the panel keeps its own highlighter.
    });
    return () => {
      cancelled = true;
    };
  }, [key, uri, languageId, text, summaries]);

  return state.key === key ? state : { lsp: null, analysis: null };
}
