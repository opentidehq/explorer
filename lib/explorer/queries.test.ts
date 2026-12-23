import { describe, expect, it } from "vitest";
import {
  huntSearches,
  platformQueries,
  platformSettings,
  queryLanguage,
} from "./queries";

const found = (platform: string, block: unknown) =>
  platformQueries({ configurations: { [platform]: block } }, platform).map(
    ({ name, path, text }) => [name, path.slice(2).join("."), text],
  );

describe("platformQueries", () => {
  it("finds each platform's queries where its spec puts them", () => {
    expect(found("sentinel", { query: "T | take 1\n" })).toEqual([
      ["query", "query", "T | take 1"],
    ]);
    expect(found("splunk", { search: "index=a" })).toEqual([
      ["search", "search", "index=a"],
    ]);
    expect(
      found("elastic", { query: "a:1", threat: { query: "b:2" } }),
    ).toEqual([
      ["query", "query", "a:1"],
      ["threat", "threat.query", "b:2"],
    ]);
    expect(
      found("sysdig", { condition: "a", macros: [{ condition: "b" }, 3] }),
    ).toEqual([
      ["condition", "condition", "a"],
      ["macros 1 condition", "macros.0.condition", "b"],
    ]);
    expect(
      found("exabeam", { sequences: [{ query: "a" }, { query: "b" }] }),
    ).toEqual([
      ["sequences 1", "sequences.0.query", "a"],
      ["sequences 2", "sequences.1.query", "b"],
    ]);
    expect(
      found("sentinel_one", {
        condition: { correlation: { sub_queries: [{ query: "a" }] } },
      }),
    ).toEqual([
      [
        "condition correlation sub queries 1",
        "condition.correlation.sub_queries.0.query",
        "a",
      ],
    ]);
    expect(found("harfanglab", { yara: { signature: "rule r {}" } })).toEqual([
      ["yara signature", "yara.signature", "rule r {}"],
    ]);
    expect(
      found("google_secops", { events: "$e", condition: "$e" }),
    ).toHaveLength(2);
  });

  it("finds nothing in a block that is not one", () => {
    expect(found("sentinel", null)).toEqual([]);
    expect(found("sentinel", { query: ["a"] })).toEqual([]);
    expect(platformQueries({}, "constructor")).toEqual([]);
    expect(platformQueries({ configurations: "x" }, "sentinel")).toEqual([]);
  });
});

describe("huntSearches", () => {
  it("reads the response's searches and skips entries without a query", () => {
    const searches = [
      { purpose: "Scope it", system: "elastic", language: "esql", query: "a " },
      { system: "splunk" },
      null,
    ];
    expect(huntSearches({ response: { procedure: { searches } } })).toEqual([
      {
        name: "search 1",
        path: ["response", "procedure", "searches", 0, "query"],
        text: "a",
        system: "elastic",
        purpose: "Scope it",
        language: "esql",
      },
    ]);
    expect(huntSearches({ response: "call" })).toEqual([]);
  });
});

describe("queryLanguage", () => {
  const language = (platform: string, block: Record<string, unknown>) => {
    const body = { configurations: { [platform]: block } };
    return queryLanguage(body, platform, platformQueries(body, platform)[0]!);
  };

  it("names what a platform's queries are written in", () => {
    expect(language("sentinel", { query: "T" })).toBe("KQL");
    expect(language("elastic", { query: "x", language: "eql" })).toBe("EQL");
    expect(language("elastic", { query: "x" })).toBeNull();
    expect(language("harfanglab", { yara: { signature: "rule x" } })).toBe(
      "YARA",
    );
    expect(language("a plugin", { query: "x" })).toBeNull();
  });
});

describe("platformSettings", () => {
  it("keeps everything but the status and the queries", () => {
    const body = {
      configurations: {
        datadog: {
          status: "STAGING",
          queries: [{ name: "a", query: "service:x" }, { query: "y" }],
          options: { window: "5m" },
        },
      },
    };
    expect(
      platformSettings(body, "datadog").map(({ path, values }) => [
        path,
        values,
      ]),
    ).toEqual([
      ["queries", ["name: a"]],
      ["options.window", ["5m"]],
    ]);
    // The body itself is not changed.
    expect(body.configurations.datadog.queries[0]!.query).toBe("service:x");
    expect(platformSettings({}, "datadog")).toEqual([]);
  });
});
