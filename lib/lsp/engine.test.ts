/**
 * The explorer's client against the real opentide language server: the module
 * `scripts/fetch-lsp.mjs` vendors into `public/lsp/`, run in this process. Skipped when it
 * has not been vendored (an offline checkout).
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { LspClient, type LspPort } from "./client";
import {
  mapValueLines,
  objectUri,
  objectYaml,
  OBJECT_LANGUAGE,
  projectAnalysis,
} from "./object-document";
import { readerDiagnostics } from "./protocol";

const DIR = path.resolve(import.meta.dirname, "../../public/lsp");
const vendored = fs.existsSync(path.join(DIR, "manifest.json"));

interface Glue {
  initSync(input: { module: Uint8Array }): unknown;
  LanguageServer: new () => { handle(message: string): string[] };
}

/** A port that hands each message to an in-process server, replying asynchronously like a worker. */
function inProcess(glue: Glue): LspPort {
  const server = new glue.LanguageServer();
  const port: LspPort = {
    onmessage: null,
    postMessage(text) {
      const replies = server.handle(text);
      queueMicrotask(() => {
        for (const reply of replies) port.onmessage?.({ data: reply });
      });
    },
  };
  return port;
}

const QUERY = [
  "SecurityEvent",
  "| where EventID == 4688",
  "| wherex isnotempty(CommandLine)",
].join("\n");

const RULE = {
  name: "Encoded PowerShell",
  metadata: {
    uuid: "0be66eea-4ae4-4544-811b-52651e20d744",
    schema: "rule::1.0",
    tlp: "clear",
    version: 1,
    created: "2024-05-16",
    modified: "2026-06-22",
    author: "someone@example.org",
  },
  description: "Detect encoded PowerShell.",
  configurations: {
    sentinel: { enabled: true, status: "PRODUCTION", query: QUERY },
  },
};

describe.skipIf(!vendored)("the vendored opentide language server", () => {
  let glue: Glue;
  beforeAll(async () => {
    glue = (await import(
      pathToFileURL(path.join(DIR, "opentide_wasm.js")).href
    )) as Glue;
    glue.initSync({
      module: fs.readFileSync(path.join(DIR, "opentide_wasm_bg.wasm")),
    });
  });

  it("analyses an object's YAML: tokens, query findings and hovers", async () => {
    const client = new LspClient(inProcess(glue), {
      objects: [
        { uuid: RULE.metadata.uuid, schema: "rule::1.0", name: RULE.name },
      ],
    });
    const yaml = objectYaml(RULE, false);
    const uri = objectUri({
      uuid: RULE.metadata.uuid,
      type: "rule",
      path: "objects/rules/encoded-powershell.yaml",
    });
    const analysis = await client.analyse(uri, OBJECT_LANGUAGE, yaml);
    expect(client.engine).toMatch(/^\d+\.\d+\.\d+/);

    const map = mapValueLines(
      yaml,
      ["configurations", "sentinel", "query"],
      QUERY,
    );
    expect(map).not.toBeNull();
    const panel = projectAnalysis(
      { ...analysis, diagnostics: readerDiagnostics(analysis.diagnostics) },
      map!,
    );
    // The query is highlighted by the engine: the table, the operator keyword.
    expect(panel.tokens).toContainEqual({
      line: 0,
      start: 0,
      length: 13,
      type: "type",
    });
    expect(panel.tokens).toContainEqual({
      line: 1,
      start: 2,
      length: 5,
      type: "keyword",
    });
    // The typo is a finding on the query's third line.
    const unknown = panel.diagnostics.find(
      (d) => d.code === "kql_unknown_operator",
    );
    expect(unknown?.range.start.line).toBe(2);
    // The reader never sees the workspace's own platform settings.
    expect(
      analysis.diagnostics.some((d) => d.code === "platform_not_enabled"),
    ).toBe(true);
    expect(
      panel.diagnostics.some((d) => d.code === "platform_not_enabled"),
    ).toBe(false);

    const hover = await client.hover(
      uri,
      panel.toDocument({ line: 0, character: 3 }),
    );
    expect(hover).toContain("SecurityEvent");
  });

  it("analyses a standalone query", async () => {
    const client = new LspClient(inProcess(glue));
    const analysis = await client.analyse(
      "inmemory:///example.kql",
      "kql",
      "SecurityEvent | take 1",
    );
    expect(analysis.tokens[0]).toEqual({
      line: 0,
      start: 0,
      length: 13,
      type: "type",
    });
  });
});
