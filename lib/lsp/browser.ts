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
  if (typeof window === "undefined" || typeof Worker === "undefined")
    return null;
  const base = basePath();
  try {
    const manifest = await fetch(`${base}/lsp/manifest.json`, {
      cache: "no-cache",
    });
    if (!manifest.ok) return null;
  } catch {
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
    return lsp;
  } catch {
    lsp.dispose();
    return null;
  }
}

/**
 * The language server, or null when this build has none or it failed to start. Every call
 * shares the first one's server; `summaries` are read once.
 */
export function languageServer(
  summaries: Iterable<BundleObjectSummary>,
): Promise<LspClient | null> {
  client ??= start(summaries);
  return client;
}

/** Forget the server (tests). */
export function resetLanguageServer(): void {
  void client?.then((lsp) => lsp?.dispose());
  client = null;
}
