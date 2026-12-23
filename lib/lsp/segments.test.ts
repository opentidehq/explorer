import { describe, expect, it } from "vitest";
import type { Diagnostic } from "./protocol";
import {
  diagnosticsAt,
  findingSpan,
  indexLines,
  lineSegments,
  lineSeverity,
} from "./segments";

const finding = (
  severity: 1 | 2 | 3 | 4,
  sl: number,
  sc: number,
  el: number,
  ec: number,
): Diagnostic => ({
  severity,
  message: `s${severity}`,
  range: {
    start: { line: sl, character: sc },
    end: { line: el, character: ec },
  },
});

describe("lineSegments", () => {
  it("cuts a line at tokens and findings, keeping every character", () => {
    const text = "| wherex A == 1";
    const segments = lineSegments(
      text,
      3,
      [
        { line: 3, start: 0, length: 1, type: "operator" },
        { line: 3, start: 11, length: 2, type: "operator" },
        { line: 3, start: 14, length: 1, type: "number" },
        { line: 4, start: 0, length: 5, type: "keyword" },
      ],
      [finding(1, 3, 2, 3, 8)],
    );
    expect(segments.map((s) => s.text).join("")).toBe(text);
    expect(segments).toEqual([
      { start: 0, text: "|", kind: "op", severity: null },
      { start: 1, text: " ", kind: "plain", severity: null },
      { start: 2, text: "wherex", kind: "plain", severity: "error" },
      { start: 8, text: " A ", kind: "plain", severity: null },
      { start: 11, text: "==", kind: "op", severity: null },
      { start: 13, text: " ", kind: "plain", severity: null },
      { start: 14, text: "1", kind: "num", severity: null },
    ]);
  });

  it("keeps the most severe of overlapping findings", () => {
    const segments = lineSegments(
      "abcdef",
      0,
      [],
      [finding(3, 0, 0, 0, 6), finding(1, 0, 2, 0, 4)],
    );
    expect(segments.map((s) => [s.text, s.severity])).toEqual([
      ["ab", "info"],
      ["cd", "error"],
      ["ef", "info"],
    ]);
  });

  it("clamps tokens past the end of the line", () => {
    const segments = lineSegments(
      "ab",
      0,
      [{ line: 0, start: 1, length: 9, type: "string" }],
      [],
    );
    expect(segments.map((s) => [s.text, s.kind])).toEqual([
      ["a", "plain"],
      ["b", "str"],
    ]);
  });
});

describe("findingSpan", () => {
  it("covers the middle lines of a multi-line finding whole", () => {
    const multi = finding(2, 1, 3, 3, 2);
    expect(findingSpan(multi, 1, 10)).toEqual([3, 10]);
    expect(findingSpan(multi, 2, 10)).toEqual([0, 10]);
    expect(findingSpan(multi, 3, 10)).toEqual([0, 2]);
    expect(findingSpan(multi, 4, 10)).toBeNull();
  });

  it("underlines one character for a point, the last one at the end of a line", () => {
    expect(findingSpan(finding(1, 0, 2, 0, 2), 0, 5)).toEqual([2, 3]);
    expect(findingSpan(finding(1, 0, 9, 0, 9), 0, 5)).toEqual([4, 5]);
    expect(findingSpan(finding(1, 0, 0, 0, 0), 0, 0)).toBeNull();
  });
});

describe("lineSeverity and diagnosticsAt", () => {
  it("names the worst finding", () => {
    expect(lineSeverity([finding(4, 0, 0, 0, 1), finding(2, 0, 0, 0, 1)])).toBe(
      "warning",
    );
  });

  it("finds ranges and points at a position", () => {
    const range = finding(1, 0, 2, 0, 5);
    const point = finding(2, 1, 3, 1, 3);
    expect(diagnosticsAt([range, point], { line: 0, character: 4 })).toEqual([
      range,
    ]);
    expect(diagnosticsAt([range, point], { line: 1, character: 3 })).toEqual([
      point,
    ]);
    expect(diagnosticsAt([range, point], { line: 0, character: 5 })).toEqual(
      [],
    );
  });
});

describe("indexLines", () => {
  it("files tokens and findings under every line they touch, within the text", () => {
    const token = { line: 2, start: 0, length: 1, type: "keyword" };
    const long = finding(2, 1, 0, 90, 0);
    const index = indexLines([token], [long], 4);
    expect(index.tokens.get(2)).toEqual([token]);
    expect([...index.findings.keys()]).toEqual([1, 2, 3]);
    expect(index.findings.get(3)).toEqual([long]);
  });
});
