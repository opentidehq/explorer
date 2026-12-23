import { describe, expect, it } from "vitest";
import { facetValues, libraryResult } from "@/lib/explorer/library";
import { LIBRARY, type LibraryView } from "@/lib/explorer/route";
import {
  AXIOS,
  AXIOS_OBJECTIVE,
  AXIOS_RULE,
  AXIOS_SIGNAL,
  makeLibrary,
  POWERSHELL,
  POWERSHELL_OBJECTIVE,
  TICKET,
  ZEBRA,
} from "@/lib/explorer/test-fixtures";

const catalog = makeLibrary();

const list = (view: Partial<LibraryView>) =>
  libraryResult(catalog, { ...LIBRARY, ...view });
const headings = (view: Partial<LibraryView>) =>
  list(view).groups.map(({ label, rows }) => [label, rows.length]);
const ids = (view: Partial<LibraryView>) =>
  list(view).groups.flatMap(({ rows }) => rows.map((r) => r.summary.uuid));

describe("groups", () => {
  it("follow the kill chain, and what has no step comes last", () => {
    expect(headings({})).toEqual([
      ["Delivery", 1],
      ["Execution", 2],
      ["No kill chain step", 1],
    ]);
  });

  it("have an order of their own by detection, level, month and type", () => {
    expect(headings({ group: "detection" })).toEqual([
      ["Not detected", 2],
      ["Objective, no rule", 1],
      ["Has a rule", 1],
    ]);
    expect(headings({ group: "criticality" }).map(([label]) => label)).toEqual([
      "Severe",
      "High",
      "Medium",
      "No criticality",
    ]);
    expect(headings({ group: "changed" })).toEqual([
      ["April 2026", 2],
      ["January 2025", 1],
      ["No date", 1],
    ]);
    expect(headings({ group: "type", show: "all" })).toEqual([
      ["Threats", 4],
      ["Objectives", 2],
      ["Signals", 1],
      ["Rules", 1],
    ]);
  });

  it("put a whole detection chain under its objective", () => {
    const groups = list({ group: "objective", show: "all" }).groups;
    const chain = groups.find(({ key }) => key === AXIOS_OBJECTIVE)!;
    expect(chain.label).toBe("Detect the Axios compromise");
    expect(chain.rows.map(({ summary }) => summary.uuid).toSorted()).toEqual([
      AXIOS,
      AXIOS_OBJECTIVE,
      AXIOS_SIGNAL,
      AXIOS_RULE,
    ]);
    expect(groups.at(-1)?.label).toBe("No objective");
  });

  it("turn round when the list is sorted by what they say", () => {
    expect(
      headings({
        group: "criticality",
        sort: { key: "criticality", descending: false },
      })[0],
    ).toEqual(["Medium", 1]);
  });

  it("are one without a heading when there are none", () => {
    expect(headings({ group: "none" })).toEqual([["", 4]]);
    expect(list({ query: "nothing-at-all" }).groups).toEqual([]);
  });
});

describe("order", () => {
  const sorted = (key: LibraryView["sort"]["key"], descending: boolean) =>
    ids({ group: "none", sort: { key, descending } });

  it("is by name, either way", () => {
    expect(sorted("name", false)).toEqual([AXIOS, POWERSHELL, TICKET, ZEBRA]);
    expect(sorted("name", true)).toEqual([ZEBRA, TICKET, POWERSHELL, AXIOS]);
  });

  it("keeps what has no value last, either way", () => {
    expect(sorted("criticality", true)).toEqual([
      AXIOS,
      TICKET,
      POWERSHELL,
      ZEBRA,
    ]);
    expect(sorted("criticality", false)).toEqual([
      POWERSHELL,
      TICKET,
      AXIOS,
      ZEBRA,
    ]);
    expect(sorted("changed", true)).toEqual([AXIOS, TICKET, POWERSHELL, ZEBRA]);
  });

  it("starts with what nothing detects", () => {
    expect(sorted("detection", false)).toEqual([
      TICKET,
      ZEBRA,
      POWERSHELL,
      AXIOS,
    ]);
  });
});

describe("search", () => {
  it("lists the closest match first and without headings, until another order is chosen", () => {
    const words = { query: "axios", show: "all" } as const;
    expect(list(words).ranked).toBe(true);
    expect(headings(words)).toHaveLength(1);
    const named = list({ ...words, sort: { key: "name", descending: false } });
    expect(named.ranked).toBe(false);
    expect(named.groups[0]?.label).toBe("Delivery");
  });

  it("counts every type, whichever is shown", () => {
    expect(list({ query: "stage:delivery" }).counts).toEqual({
      all: 4,
      threat: 1,
      objective: 1,
      signal: 1,
      rule: 1,
    });
  });

  it("adds what matches link to when asked, and marks it", () => {
    const reached = list({
      query: `encoded powershell reach:neighbors`,
      show: "all",
    });
    const rows = reached.groups.flatMap((group) => group.rows);
    expect(
      rows.map(({ summary, linked }) => [summary.uuid, linked]),
    ).toContainEqual([POWERSHELL_OBJECTIVE, true]);
    expect(rows[0]).toMatchObject({ linked: false });
  });
});

describe("values to filter by", () => {
  const values = (field: Parameters<typeof facetValues>[2], query = "") =>
    facetValues(catalog, { query, show: "threat" }, field).map(
      ({ label, count, depth }) => [label, count, depth],
    );

  it("come in their own order with what each would leave", () => {
    expect(values("stage")).toEqual([
      ["Delivery", 1, 0],
      ["Execution", 2, 0],
    ]);
    expect(values("detection")).toEqual([
      ["Not detected", 2, 0],
      ["Objective, no rule", 1, 0],
      ["Has a rule", 1, 0],
    ]);
    expect(values("platform")).toEqual([["Splunk Enterprise Security", 1, 0]]);
  });

  it("count within the other filters, and not within their own", () => {
    expect(values("stage", "detection:none stage:delivery")).toEqual([
      ["Execution", 1, 0],
    ]);
  });

  it("put a surface under the one it is part of", () => {
    expect(values("surface")).toEqual([
      ["OS", 2, 0],
      ["Windows", 2, 1],
      ["Server", 1, 2],
      ["Supply chain", 1, 0],
      ["npm", 1, 1],
    ]);
  });

  it("name a technique, and count it with those under it", () => {
    expect(values("technique").map(([label]) => label)).toEqual([
      "T1059 Interpreter",
      "T1059.001 PowerShell",
    ]);
  });
});
