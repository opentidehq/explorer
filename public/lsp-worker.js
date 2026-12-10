/**
 * The opentide language server in a module worker: each message the page posts is one
 * JSON-RPC message as JSON text, and each message this worker posts back is one from the
 * server, in order (the `serveLanguageServer` contract of `@opentide/lsp-worker`).
 *
 * The server and its module are vendored into `lsp/` next to this file by
 * `scripts/fetch-lsp.mjs`. Messages that arrive while the module compiles wait in order.
 * If it cannot load, the worker posts `{ "opentide/workerError": message }` once and
 * answers nothing more; the page then keeps its own highlighter.
 */
/* eslint-env worker */

const queue = [];
let server = null;
let failed = false;

function serve(text) {
  if (failed) return;
  let replies;
  try {
    replies = server.handle(text);
  } catch (error) {
    failed = true;
    self.postMessage({
      "opentide/workerError": String(
        error && error.message ? error.message : error,
      ),
    });
    return;
  }
  for (const reply of replies) self.postMessage(reply);
}

self.onmessage = (event) => {
  if (typeof event.data !== "string") return;
  if (server) serve(event.data);
  else queue.push(event.data);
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
    for (const text of queue.splice(0)) serve(text);
  } catch (error) {
    failed = true;
    self.postMessage({
      "opentide/workerError": String(
        error && error.message ? error.message : error,
      ),
    });
  }
})();
