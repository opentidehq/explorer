"use client";

import { useEffect, useState } from "react";
import { useCatalog } from "@/components/shell/explorer-state";
import type { LspClient } from "@/lib/lsp/client";
import { readerDiagnostics, type Analysis } from "@/lib/lsp/protocol";
import { objectUri } from "@/lib/lsp/uri";
import type { BundleObjectSummary, ObjectBody } from "@/lib/opentide/types";

type DocumentModule = typeof import("@/lib/lsp/object-document");

/** An object's YAML, the module that maps into it, and what the language server says of it. */
export interface ObjectAnalysis {
  /** The YAML (or, when its serialiser cannot load, JSON); null while it loads. */
  yaml: string | null;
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
  module: null,
  lsp: null,
  analysis: null,
  status: "loading",
};

const yamlCache = new WeakMap<ObjectBody, string>();

function cachedYaml(
  documents: DocumentModule,
  body: ObjectBody,
  embedded: boolean,
): string {
  let yaml = yamlCache.get(body);
  if (yaml === undefined) {
    yaml = documents.objectYaml(body, embedded);
    yamlCache.set(body, yaml);
  }
  return yaml;
}

/**
 * The object's document, analysed by the language server. Nothing is loaded until it is
 * `wanted`: then its YAML comes first; the server starts on first use, in a worker, and its
 * answer arrives later.
 */
export function useObjectAnalysis(
  summary: BundleObjectSummary,
  body: ObjectBody,
  wanted = true,
): ObjectAnalysis {
  const { summaries } = useCatalog();
  const uri = objectUri(summary);
  // Two objects can share a file, so the state names the object it was found for.
  const key = summary.uuid;
  const [state, setState] = useState<{ key: string } & ObjectState>({
    key,
    ...INITIAL,
  });

  useEffect(() => {
    if (!wanted) return;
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
      let yaml: string;
      let embedded: boolean;
      try {
        // The YAML serialiser loads only when an object's file is needed.
        documents = await import("@/lib/lsp/object-document");
        embedded = documents.isEmbeddedSignal(
          summary,
          body,
          (id) => summaries.get(id)?.type === "objective",
        );
        yaml = cachedYaml(documents, body, embedded);
      } catch {
        // Its chunk cannot load: show the object as JSON rather than nothing.
        update({ yaml: JSON.stringify(body, null, 2), status: "unavailable" });
        return;
      }
      update({ yaml, module: documents });
      if (embedded) {
        update({ status: "embedded" });
        return;
      }

      const { languageServer } = await import("@/lib/lsp/browser");
      const lsp = await languageServer(summaries.values());
      if (!lsp) {
        update({ status: "unavailable" });
        return;
      }
      if (cancelled) return;
      update({ lsp });
      const analysis = await lsp.analyse(uri, documents.OBJECT_LANGUAGE, yaml);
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
    })().catch(() => update({ status: "unavailable" }));

    return () => {
      cancelled = true;
    };
  }, [key, summary, body, summaries, uri, wanted]);

  const { key: stateKey, ...found } = state;
  return { ...(stateKey === key ? found : INITIAL), uri };
}
