import { describe, expect, it } from "vitest";
import type { CorpusResult } from "./corpus-check";
import {
  filterFindings,
  findingRows,
  groupFindings,
  severityCounts,
  severityWord,
} from "./finding-rows";

const FINDINGS: CorpusResult["findings"] = {
  a: [
    { code: "advice", severity: 3, message: "Say more", field: null, line: 9 },
    {
      code: "unknown_table",
      severity: 1,
      message: "No table Foo",
      field: "configurations.sentinel.query",
      line: 4,
    },
    {
      code: "unknown_table",
      severity: 1,
      message: "No table Bar",
      field: null,
      line: 2,
    },
  ],
  b: [{ code: "advice", severity: 3, message: "Say more", field: null }],
};
const NAMES: Record<string, string> = { a: "Zeta rule", b: "Alpha threat" };
const ROWS = findingRows(FINDINGS, (id) => NAMES[id]!);
const NO_FILTER = { code: null, severity: null, text: "" };

const outline = (rows: ReturnType<typeof groupFindings>) =>
  rows.map((row) =>
    row.kind === "group"
      ? `# ${row.label} ${row.severity} ${row.count}/${row.objects.length}`
      : `${row.name}:${row.line ?? "-"}`,
  );

describe("filterFindings", () => {
  const messages = (filter: Partial<typeof NO_FILTER>) =>
    filterFindings(ROWS, { ...NO_FILTER, ...filter }).map((r) => r.message);

  it("matches every word in the message, the code, the field or the object", () => {
    expect(messages({ text: "sentinel foo" })).toEqual(["No table Foo"]);
    expect(messages({ text: "ALPHA" })).toEqual(["Say more"]);
    expect(messages({ text: "alpha foo" })).toEqual([]);
    expect(messages({ text: "unknown_table" })).toHaveLength(2);
  });

  it("narrows to a code and to a severity", () => {
    expect(filterFindings(ROWS, { ...NO_FILTER, code: "advice" })).toHaveLength(
      2,
    );
    expect(filterFindings(ROWS, { ...NO_FILTER, severity: 1 })).toHaveLength(2);
    expect(
      filterFindings(ROWS, { code: "advice", severity: 1, text: "" }),
    ).toEqual([]);
  });
});

describe("groupFindings", () => {
  it("puts the worst code first, and its findings by object and line", () => {
    expect(outline(groupFindings(ROWS, "code"))).toEqual([
      "# unknown_table 1 2/1",
      "Zeta rule:2",
      "Zeta rule:4",
      "# advice 3 2/2",
      "Alpha threat:-",
      "Zeta rule:9",
    ]);
  });

  it("groups by object, with its worst finding's severity", () => {
    expect(outline(groupFindings(ROWS, "object"))).toEqual([
      "# Zeta rule 1 3/1",
      "Zeta rule:2",
      "Zeta rule:4",
      "Zeta rule:9",
      "# Alpha threat 3 1/1",
      "Alpha threat:-",
    ]);
  });

  it("keeps the heading of a closed group", () => {
    const closed = new Set(["code:unknown_table"]);
    expect(outline(groupFindings(ROWS, "code", closed)).slice(0, 2)).toEqual([
      "# unknown_table 1 2/1",
      "# advice 3 2/2",
    ]);
  });
});

it("counts the severities there are", () => {
  expect(severityCounts(ROWS)).toEqual([
    { severity: 1, count: 2 },
    { severity: 3, count: 2 },
  ]);
  expect(severityWord(1, 1)).toBe("error");
  expect(severityWord(2, 3)).toBe("warnings");
});
