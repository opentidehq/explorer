import { describe, expect, it } from "vitest";
import {
  fileBody,
  isEmbeddedSignal,
  mapValueLines,
  objectUri,
  objectYaml,
  projectAnalysis,
  wholeDocument,
} from "./object-document";
import type { Analysis } from "./protocol";
import type { BundleObjectSummary } from "@/lib/opentide/types";

const QUERY = "SecurityEvent\n| where EventID == 4688\n| take 10";

function rule(query: string) {
  return {
    name: "Encoded PowerShell",
    metadata: {
      uuid: "0be66eea-4ae4-4544-811b-52651e20d744",
      schema: "rule::1.0",
    },
    configurations: { sentinel: { status: "PRODUCTION", query } },
  };
}

/** The text at a document position, `length` characters long. */
function textAt(yaml: string, line: number, character: number, length: number) {
  return yaml.split("\n")[line]!.slice(character, character + length);
}

describe("mapValueLines", () => {
  it("maps each line of a block literal onto the document", () => {
    const yaml = objectYaml(rule(`${QUERY}\n`), false);
    const map = mapValueLines(
      yaml,
      ["configurations", "sentinel", "query"],
      QUERY,
    );
    expect(map).not.toBeNull();
    const lines = QUERY.split("\n");
    map!.lines.forEach((position, i) => {
      expect(
        textAt(yaml, position.line, position.character, lines[i]!.length),
      ).toBe(lines[i]);
    });
  });

  it("maps the trimmed text of a value with leading blank lines and spaces", () => {
    const value = `\n\n  ${QUERY}\n\n`;
    const yaml = objectYaml(rule(value), false);
    const shown = value.trim();
    const map = mapValueLines(
      yaml,
      ["configurations", "sentinel", "query"],
      shown,
    );
    expect(map).not.toBeNull();
    expect(
      textAt(yaml, map!.lines[0]!.line, map!.lines[0]!.character, 13),
    ).toBe("SecurityEvent");
    expect(map!.lines).toHaveLength(3);
  });

  it("maps a plain single-line value", () => {
    const yaml = objectYaml(rule("SecurityEvent | take 1"), false);
    const map = mapValueLines(
      yaml,
      ["configurations", "sentinel", "query"],
      "SecurityEvent | take 1",
    );
    expect(map).not.toBeNull();
    const [start] = map!.lines;
    expect(textAt(yaml, start!.line, start!.character, 22)).toBe(
      "SecurityEvent | take 1",
    );
  });

  it("is null for a quoted value, a missing path or other text", () => {
    const quoted = objectYaml(rule("a: 'b' # c"), false);
    expect(
      mapValueLines(
        quoted,
        ["configurations", "sentinel", "query"],
        "a: 'b' # c",
      ),
    ).toBeNull();
    const yaml = objectYaml(rule(QUERY), false);
    expect(
      mapValueLines(yaml, ["configurations", "splunk", "query"], QUERY),
    ).toBeNull();
    expect(
      mapValueLines(yaml, ["configurations", "sentinel", "query"], "other"),
    ).toBeNull();
    expect(
      mapValueLines(yaml, ["configurations", "sentinel"], QUERY),
    ).toBeNull();
  });
});

describe("projectAnalysis", () => {
  const yaml = objectYaml(rule(QUERY), false);
  const map = mapValueLines(
    yaml,
    ["configurations", "sentinel", "query"],
    QUERY,
  )!;
  const [l0, l1] = map.lines;

  const analysis: Analysis = {
    tokens: [
      { line: 0, start: 0, length: 4, type: "property" },
      { line: l0!.line, start: l0!.character, length: 13, type: "type" },
      { line: l1!.line, start: l1!.character + 2, length: 5, type: "keyword" },
    ],
    diagnostics: [
      {
        message: "on the query",
        severity: 1,
        range: {
          start: { line: l1!.line, character: l1!.character + 2 },
          end: { line: l1!.line, character: l1!.character + 7 },
        },
      },
      {
        message: "elsewhere",
        severity: 2,
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 4 },
        },
      },
      {
        message: "the whole block",
        severity: 3,
        range: {
          start: { line: l0!.line - 1, character: 4 },
          end: { line: l0!.line + 5, character: 0 },
        },
      },
    ],
  };

  it("moves the query's tokens and findings into the panel's coordinates", () => {
    const panel = projectAnalysis(analysis, map);
    expect(panel.tokens).toEqual([
      { line: 0, start: 0, length: 13, type: "type" },
      { line: 1, start: 2, length: 5, type: "keyword" },
    ]);
    expect(panel.diagnostics.map((d) => [d.message, d.range])).toEqual([
      [
        "on the query",
        { start: { line: 1, character: 2 }, end: { line: 1, character: 7 } },
      ],
      [
        "the whole block",
        {
          start: { line: 0, character: 0 },
          end: { line: 2, character: Number.MAX_SAFE_INTEGER },
        },
      ],
    ]);
  });

  it("leaves out a finding on the key of a plain value on the same line", () => {
    const plain = objectYaml(rule("SecurityEvent | take 1"), false);
    const at = mapValueLines(
      plain,
      ["configurations", "sentinel", "query"],
      "SecurityEvent | take 1",
    )!;
    const { line, character } = at.lines[0]!;
    const panel = projectAnalysis(
      {
        tokens: [],
        diagnostics: [
          {
            message: "on the key",
            range: {
              start: { line, character: 4 },
              end: { line, character: character - 2 },
            },
          },
          {
            message: "on the value",
            range: {
              start: { line, character },
              end: { line, character: character + 13 },
            },
          },
        ],
      },
      at,
    );
    expect(panel.diagnostics.map((d) => [d.message, d.range])).toEqual([
      [
        "on the value",
        { start: { line: 0, character: 0 }, end: { line: 0, character: 13 } },
      ],
    ]);
  });

  it("maps panel positions back to the document", () => {
    const panel = projectAnalysis(analysis, map);
    expect(panel.toDocument({ line: 1, character: 3 })).toEqual({
      line: l1!.line,
      character: l1!.character + 3,
    });
  });

  it("leaves a whole-document analysis as it is", () => {
    const whole = wholeDocument(analysis);
    expect(whole.tokens).toBe(analysis.tokens);
    expect(whole.toDocument({ line: 4, character: 2 })).toEqual({
      line: 4,
      character: 2,
    });
  });
});

describe("the object's document", () => {
  const summary = (type: BundleObjectSummary["type"]): BundleObjectSummary => ({
    uuid: "u",
    type,
    name: "n",
    techniques: [],
    actors: [],
    relatedCount: 0,
    platforms: [],
  });

  it("shows an embedded signal without the bundle's fields", () => {
    const body = {
      name: "s",
      metadata: { uuid: "u" },
      _objective: "o",
      parent: "p",
    };
    expect(isEmbeddedSignal(summary("signal"), body, () => false)).toBe(true);
    expect(fileBody(body, true)).toEqual({ name: "s", parent: "p" });
    expect(objectYaml(body, false)).toContain("_objective: o");
  });

  it("reads an older bundle's objective in `parent`", () => {
    const body = { name: "s", parent: "o" };
    expect(isEmbeddedSignal(summary("signal"), body, (id) => id === "o")).toBe(
      true,
    );
    expect(isEmbeddedSignal(summary("rule"), body, () => true)).toBe(false);
    expect(fileBody(body, true)).toEqual({ name: "s" });
  });

  it("opens each object under its file in the corpus", () => {
    expect(
      objectUri({ ...summary("rule"), path: "objects/rules/my rule.yaml" }),
    ).toBe("file:///explorer/objects/rules/my%20rule.yaml");
    expect(objectUri(summary("threat"))).toBe(
      "file:///explorer/objects/threats/u.yaml",
    );
  });
});
