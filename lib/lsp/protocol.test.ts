import { describe, expect, it } from "vitest";
import {
  decodeSemanticTokens,
  hoverMarkdown,
  rangeContains,
  readerDiagnostics,
  severityOf,
  sortDiagnostics,
  tokenKind,
  type Diagnostic,
} from "./protocol";

const at = (line: number, start: number, endLine = line, end = start + 1) => ({
  start: { line, character: start },
  end: { line: endLine, character: end },
});

describe("decodeSemanticTokens", () => {
  it("turns relative deltas into absolute positions", () => {
    const legend = ["keyword", "variable", "string"];
    // `let x = 'a'` on line 0, then `x` on line 2 at column 4.
    const data = [0, 0, 3, 0, 0, 0, 4, 1, 1, 0, 0, 4, 3, 2, 0, 2, 4, 1, 1, 0];
    expect(decodeSemanticTokens(data, legend)).toEqual([
      { line: 0, start: 0, length: 3, type: "keyword" },
      { line: 0, start: 4, length: 1, type: "variable" },
      { line: 0, start: 8, length: 3, type: "string" },
      { line: 2, start: 4, length: 1, type: "variable" },
    ]);
  });

  it("drops types outside the legend and ignores a trailing partial token", () => {
    expect(
      decodeSemanticTokens([0, 1, 2, 9, 0, 1, 0, 1, 0, 0, 0, 0], ["kw"]),
    ).toEqual([{ line: 1, start: 0, length: 1, type: "kw" }]);
  });
});

describe("tokenKind", () => {
  it.each([
    ["keyword", "kw"],
    ["function", "fn"],
    ["string", "str"],
    ["number", "num"],
    ["comment", "comment"],
    ["operator", "op"],
    ["property", "key"],
    ["type", "type"],
    ["variable", "var"],
    ["enumMember", "const"],
    ["macro", "macro"],
    ["namespace", "scope"],
    ["parameter", "param"],
    ["unknown", "plain"],
  ])("%s → %s", (type, kind) => {
    expect(tokenKind(type)).toBe(kind);
  });
});

describe("diagnostics", () => {
  const error: Diagnostic = { range: at(5, 0), severity: 1, message: "e" };
  const warning: Diagnostic = { range: at(1, 0), severity: 2, message: "w" };
  const hint: Diagnostic = { range: at(0, 0), severity: 4, message: "h" };
  const unset: Diagnostic = { range: at(9, 0), message: "?" };

  it("reads a missing severity as an error", () => {
    expect(severityOf(unset)).toBe(1);
  });

  it("sorts by severity, then position, without mutating", () => {
    const input = [hint, warning, unset, error];
    expect(sortDiagnostics(input)).toEqual([error, unset, warning, hint]);
    expect(input[0]).toBe(hint);
  });

  it("drops findings about the reader's own workspace", () => {
    const platform: Diagnostic = {
      range: at(0, 0),
      severity: 2,
      code: "platform_not_enabled",
      message: "enable sentinel",
    };
    expect(readerDiagnostics([platform, warning])).toEqual([warning]);
  });

  it("drops a file name finding only when the file name is the explorer's", () => {
    const name: Diagnostic = {
      range: at(0, 0),
      severity: 2,
      code: "filename_mismatch",
      message: "rename",
    };
    expect(readerDiagnostics([name])).toEqual([name]);
    expect(readerDiagnostics([name], false)).toEqual([]);
  });
});

describe("rangeContains", () => {
  it("is end-exclusive and spans lines", () => {
    const range = at(1, 4, 3, 2);
    expect(rangeContains(range, { line: 1, character: 4 })).toBe(true);
    expect(rangeContains(range, { line: 1, character: 3 })).toBe(false);
    expect(rangeContains(range, { line: 2, character: 0 })).toBe(true);
    expect(rangeContains(range, { line: 3, character: 1 })).toBe(true);
    expect(rangeContains(range, { line: 3, character: 2 })).toBe(false);
  });

  it("holds the start of an empty range", () => {
    const range = at(2, 5, 2, 5);
    expect(rangeContains(range, { line: 2, character: 5 })).toBe(true);
    expect(rangeContains(range, { line: 2, character: 6 })).toBe(false);
  });
});

describe("hoverMarkdown", () => {
  it("reads MarkupContent, MarkedString and arrays", () => {
    expect(
      hoverMarkdown({ contents: { kind: "markdown", value: "**x**" } }),
    ).toBe("**x**");
    expect(hoverMarkdown({ contents: "plain" })).toBe("plain");
    expect(
      hoverMarkdown({
        contents: [{ language: "kql", value: "T | take 1" }, "doc"],
      }),
    ).toBe("```kql\nT | take 1\n```\n\ndoc");
  });

  it("is null for nothing to say", () => {
    expect(hoverMarkdown(null)).toBeNull();
    expect(hoverMarkdown({ contents: "  " })).toBeNull();
    expect(hoverMarkdown({ contents: { value: 3 } })).toBeNull();
  });
});
