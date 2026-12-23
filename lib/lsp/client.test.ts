import { afterEach, describe, expect, it, vi } from "vitest";
import { LspClient, WORKER_ERROR, type LspPort } from "./client";

interface Message {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}

/** A fake server behind a port: answers as the opentide server does, in order. */
function fakeServer(options: { silent?: string[] } = {}) {
  const received: Message[] = [];
  let open = new Map<string, string>();
  const port: LspPort & { emit(message: unknown): void } = {
    onmessage: null,
    terminate: vi.fn<() => void>(),
    emit(message) {
      port.onmessage?.({
        data: typeof message === "string" ? message : JSON.stringify(message),
      });
    },
    postMessage(raw) {
      const message = JSON.parse(raw) as Message;
      received.push(message);
      if (options.silent?.includes(message.method ?? "")) return;
      const reply = (result: unknown) =>
        queueMicrotask(() =>
          port.emit({ jsonrpc: "2.0", id: message.id, result }),
        );
      const publish = (uri: string, body: string) =>
        queueMicrotask(() =>
          port.emit({
            jsonrpc: "2.0",
            method: "textDocument/publishDiagnostics",
            params: {
              uri,
              diagnostics: body.includes("bad")
                ? [
                    {
                      message: "bad",
                      severity: 1,
                      range: {
                        start: { line: 0, character: 0 },
                        end: { line: 0, character: 3 },
                      },
                    },
                  ]
                : [],
            },
          }),
        );
      const doc = message.params?.["textDocument"] as
        | { uri: string; text?: string }
        | undefined;
      switch (message.method) {
        case "initialize":
          reply({
            capabilities: {
              semanticTokensProvider: {
                legend: { tokenTypes: ["keyword", "string"] },
              },
              experimental: { opentide: { engine: "9.9.9" } },
            },
          });
          break;
        case "textDocument/didOpen":
          open.set(doc!.uri, doc!.text!);
          publish(doc!.uri, doc!.text!);
          break;
        case "textDocument/didChange": {
          const changed = (
            message.params!["contentChanges"] as Array<{ text: string }>
          )[0]!.text;
          open.set(doc!.uri, changed);
          publish(doc!.uri, changed);
          break;
        }
        case "textDocument/didClose":
          open.delete(doc!.uri);
          break;
        case "textDocument/semanticTokens/full":
          reply({ data: [0, 0, 3, 0, 0, 0, 4, 3, 1, 0] });
          break;
        case "textDocument/hover":
          reply({
            contents: {
              kind: "markdown",
              value: `hover at ${JSON.stringify(message.params!["position"])}`,
            },
          });
          break;
      }
    },
  };
  return { port, received, open: () => open, reset: () => (open = new Map()) };
}

const methods = (received: Message[]) =>
  received.map((m) => m.method ?? `reply:${m.id}`);

describe("LspClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("initializes with the workspace's objects and reads the legend", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port, {
      objects: [{ uuid: "u1", schema: "rule::1.0", name: "R" }],
    });
    expect(await client.ready).toEqual(["keyword", "string"]);
    expect(client.engine).toBe("9.9.9");
    const init = server.received[0]!;
    expect(init.method).toBe("initialize");
    expect(init.params!["initializationOptions"]).toEqual({
      workspace: { objects: [{ uuid: "u1", schema: "rule::1.0", name: "R" }] },
    });
    expect(methods(server.received)).toEqual(["initialize", "initialized"]);
  });

  it("opens a document, then changes it, returning tokens and its diagnostics", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    const first = await client.analyse(
      "file:///a.yaml",
      "opentide-yaml",
      "let 'x'",
    );
    expect(first.tokens).toEqual([
      { line: 0, start: 0, length: 3, type: "keyword" },
      { line: 0, start: 4, length: 3, type: "string" },
    ]);
    expect(first.diagnostics).toEqual([]);

    const second = await client.analyse(
      "file:///a.yaml",
      "opentide-yaml",
      "bad text",
    );
    expect(second.diagnostics.map((d) => d.message)).toEqual(["bad"]);
    const change = server.received.find(
      (m) => m.method === "textDocument/didChange",
    )!;
    expect(change.params!["textDocument"]).toEqual({
      uri: "file:///a.yaml",
      version: 2,
    });
    expect(server.open().get("file:///a.yaml")).toBe("bad text");
  });

  it("answers the same text from its cache", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    const a = client.analyse("file:///a.yaml", "opentide-yaml", "x");
    const b = client.analyse("file:///a.yaml", "opentide-yaml", "x");
    expect(b).toBe(a);
    await a;
    await client.analyse("file:///a.yaml", "opentide-yaml", "x");
    expect(
      methods(server.received).filter((m) => m === "textDocument/didOpen"),
    ).toHaveLength(1);
  });

  it("asks for hovers and closes documents", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    await client.analyse("file:///a.yaml", "opentide-yaml", "x");
    expect(
      await client.hover("file:///a.yaml", { line: 2, character: 5 }),
    ).toBe('hover at {"line":2,"character":5}');
    client.close("file:///a.yaml");
    client.close("file:///a.yaml");
    await client.ready;
    expect(server.open().size).toBe(0);
    expect(
      methods(server.received).filter((m) => m === "textDocument/didClose"),
    ).toHaveLength(1);
  });

  it("releases a transient document, unless the reader opened it too", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    const a = "file:///a.yaml";
    const b = "file:///b.yaml";
    await client.analyse(a, "opentide-yaml", "x", { transient: true });
    // The reader opens `b` first, then the check reads it; and opens `a` mid-check.
    await client.analyse(b, "opentide-yaml", "y");
    await client.analyse(b, "opentide-yaml", "y", { transient: true });
    await client.analyse(a, "opentide-yaml", "x");
    client.release(a);
    client.release(b);
    expect([...server.open().keys()].toSorted()).toEqual([a, b]);

    const c = "file:///c.yaml";
    await client.analyse(c, "opentide-yaml", "z", { transient: true });
    client.release(c);
    await client.ready;
    expect(server.open().has(c)).toBe(false);
  });

  it("acknowledges the server's own requests", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    await client.ready;
    server.port.emit({
      jsonrpc: "2.0",
      id: "r1",
      method: "client/registerCapability",
      params: {},
    });
    expect(server.received.at(-1)).toEqual({
      jsonrpc: "2.0",
      id: "r1",
      result: null,
    });
  });

  it("ignores what is not a message", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    server.port.onmessage?.({ data: "not json" });
    server.port.onmessage?.({ data: 42 });
    server.port.emit({ jsonrpc: "2.0", id: 999, result: null });
    expect(await client.ready).toHaveLength(2);
  });

  it("rejects a request the server answers with an error", async () => {
    const server = fakeServer({ silent: ["textDocument/hover"] });
    const client = new LspClient(server.port);
    await client.ready;
    const hover = client.hover("file:///a.yaml", { line: 0, character: 0 });
    await Promise.resolve();
    const id = server.received.at(-1)!.id;
    server.port.emit({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: "no such method" },
    });
    await expect(hover).rejects.toThrow("no such method");
  });

  it("fails every call once the worker reports an error, and retries nothing", async () => {
    const server = fakeServer({ silent: ["initialize"] });
    const client = new LspClient(server.port);
    server.port.onmessage?.({ data: { [WORKER_ERROR]: "no WebAssembly" } });
    await expect(client.ready).rejects.toThrow("no WebAssembly");
    expect(client.failed?.message).toContain("no WebAssembly");
    await expect(
      client.analyse("file:///a.yaml", "opentide-yaml", "x"),
    ).rejects.toThrow("no WebAssembly");
    const sent = server.received.length;
    client.close("file:///a.yaml");
    expect(server.received.length).toBe(sent);
  });

  it("waits as long as the module takes to load, but times out a request after it", async () => {
    vi.useFakeTimers();
    const server = fakeServer({ silent: ["initialize", "textDocument/hover"] });
    const client = new LspClient(server.port, { timeoutMs: 50 });
    let settled = false;
    void client.ready.then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
    // The module loaded: the server answers initialize.
    server.port.emit({ jsonrpc: "2.0", id: 1, result: { capabilities: {} } });
    expect(await client.ready).toEqual([]);
    const hover = client
      .hover("file:///a.yaml", { line: 0, character: 0 })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(60);
    expect(await hover).toEqual(new Error("textDocument/hover timed out"));
  });

  it("sends the text again as a change after a failed analysis", async () => {
    const server = fakeServer({ silent: ["textDocument/semanticTokens/full"] });
    const client = new LspClient(server.port);
    await client.ready;
    for (let i = 0; i < 2; i++) {
      const analysis = client.analyse("file:///a.yaml", "opentide-yaml", "x");
      await Promise.resolve();
      server.port.emit({
        jsonrpc: "2.0",
        id: server.received.at(-1)!.id,
        error: { code: -32603, message: "internal error" },
      });
      await expect(analysis).rejects.toThrow("internal error");
    }
    expect(
      server.received
        .filter((m) => m.method?.startsWith("textDocument/did"))
        .map((m) => [
          m.method,
          (m.params!["textDocument"] as { version: number }).version,
        ]),
    ).toEqual([
      ["textDocument/didOpen", 1],
      ["textDocument/didChange", 2],
    ]);
  });

  it("gives up a worker that has gone silent, and frees it", async () => {
    vi.useFakeTimers();
    const server = fakeServer({ silent: ["textDocument/hover"] });
    const client = new LspClient(server.port, { timeoutMs: 50 });
    await client.ready;
    const hover = client
      .hover("file:///a.yaml", { line: 0, character: 0 })
      .catch((error: unknown) => error);
    // Still at work on what came before: the request is only queued.
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(40);
      server.port.emit({ jsonrpc: "2.0", method: "$/progress", params: {} });
    }
    expect(client.failed).toBeNull();
    await vi.advanceTimersByTimeAsync(60);
    expect(await hover).toEqual(new Error("textDocument/hover timed out"));
    expect(client.failed).not.toBeNull();
    expect(server.port.terminate).toHaveBeenCalledTimes(1);
  });

  it("frees the worker when it reports an error", () => {
    const server = fakeServer({ silent: ["initialize"] });
    const client = new LspClient(server.port);
    server.port.onmessage?.({ data: { [WORKER_ERROR]: "out of memory" } });
    expect(client.failed?.message).toContain("out of memory");
    expect(server.port.terminate).toHaveBeenCalledTimes(1);
  });

  it("closes a document only after it was opened", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    const first = client.analyse("file:///a.yaml", "opentide-yaml", "x");
    client.close("file:///a.yaml");
    const second = client.analyse("file:///a.yaml", "opentide-yaml", "bad");
    await first;
    expect((await second).diagnostics).toHaveLength(1);
    expect(
      methods(server.received).filter((m) => m.startsWith("textDocument/did")),
    ).toEqual([
      "textDocument/didOpen",
      "textDocument/didClose",
      "textDocument/didOpen",
    ]);
    expect(server.open().get("file:///a.yaml")).toBe("bad");
  });

  it("closes the documents the reader left longest ago", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    for (let i = 0; i < 40; i++) {
      await client.analyse(`file:///${i}.yaml`, "opentide-yaml", "x");
      await client.analyse("file:///0.yaml", "opentide-yaml", "x");
    }
    const open = [...server.open().keys()];
    expect(open).toHaveLength(32);
    expect(open).toContain("file:///0.yaml");
    expect(open).toContain("file:///39.yaml");
    expect(open).not.toContain("file:///1.yaml");
  });

  it("answers workspace/configuration with one value per item", async () => {
    const server = fakeServer();
    const client = new LspClient(server.port);
    await client.ready;
    server.port.emit({
      jsonrpc: "2.0",
      id: 7,
      method: "workspace/configuration",
      params: { items: [{ section: "a" }, { section: "b" }] },
    });
    expect(server.received.at(-1)).toEqual({
      jsonrpc: "2.0",
      id: 7,
      result: [null, null],
    });
  });

  it("stops the worker on dispose", async () => {
    const server = fakeServer({ silent: ["textDocument/hover"] });
    const client = new LspClient(server.port);
    await client.ready;
    const hover = client.hover("file:///a.yaml", { line: 0, character: 0 });
    client.dispose();
    await expect(hover).rejects.toThrow("stopped");
    expect(server.port.terminate).toHaveBeenCalled();
  });
});
