/**
 * The opentide language server in a module worker: each message the page posts is one
 * JSON-RPC message as JSON text, and each message this worker posts back is one from the
 * server, in order (the `serveLanguageServer` contract of `@opentide/lsp-worker`).
 *
 * The server and its module are vendored into `lsp/` next to this file by
 * `scripts/fetch-lsp.mjs`. Messages that arrive while the module compiles wait in order.
 * If it cannot load, the worker posts `{ "opentide/workerError": message }` once and
 * answers nothing more; the page then stops it and keeps its own highlighter.
 */

/** Messages waiting for the server; null once it runs, or never will. */
let queue = [];
let server = null;

function fail(error) {
  server = null;
  queue = null;
  self.postMessage({
    "opentide/workerError": String(error?.message ?? error),
  });
}

function serve(text) {
  try {
    for (const reply of server.handle(text)) self.postMessage(reply);
  } catch (error) {
    fail(error);
  }
}

self.onmessage = ({ data }) => {
  if (typeof data !== "string") return;
  if (server) serve(data);
  else queue?.push(data);
};

(async () => {
  try {
    const glue = await import(
      new URL("./lsp/opentide_wasm.js", import.meta.url).href
    );
    await glue.default({
      module_or_path: new URL("./lsp/opentide_wasm_bg.wasm", import.meta.url),
    });
    server = new glue.LanguageServer();
  } catch (error) {
    fail(error);
    return;
  }
  const waiting = queue;
  queue = null;
  for (const text of waiting) {
    if (server) serve(text);
  }
})();
