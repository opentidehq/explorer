"use client";

import { useEffect, useState } from "react";
import { ExplorerShell } from "@/components/shell/explorer-shell";
import { ExplorerProvider } from "@/components/shell/explorer-state";
import { Mark } from "@/components/shell/icons";
import { loadCatalog, type CatalogPayload } from "@/lib/data/catalog";
import { buildCatalog, type Catalog } from "@/lib/explorer/catalog";

// Start fetching as soon as this module evaluates, before React hydrates. The layout also
// preloads the files, so the request is usually already in flight.
let pending: Promise<CatalogPayload> | null =
  typeof window === "undefined" ? null : loadCatalog();

type LoadState =
  | { stage: "loading" }
  | { stage: "ready"; catalog: Catalog }
  | { stage: "error"; message: string };

/**
 * Every page of the site: the address says which. `title` and `lead` are what the page is
 * about, drawn in the static HTML until the library has loaded.
 */
export function ExplorerApp({
  title,
  lead,
}: {
  title: string;
  lead?: string | null;
}) {
  const [state, setState] = useState<LoadState>({ stage: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const payload = await (pending ??= loadCatalog());
        if (cancelled) return;
        const catalog = buildCatalog(
          payload.bundle,
          payload.vocabIndex,
          payload.visibility,
        );
        setState({ stage: "ready", catalog });
      } catch (error) {
        pending = null;
        if (cancelled) return;
        setState({
          stage: "error",
          message:
            error instanceof Error
              ? error.message
              : "The library's data could not be read.",
        });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (state.stage === "ready") {
    return (
      <ExplorerProvider catalog={state.catalog}>
        <ExplorerShell />
      </ExplorerProvider>
    );
  }

  return (
    <main className="opening">
      <div className="wrap">
        <p className="brand">
          <Mark />
          opentide
        </p>
        <h1>{title}</h1>
        {state.stage === "error" ? (
          <div role="alert">
            <p>The library could not be loaded: {state.message}</p>
            <button
              type="button"
              className="btn sun"
              onClick={() => {
                setState({ stage: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            {lead ? <p>{lead}</p> : null}
            <p className="opening-status" role="status">
              Loading the library
            </p>
          </>
        )}
      </div>
    </main>
  );
}
