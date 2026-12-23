/**
 * The page's one language server: started lazily, in a module worker, the first time an
 * object with code is opened, and never on the critical path. A build without the vendored
 * server (`public/lsp/manifest.json` missing) has none, and the code panels keep their own
 * highlighter.
 */
import { basePath } from "@/lib/explorer/url-state";
import type { BundleObjectSummary } from "@/lib/opentide/types";
import {
  LspClient,
  WORKER_ERROR,
  type LspPort,
  type WorkspaceObject,
} from "./client";

let client: Promise<LspClient | null> | null = null;
/** This build has no language server: never ask again. */
let missing = false;
/**
 * Starts that failed in a row. A build whose module is broken, or a browser that cannot run
 * it, would otherwise download 14 MB again for every object opened.
 */
let failedStarts = 0;
const MAX_FAILED_STARTS = 3;

/** The workspace the server indexes: every object the bundle summarises, by its metadata. */
export function workspaceObjects(
  summaries: Iterable<BundleObjectSummary>,
): WorkspaceObject[] {
  const objects: WorkspaceObject[] = [];
  for (const summary of summaries) {
    if (!summary.schema) continue;
    objects.push({
      uuid: summary.uuid,
      schema: summary.schema,
      name: summary.name,
    });
  }
  return objects;
}

async function start(
  summaries: Iterable<BundleObjectSummary>,
): Promise<LspClient | null> {
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    missing = true;
    return null;
  }
  const base = basePath();
  try {
    const manifest = await fetch(`${base}/lsp/manifest.json`, {
      cache: "no-cache",
    });
    if (!manifest.ok) {
      // A server error passes; a file that is not there stays so.
      missing = manifest.status < 500;
      return null;
    }
  } catch {
    // Offline for now.
    return null;
  }
  const worker = new Worker(`${base}/lsp-worker.js`, { type: "module" });
  const port: LspPort = {
    postMessage: (message) => worker.postMessage(message),
    onmessage: null,
    terminate: () => worker.terminate(),
  };
  worker.onmessage = (event) => port.onmessage?.({ data: event.data });
  // A worker that cannot start (no module support, blocked script) fails every request.
  worker.onerror = (event) =>
    port.onmessage?.({
      data: { [WORKER_ERROR]: event.message || "the worker failed" },
    });
  const lsp = new LspClient(port, { objects: workspaceObjects(summaries) });
  try {
    await lsp.ready;
    failedStarts = 0;
    return lsp;
  } catch {
    failedStarts += 1;
    return null;
  }
}

/**
 * The language server, or null when this build has none or it failed to start. Every call
 * shares one server. A start that failed, and a server that failed since (a panic in the
 * worker), are not kept: the next call starts a new one, up to a few times in a row.
 */
export async function languageServer(
  summaries: Iterable<BundleObjectSummary>,
): Promise<LspClient | null> {
  if (missing || failedStarts >= MAX_FAILED_STARTS) return null;
  const current = (client ??= start(summaries));
  const lsp = await current;
  if (lsp && !lsp.failed) return lsp;
  // Whoever gets here first replaces it; the others share the replacement.
  if (client === current) client = null;
  return lsp ? languageServer(summaries) : null;
}

/** Forget the server (tests). */
export function resetLanguageServer(): void {
  void client?.then((lsp) => lsp?.dispose());
  client = null;
  missing = false;
  failedStarts = 0;
}
