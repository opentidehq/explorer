import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { languageServer, resetLanguageServer } from "./browser";

/** A worker whose server answers `initialize`, or never answers anything (`dead`). */
class FakeWorker {
  static created = 0;
  static dead = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  constructor() {
    FakeWorker.created++;
  }
  postMessage(text: string) {
    const message = JSON.parse(text) as { id?: number; method: string };
    if (message.method === "initialize") {
      queueMicrotask(() => {
        if (FakeWorker.dead) {
          this.onerror?.({ message: "the module failed to compile" });
        } else {
          this.onmessage?.({
            data: JSON.stringify({
              jsonrpc: "2.0",
              id: message.id,
              result: { capabilities: {} },
            }),
          });
        }
      });
    }
  }
  terminate() {}
}

const summaries = [
  {
    uuid: "u",
    type: "rule" as const,
    name: "R",
    schema: "rule::1.0",
    techniques: [],
    actors: [],
    relatedCount: 0,
    platforms: [],
  },
];

beforeEach(() => {
  FakeWorker.created = 0;
  FakeWorker.dead = false;
  vi.stubGlobal("window", {});
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  resetLanguageServer();
  vi.unstubAllGlobals();
});

describe("languageServer", () => {
  it("starts one server for every caller", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    const [a, b] = await Promise.all([
      languageServer(summaries),
      languageServer(summaries),
    ]);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(FakeWorker.created).toBe(1);
  });

  it("is null for a build without the server, and does not ask again", async () => {
    const fetch = vi.fn<() => Promise<Response>>(
      async () => new Response("", { status: 404 }),
    );
    vi.stubGlobal("fetch", fetch);
    expect(await languageServer(summaries)).toBeNull();
    expect(await languageServer(summaries)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(FakeWorker.created).toBe(0);
  });

  it("tries again after a start that failed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    FakeWorker.dead = true;
    expect(await languageServer(summaries)).toBeNull();
    FakeWorker.dead = false;
    expect(await languageServer(summaries)).not.toBeNull();
    expect(FakeWorker.created).toBe(2);
  });

  it("replaces a server that failed since it started", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    const first = await languageServer(summaries);
    first!.dispose();
    const second = await languageServer(summaries);
    expect(second).not.toBe(first);
    expect(second?.failed).toBeNull();
  });

  it("replaces a failed server once, however many callers ask", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    const first = await languageServer(summaries);
    first!.dispose();
    const [a, b] = await Promise.all([
      languageServer(summaries),
      languageServer(summaries),
    ]);
    expect(a).not.toBe(first);
    expect(b).toBe(a);
    expect(FakeWorker.created).toBe(2);
  });

  it("asks again after a server error", async () => {
    const fetch = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockImplementation(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    expect(await languageServer(summaries)).toBeNull();
    expect(await languageServer(summaries)).not.toBeNull();
  });

  it("stops downloading a module that never starts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    FakeWorker.dead = true;
    for (let i = 0; i < 6; i++) {
      expect(await languageServer(summaries)).toBeNull();
    }
    expect(FakeWorker.created).toBe(3);
  });
});
