/**
 * The check of the whole corpus as the explorer runs it: one per catalog, kept outside the
 * view, so leaving the view neither stops a run nor loses what it found.
 */
import type { Catalog } from "@/lib/explorer/catalog";
import { createStore, type Store } from "@/lib/explorer/store";
import { languageServer } from "./browser";
import {
  CheckCancelled,
  checkCorpus,
  loadResult,
  saveResult,
  type CorpusResult,
} from "./corpus-check";
import { OBJECT_LANGUAGE } from "./uri";

export interface CheckState {
  phase:
    | "idle"
    /** The language server is loading. */
    | "starting"
    | "running"
    /** This build has no language server. */
    | "unavailable"
    | "failed";
  done: number;
  total: number;
  /** Why it failed. */
  message: string | null;
  /** The last whole run. */
  result: CorpusResult | null;
  /** What the run in progress, or one that stopped early, has found so far. */
  partial: CorpusResult["findings"] | null;
}

export interface CheckRun {
  store: Store<CheckState>;
  start: () => Promise<void>;
  cancel: () => void;
}

/** Findings are published this often: grouping thousands after each batch would stutter. */
const PUBLISH_MS = 250;

function createCheckRun(catalog: Catalog): CheckRun {
  const { bundle } = catalog;
  const generatedAt = bundle.generatedAt ?? "";
  const store = createStore<CheckState>({
    phase: "idle",
    done: 0,
    total: 0,
    message: null,
    result: loadResult(generatedAt),
    partial: null,
  });
  let controller: AbortController | null = null;

  async function start() {
    controller?.abort();
    const abort = new AbortController();
    controller = abort;
    // A run that was replaced or cancelled leaves the state to the one after it.
    const current = () => controller === abort && !abort.signal.aborted;
    store.set({
      phase: "starting",
      done: 0,
      total: 0,
      message: null,
      partial: null,
    });
    try {
      const lsp = await languageServer(bundle.summaries);
      if (!current()) return;
      if (!lsp) {
        store.set({ phase: "unavailable" });
        return;
      }
      await lsp.ready;
      const { corpusTargets } = await import("./object-document");
      if (!current()) return;
      const targets = corpusTargets(
        bundle.summaries,
        bundle.flatIndex,
        (id) => catalog.summaries.get(id)?.type === "objective",
      );
      let published = -Infinity;
      const result = await checkCorpus(lsp, targets, {
        generatedAt,
        languageId: OBJECT_LANGUAGE,
        // Each open document is checked again as another opens or closes: one at a time
        // takes half as long in a library of a thousand objects.
        batchSize: 1,
        signal: abort.signal,
        onProgress: (done, total, findings) => {
          if (!current()) return;
          const now = performance.now();
          const due = done === total || now - published >= PUBLISH_MS;
          if (due) published = now;
          store.set({
            phase: "running",
            done,
            total,
            ...(due ? { partial: { ...findings } } : {}),
          });
        },
      });
      if (!current()) return;
      saveResult(result);
      store.set({ phase: "idle", result, partial: null });
    } catch (error) {
      if (!current() || error instanceof CheckCancelled) return;
      store.set({
        phase: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (controller === abort) controller = null;
    }
  }

  return {
    store,
    start,
    cancel() {
      controller?.abort();
      controller = null;
      // After a whole run, its result is the better answer than half of the next one.
      store.set(({ result }) => ({
        phase: "idle",
        ...(result ? { partial: null } : {}),
      }));
    },
  };
}

const runs = new WeakMap<Catalog, CheckRun>();

export function checkRunOf(catalog: Catalog): CheckRun {
  let run = runs.get(catalog);
  if (!run) runs.set(catalog, (run = createCheckRun(catalog)));
  return run;
}
