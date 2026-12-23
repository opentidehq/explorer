import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** `public/lsp-worker.js` run with a stand-in for the vendored module. */
const SOURCE = fs
  .readFileSync(
    path.resolve(import.meta.dirname, "../../public/lsp-worker.js"),
    "utf8",
  )
  .replace("await import(", "await load(")
  .replaceAll("import.meta.url", '"https://x.test/lsp-worker.js"');

function run(handle: (text: string) => string[], loaded: Promise<void>) {
  const posted: unknown[] = [];
  const scope: {
    onmessage?: (event: { data: unknown }) => void;
    postMessage: (message: unknown) => void;
  } = { postMessage: (message) => posted.push(message) };
  const load = async () => ({
    default: () => loaded,
    LanguageServer: class {
      handle = handle;
    },
  });
  // oxlint-disable-next-line no-new-func -- the worker is a script, not a module to import
  new Function("self", "load", SOURCE)(scope, load);
  return { posted, send: (data: unknown) => scope.onmessage!({ data }) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the language server worker", () => {
  it("answers what waited for the module in order, then what follows", async () => {
    const worker = run(
      (text) => [`re:${text}`],
      settle().then(() => {}),
    );
    worker.send("1");
    worker.send("2");
    worker.send({ not: "text" });
    await settle();
    await settle();
    worker.send("3");
    expect(worker.posted).toEqual(["re:1", "re:2", "re:3"]);
  });

  it("reports a module that cannot load once, and then stays quiet", async () => {
    const worker = run(() => [], Promise.reject(new Error("404")));
    worker.send("1");
    await settle();
    worker.send("2");
    expect(worker.posted).toEqual([{ "opentide/workerError": "404" }]);
  });

  it("reports a server that crashes once, and calls it no more", async () => {
    let calls = 0;
    const worker = run(() => {
      calls++;
      throw new Error("unreachable");
    }, Promise.resolve());
    worker.send("1");
    worker.send("2");
    await settle();
    worker.send("3");
    expect(calls).toBe(1);
    expect(worker.posted).toEqual([{ "opentide/workerError": "unreachable" }]);
  });
});
