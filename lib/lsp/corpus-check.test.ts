import { describe, expect, it } from "vitest";
import {
  CheckCancelled,
  checkCorpus,
  loadResult,
  objectsAtLeast,
  saveResult,
  summariseByCode,
  type CheckTarget,
  type CorpusResult,
} from "./corpus-check";
import type { Analysis, Diagnostic } from "./protocol";

function diag(
  code: string,
  severity: 1 | 2 | 3 | 4,
  path?: string[],
): Diagnostic {
  return {
    code,
    severity,
    message: `${code} here`,
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    ...(path ? { data: { field_path: path } } : {}),
  };
}

function target(uuid: string, knownPath = true): CheckTarget {
  return {
    uuid,
    uri: `file:///explorer/objects/rules/${uuid}.yaml`,
    text: () => uuid,
    knownPath,
  };
}

function fakeServer(
  answers: Record<string, Diagnostic[]>,
  readerOpen: string[] = [],
) {
  // uri -> whether only the check uses it
  const open = new Map<string, boolean>(readerOpen.map((uri) => [uri, false]));
  const log: string[] = [];
  return {
    log,
    engine: "1.2.0" as string | null,
    failed: null as Error | null,
    analyse: async (
      uri: string,
      _language: string,
      text: string,
      options: { transient?: boolean } = {},
    ): Promise<Analysis> => {
      log.push(`analyse ${text}`);
      open.set(uri, (open.get(uri) ?? true) && Boolean(options.transient));
      return { tokens: [], diagnostics: answers[text] ?? [] };
    },
    release: (uri: string) => {
      if (!open.get(uri)) return;
      log.push(`close ${uri.split("/").pop()}`);
      open.delete(uri);
    },
  };
}

const now = async () => {};

describe("checkCorpus", () => {
  it("keeps each object's findings for the reader, in batches, closing what it opened", async () => {
    const server = fakeServer(
      {
        a: [
          diag("kql_unknown_table", 1, ["configurations", "sentinel", "query"]),
          diag("platform_not_enabled", 2),
        ],
        c: [diag("filename_mismatch", 2), diag("metadata_recommended", 3)],
      },
      ["file:///explorer/objects/rules/b.yaml"],
    );
    const progress: string[] = [];
    const result = await checkCorpus(
      server,
      [target("a"), target("b"), target("c", false)],
      {
        generatedAt: "g",
        languageId: "opentide-yaml",
        batchSize: 2,
        wait: now,
        onProgress: (done, total) => progress.push(`${done}/${total}`),
      },
    );
    expect(result).toEqual({
      generatedAt: "g",
      engine: "1.2.0",
      checked: 3,
      unchecked: [],
      findings: {
        a: [
          {
            code: "kql_unknown_table",
            severity: 1,
            message: "kql_unknown_table here",
            field: "configurations.sentinel.query",
            line: 1,
          },
        ],
        // A made-up file name is no finding of the object's.
        c: [
          {
            code: "metadata_recommended",
            severity: 3,
            message: "metadata_recommended here",
            field: null,
            line: 1,
          },
        ],
      },
    });
    expect(progress).toEqual(["0/3", "2/3", "3/3"]);
    // `b` was open in the inspector: it stays open.
    expect(server.log).toEqual([
      "analyse a",
      "analyse b",
      "close a.yaml",
      "analyse c",
      "close c.yaml",
    ]);
  });

  it("stops between batches once cancelled", async () => {
    const server = fakeServer({});
    const abort = new AbortController();
    const run = checkCorpus(server, [target("a"), target("b")], {
      generatedAt: "g",
      languageId: "opentide-yaml",
      batchSize: 1,
      signal: abort.signal,
      wait: now,
      onProgress: (done) => {
        if (done === 1) abort.abort();
      },
    });
    await expect(run).rejects.toBeInstanceOf(CheckCancelled);
    expect(server.log).toEqual(["analyse a", "close a.yaml"]);
  });

  it("cancels a run whose last batch is in flight", async () => {
    const server = fakeServer({});
    const abort = new AbortController();
    const analyse = server.analyse;
    server.analyse = async (...args) => {
      abort.abort();
      return analyse(...args);
    };
    await expect(
      checkCorpus(server, [target("a")], {
        generatedAt: "g",
        languageId: "opentide-yaml",
        signal: abort.signal,
        wait: now,
      }),
    ).rejects.toBeInstanceOf(CheckCancelled);
    expect(server.log).toEqual(["analyse a", "close a.yaml"]);
  });

  it("leaves an object the server cannot answer unchecked, and goes on", async () => {
    const server = fakeServer({ b: [diag("schema_validation", 1)] });
    const analyse = server.analyse;
    server.analyse = async (uri, language, text, options) => {
      if (text === "a") throw new Error("timed out");
      return analyse(uri, language, text, options);
    };
    const result = await checkCorpus(server, [target("a"), target("b")], {
      generatedAt: "g",
      languageId: "opentide-yaml",
      wait: now,
    });
    expect(result.checked).toBe(1);
    expect(result.unchecked).toEqual(["a"]);
    expect(Object.keys(result.findings)).toEqual(["b"]);
  });

  it("writes an object's document only when its batch is checked", async () => {
    const server = fakeServer({});
    const written: string[] = [];
    const seen: number[] = [];
    const targets = ["a", "b", "c", "d"].map((uuid) => ({
      ...target(uuid),
      text: () => {
        written.push(uuid);
        return uuid;
      },
    }));
    await checkCorpus(server, targets, {
      generatedAt: "g",
      languageId: "opentide-yaml",
      batchSize: 2,
      wait: now,
      onProgress: () => seen.push(written.length),
    });
    expect(seen).toEqual([0, 2, 4]);
  });

  it("stops when the server has failed", async () => {
    const server = fakeServer({});
    server.analyse = async () => {
      server.failed = new Error("worker died");
      throw server.failed;
    };
    await expect(
      checkCorpus(server, [target("a"), target("b")], {
        generatedAt: "g",
        languageId: "opentide-yaml",
        batchSize: 1,
        wait: now,
      }),
    ).rejects.toThrow("worker died");
  });
});

const RESULT: CorpusResult = {
  generatedAt: "g",
  engine: "1.2.0",
  checked: 4,
  unchecked: [],
  findings: {
    a: [
      { code: "metadata_recommended", severity: 3, message: "m", field: null },
      {
        code: "kql_unknown_table",
        severity: 1,
        message: "t",
        field: "x.query",
      },
      {
        code: "kql_unknown_table",
        severity: 1,
        message: "t",
        field: "y.query",
      },
    ],
    b: [
      { code: "metadata_recommended", severity: 3, message: "m", field: null },
    ],
    c: [
      { code: "schema_validation", severity: 2, message: "s", field: "name" },
    ],
  },
};

describe("summaries", () => {
  it("groups by code, worst and most frequent first", () => {
    expect(summariseByCode(RESULT)).toEqual([
      {
        code: "kql_unknown_table",
        severity: 1,
        count: 2,
        objects: [{ uuid: "a", fields: ["x.query", "y.query"], message: "t" }],
      },
      {
        code: "schema_validation",
        severity: 2,
        count: 1,
        objects: [{ uuid: "c", fields: ["name"], message: "s" }],
      },
      {
        code: "metadata_recommended",
        severity: 3,
        count: 2,
        objects: [
          { uuid: "a", fields: [], message: "m" },
          { uuid: "b", fields: [], message: "m" },
        ],
      },
    ]);
  });

  it("lists the objects at a severity or worse", () => {
    expect(objectsAtLeast(RESULT, 1)).toEqual(["a"]);
    expect(objectsAtLeast(RESULT, 2)).toEqual(["a", "c"]);
  });
});

describe("storage", () => {
  function memory() {
    const items = new Map<string, string>();
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
  }

  it("keeps a result for its own bundle only", () => {
    const storage = memory();
    saveResult(RESULT, storage);
    expect(loadResult("g", storage)).toEqual(RESULT);
    expect(loadResult("newer", storage)).toBeNull();
  });

  it("survives storage that throws or holds junk", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(() => saveResult(RESULT, broken)).not.toThrow();
    expect(loadResult("g", broken)).toBeNull();
    expect(loadResult("g", { getItem: () => "{not json" })).toBeNull();
    expect(loadResult("g", null)).toBeNull();
    expect(loadResult("g", { getItem: () => "null" })).toBeNull();
  });

  it("forgets the run before one that does not fit", () => {
    const storage = memory();
    saveResult(RESULT, storage);
    saveResult(RESULT, {
      ...storage,
      setItem: () => {
        throw new Error("full");
      },
    });
    expect(loadResult("g", storage)).toBeNull();
  });

  it.each([
    { a: "text" },
    { a: [null] },
    { a: [{ code: "x", severity: 9, message: "m" }] },
    [],
  ])("ignores findings it cannot read: %j", (findings) => {
    const raw = JSON.stringify({ ...RESULT, findings });
    expect(loadResult("g", { getItem: () => raw })).toBeNull();
  });

  it("keeps nothing for a bundle without a date", () => {
    const storage = memory();
    saveResult({ ...RESULT, generatedAt: "" }, storage);
    expect(storage.getItem("opentide.explorer.checks")).toBeNull();
  });
});
