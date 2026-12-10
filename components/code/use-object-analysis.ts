"use client";

import { useEffect, useState } from "react";
import { useCatalog } from "@/components/explorer/explorer-state";
import type { LspClient } from "@/lib/lsp/client";
import { readerDiagnostics, type Analysis } from "@/lib/lsp/protocol";
import { objectUri } from "@/lib/lsp/uri";
import type { BundleObjectSummary, ObjectBody } from "@/lib/opentide/types";

type DocumentModule = typeof import("@/lib/lsp/object-document");

/** An object's YAML, the module that maps into it, and what the language server says of it. */
export interface ObjectAnalysis {
  /** The YAML (or, when its serialiser cannot load, JSON); null while it loads. */
  yaml: string | null;
  /** Whether it is a signal an objective embeds (shown without the bundle's fields). */
  embedded: boolean;
  /** The document's URI on the server. */
  uri: string;
  /** The mapping helpers, once loaded. */
  module: DocumentModule | null;
  /** The server, once it is up; null while it starts and when this build has none. */
  lsp: LspClient | null;
  /** Tokens and findings for `yaml`; null until they arrive. */
  analysis: Analysis | null;
  /**
   * `unavailable`: this build has no language server, or it failed. `embedded`: a signal
   * that is part of its objective's file, checked with it rather than on its own.
   */
  status: "loading" | "ready" | "unavailable" | "embedded";
}

type ObjectState = Omit<ObjectAnalysis, "uri">;

const INITIAL: ObjectState = {
  yaml: null,
  embedded: false,
  module: null,
  lsp: null,
  analysis: null,
  status: "loading",
};

const yamlCache = new WeakMap<ObjectBody, Map<boolean, string>>();

function cachedYaml(
  documents: DocumentModule,
  body: ObjectBody,
  embedded: boolean,
): string {
  let byEmbedded = yamlCache.get(body);
  if (!byEmbedded) yamlCache.set(body, (byEmbedded = new Map()));
  let yaml = byEmbedded.get(embedded);
  if (yaml === undefined) {
    yaml = documents.objectYaml(body, embedded);
    byEmbedded.set(embedded, yaml);
  }
  return yaml;
}

/**
 * The object's document, analysed by the language server when `analyse` is on. Its YAML
 * loads first; the server starts on first use, in a worker, and its answer arrives later.
 */
export function useObjectAnalysis(
  summary: BundleObjectSummary,
  body: ObjectBody,
  analyse = true,
): ObjectAnalysis {
  const { summaries } = useCatalog();
  const uri = objectUri(summary);
  // What the effect found, for the object and mode it ran for: a newer object starts over.
  const key = `${uri} ${analyse}`;
  const [state, setState] = useState<{ key: string } & ObjectState>({
    key,
    ...INITIAL,
  });

  useEffect(() => {
    let cancelled = false;
    const update = (next: Partial<ObjectState>) => {
      if (cancelled) return;
      setState((previous) =>
        previous.key === key
          ? { ...previous, ...next }
          : { key, ...INITIAL, ...next },
      );
    };

    (async () => {
      let documents: DocumentModule;
      try {
        // The YAML serialiser loads only when an object is opened.
        documents = await import("@/lib/lsp/object-document");
      } catch {
        // Its chunk cannot load: show the object as JSON rather than a skeleton.
        update({ yaml: JSON.stringify(body, null, 2), status: "unavailable" });
        return;
      }
      const embedded = documents.isEmbeddedSignal(
        summary,
        body,
        (id) => summaries.get(id)?.type === "objective",
      );
      const yaml = cachedYaml(documents, body, embedded);
      update({ yaml, embedded, module: documents });
      if (embedded) {
        update({ status: "embedded" });
        return;
      }
      if (!analyse) return;

      const { languageServer } = await import("@/lib/lsp/browser");
      const lsp = await languageServer(summaries.values());
      if (!lsp) {
        update({ status: "unavailable" });
        return;
      }
      update({ lsp });
      try {
        const analysis = await lsp.analyse(
          uri,
          documents.OBJECT_LANGUAGE,
          yaml,
        );
        update({
          analysis: {
            ...analysis,
            diagnostics: readerDiagnostics(
              analysis.diagnostics,
              Boolean(summary.path),
            ),
          },
          status: "ready",
        });
      } catch {
        update({ status: "unavailable" });
      }
    })().catch(() => update({ status: "unavailable" }));

    return () => {
      cancelled = true;
    };
  }, [key, summary, body, summaries, uri, analyse]);

  const { key: stateKey, ...found } = state;
  return { ...(stateKey === key ? found : INITIAL), uri };
}
