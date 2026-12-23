import { describe, expect, it } from "vitest";
import {
  breakdown,
  cellsOf,
  columnValue,
  crossTable,
  NO_VALUE,
  sortBreakdown,
  unfolded,
} from "@/lib/explorer/coverage-breakdown";
import { csvShare, toCsv } from "@/lib/explorer/coverage-csv";
import {
  dataOfSignals,
  hasVisibility,
  undetectedNeeds,
} from "@/lib/explorer/coverage-data";
import {
  ALPHA,
  ALPHA_RULE,
  BRAVO,
  BRAVO_RULE,
  CHARLIE,
  DELTA,
  ECHO,
  FOXTROT,
  LONE_OBJECTIVE,
  LONE_RULE,
  makeCoverageLibrary,
  objectiveOf,
  SECOND_SIGNAL,
  signalOf,
} from "@/lib/explorer/coverage-fixtures";
import {
  listKey,
  objectList,
  type ListClauses,
  type ListName,
} from "@/lib/explorer/coverage-lists";
import { chainedThreats, rankNext } from "@/lib/explorer/coverage-next";
import { coverageChecks } from "@/lib/explorer/coverage-quality";
import { sourceImpact, sourceTactics } from "@/lib/explorer/coverage-sources";
import {
  coveragePath,
  objectivesWithoutRule,
  threatStandings,
} from "@/lib/explorer/coverage-standing";
import { libraryResult } from "@/lib/explorer/library";
import { DIMENSIONS, FACTORS, searchView } from "@/lib/explorer/route";

const catalog = makeCoverageLibrary();
const check = (name: string) =>
  coverageChecks(catalog).find((one) => one.name === name)!;
const ids = (rows: ReadonlyArray<{ id: string }>) => rows.map(({ id }) => id);

describe("where the threats stand", () => {
  it("gives each the furthest detection gets for it", () => {
    const standing = Object.fromEntries(
      threatStandings(catalog).map((threat) => [threat.id, threat.standing]),
    );
    expect(standing).toEqual({
      [ALPHA]: "production",
      [BRAVO]: "rule",
      [CHARLIE]: "objective",
      [DELTA]: "none",
      [ECHO]: "objective",
      [FOXTROT]: "partial",
    });
  });

  it("counts who gets to each step, and who gets no further", () => {
    expect(
      coveragePath(catalog).map(({ step, count, stops }) => [
        step,
        count,
        stops,
      ]),
    ).toEqual([
      ["known", 6, 1],
      ["watched", 5, 1],
      ["signals", 4, 2],
      ["detected", 2, 1],
      ["production", 1, 1],
    ]);
  });

  it("tells an objective a shared signal covers in part", () => {
    const { ids: open, partial } = objectivesWithoutRule(catalog);
    expect(new Set(open)).toEqual(
      new Set([CHARLIE, ECHO, FOXTROT].map(objectiveOf)),
    );
    expect([...partial]).toEqual([objectiveOf(FOXTROT)]);
  });
});

describe("a breakdown", () => {
  const counted = (by: (typeof DIMENSIONS)[number]) =>
    Object.fromEntries(
      breakdown(catalog, by).map((row) => [
        row.value,
        (["threats", "production", "rule", "objective", "none"] as const).map(
          (key) => columnValue(row, key),
        ),
      ]),
    );

  it("counts the threats of each value, those that state none apart", () => {
    expect(counted("stage")).toEqual({
      Delivery: [1, 1, 0, 0, 0],
      Execution: [3, 0, 1, 2, 0],
      Persistence: [1, 0, 0, 0, 1],
      [NO_VALUE]: [1, 0, 0, 1, 0],
    });
  });

  it("counts a surface under each path above it, and folds them", () => {
    expect(counted("surface")).toMatchObject({
      OS: [3, 1, 1, 1, 0],
      "OS::Windows": [2, 1, 1, 0, 0],
      "OS::Windows::Server": [1, 0, 1, 0, 0],
      "OS::Linux": [1, 0, 0, 1, 0],
    });
    const rows = breakdown(catalog, "surface").filter(
      ({ value }) => value !== NO_VALUE,
    );
    expect(unfolded(rows, new Set()).map(({ value }) => value)).toEqual(["OS"]);
    expect(
      new Set(unfolded(rows, new Set(["OS"])).map(({ value }) => value)),
    ).toEqual(new Set(["OS", "OS::Windows", "OS::Linux"]));
  });

  it("counts for a platform only what its own rules detect", () => {
    const { splunk, sentinel } = counted("platform");
    expect(splunk!.slice(1, 3)).toEqual([1, 1]);
    expect(sentinel!.slice(1, 3)).toEqual([0, 1]);
  });

  it("counts as partly covered only on the platform of the shared rule", () => {
    const { splunk, sentinel } = counted("platform");
    const partial = (platform: string) =>
      breakdown(catalog, "platform").find(({ value }) => value === platform)!
        .counts.partial;
    expect([splunk, sentinel]).not.toContain(undefined);
    expect([partial("splunk"), partial("sentinel")]).toEqual([1, 0]);
  });

  it("sorts by any column", () => {
    const rows = breakdown(catalog, "stage");
    const by = (key: string, descending: boolean) =>
      sortBreakdown(catalog, rows, "stage", { key, descending }).map(
        ({ value }) => value,
      );
    expect(by("threats", true)[0]).toBe("Execution");
    expect(by("none", true)[0]).toBe("Persistence");
    expect(by("share", true)[0]).toBe("Delivery");
  });

  it("crosses two dimensions", () => {
    const cross = crossTable(catalog, "stage", "surface");
    expect(cellsOf(cross, "Execution").get("OS")).toEqual({
      threats: 2,
      detected: 1,
    });
    expect(cellsOf(cross, "Delivery").get("OS")).toEqual({
      threats: 1,
      detected: 1,
    });
    expect(cellsOf(cross, "Persistence").get("OS")).toBeUndefined();
  });
});

describe("what next", () => {
  it("scores each factor in proportion to the most in the library", () => {
    const rows = rankNext(catalog, FACTORS, "all", null);
    expect(
      rows.map(({ threat, score, rank }) => [threat.id, score, rank]),
    ).toEqual([
      [CHARLIE, 33.75, 1],
      [DELTA, 23.75, 2],
      [FOXTROT, 8.75, 3],
      [ECHO, 0, 4],
    ]);
    // High is 5 of 8 levels, 2 chained of 2, 1 actor of 1, no open technique, 1.5 of 2 signals.
    expect(rows[0]!.points).toEqual({
      criticality: 6.25,
      chain: 10,
      actors: 10,
      techniques: 0,
      data: 7.5,
    });
    expect(rows[1]!.techniques).toEqual(["T1566"]);
  });

  it("leaves out a factor, narrows, and ranks what it shows", () => {
    const without = rankNext(catalog, ["criticality"], "all", null);
    expect(without.map(({ threat }) => threat.id)).toEqual([
      DELTA,
      CHARLIE,
      FOXTROT,
      ECHO,
    ]);
    const watched = rankNext(catalog, FACTORS, "objective", null);
    expect(watched.map(({ rank }) => rank)).toEqual([1, 2, 3]);
    const byName = rankNext(catalog, FACTORS, "all", {
      key: "name",
      descending: false,
    });
    expect(byName[0]!.threat.id).toBe(CHARLIE);
  });

  it("counts a chained threat whichever way the chain goes", () => {
    expect(new Set(chainedThreats(catalog, CHARLIE))).toEqual(
      new Set([ALPHA, DELTA]),
    );
    expect(chainedThreats(catalog, ALPHA)).toEqual([CHARLIE]);
  });
});

describe("what there is", () => {
  it("finds what rests on little", () => {
    expect(check("signals-without-rule").rows.map(({ id }) => id)).toEqual([
      // With its data, then partial, then missing.
      signalOf(CHARLIE),
      SECOND_SIGNAL,
      signalOf(FOXTROT),
    ]);
    expect(ids(check("rules-without-threat").rows)).toEqual([LONE_RULE]);
    expect(check("rules-not-in-production").rows).toEqual([
      {
        id: BRAVO_RULE,
        detail: {
          kind: "status",
          platforms: [
            { name: "splunk", status: "DEVELOPMENT" },
            { name: "sentinel", status: "STAGING" },
          ],
        },
      },
      {
        id: LONE_RULE,
        detail: {
          kind: "status",
          platforms: [{ name: "sentinel", status: null }],
        },
      },
    ]);
    const techniques = check("single-rule-techniques");
    expect([ids(techniques.rows), techniques.total]).toEqual([
      ["T1059.001", "T1547"],
      2,
    ]);
    expect(ids(check("single-platform-rules").rows)).toEqual([
      ALPHA_RULE,
      LONE_RULE,
    ]);
    expect(ids(check("objectives-short-of-data").rows)).toEqual(
      [FOXTROT, CHARLIE].map(objectiveOf),
    );
    expect(ids(check("rules-by-age").rows)).toEqual([
      BRAVO_RULE,
      LONE_RULE,
      ALPHA_RULE,
    ]);
  });
});

describe("the list behind a number", () => {
  const list = (name: ListName, clauses?: ListClauses) =>
    objectList(catalog, listKey(name, clauses))!;

  it("holds as many as every number of every breakdown", () => {
    for (const by of DIMENSIONS) {
      for (const row of breakdown(catalog, by)) {
        for (const key of [
          "threats",
          "production",
          "rule",
          "objective",
          "none",
        ] as const) {
          expect(
            list(key, { [by]: row.value }).ids.length,
            `${key} ${by}:${row.value}`,
          ).toBe(columnValue(row, key));
        }
      }
    }
  });

  it("holds as many as every number of the path and the checks", () => {
    const [known, watched, signals, detected, production] =
      coveragePath(catalog);
    expect(list("threats").ids).toHaveLength(known!.count);
    expect(list("none").ids).toHaveLength(known!.stops);
    expect(list("watched").ids).toHaveLength(watched!.count);
    expect(list("without-signals").ids).toEqual([ECHO]);
    expect(list("with-signals").ids).toHaveLength(signals!.count);
    expect(new Set(list("without-rule").ids)).toEqual(
      new Set([CHARLIE, FOXTROT]),
    );
    expect(list("detected").ids).toHaveLength(detected!.count);
    expect(list("production").ids).toHaveLength(production!.count);
    for (const { name, rows } of coverageChecks(catalog)) {
      expect(list(name).ids).toEqual(ids(rows));
    }
  });

  it("offers a search only where it finds exactly the same objects", () => {
    const keys = [
      ...(
        ["threats", "watched", "none", "objective", "detected"] as const
      ).flatMap((name) => [
        listKey(name),
        ...DIMENSIONS.flatMap((by) =>
          breakdown(catalog, by).map(({ value }) =>
            listKey(name, { [by]: value }),
          ),
        ),
      ]),
      ...coverageChecks(catalog).map(({ name }) => listKey(name)),
    ];
    let searched = 0;
    for (const key of keys) {
      const { query, of, ids: wanted } = objectList(catalog, key)!;
      if (query === null || of === "technique") continue;
      searched += 1;
      const found = libraryResult(catalog, searchView(query, of)).groups;
      expect(
        new Set(found.flatMap(({ rows }) => rows.map((r) => r.summary.uuid))),
        `${key} as ${query}`,
      ).toEqual(new Set(wanted));
    }
    expect(searched).toBeGreaterThan(30);
  });

  it("is null for a key that means nothing here", () => {
    expect(objectList(catalog, "nonsense")).toBeNull();
    expect(objectList(catalog, "chained")).toBeNull();
    expect(objectList(catalog, `chained threat:${LONE_OBJECTIVE}x`)).toBeNull();
  });
});

describe("the data detection needs", () => {
  it("reads what signals say, and has something to show without an export", () => {
    const data = dataOfSignals(catalog);
    expect(data.get(signalOf(ALPHA))).toMatchObject({
      state: "ready",
      sources: [{ name: "ProxyLogs", declared: null }],
    });
    expect(data.get(signalOf(BRAVO))!.state).toBe("unknown");
    expect(data.get(signalOf(FOXTROT))!.state).toBe("missing");
    expect(hasVisibility(catalog)).toBe(true);
  });

  it("holds the logs a signal names against what is declared", () => {
    const declared = makeCoverageLibrary({
      logsources: [{ name: "dnslogs", system: "splunk" }],
    });
    const data = dataOfSignals(declared);
    // It says its data is complete, and its log is one nobody declared.
    expect(data.get(signalOf(ALPHA))!.state).toBe("missing");
    expect(data.get(SECOND_SIGNAL)!.state).toBe("partial");
  });

  it("tells the undetected threats that could be built from those that lack data", () => {
    const state = Object.fromEntries(
      undetectedNeeds(catalog).map((need) => [need.id, need.state]),
    );
    expect(state).toEqual({
      [CHARLIE]: "ready",
      [DELTA]: null,
      [ECHO]: null,
      [FOXTROT]: "ready",
    });
  });
});

describe("a log source", () => {
  const catalogWithLogs = makeCoverageLibrary({
    logsources: [
      {
        name: "ProxyLogs",
        system: "splunk",
        read_by: [ALPHA_RULE, BRAVO_RULE],
        rules: [ALPHA_RULE, BRAVO_RULE],
        objectives: [objectiveOf(ALPHA)],
        signals: [
          {
            objective: objectiveOf(ALPHA),
            uuid: signalOf(ALPHA),
            name: "Alpha runs",
          },
        ],
      },
    ],
    undeclared: [{ name: "DnsLogs", system: "sentinel", rules: [LONE_RULE] }],
  });

  it("takes with it what depends on it", () => {
    const impact = sourceImpact(catalogWithLogs, "splunk:ProxyLogs")!;
    expect(new Set(impact.rules)).toEqual(new Set([ALPHA_RULE, BRAVO_RULE]));
    expect(new Set(impact.threats)).toEqual(new Set([ALPHA, BRAVO]));
    // No other rule looks for either.
    expect(new Set(impact.blind)).toEqual(new Set([ALPHA, BRAVO]));
    expect(new Set(impact.techniques)).toEqual(new Set(["T1547", "T1059.001"]));
    expect(sourceImpact(catalogWithLogs, "sentinel:DnsLogs")!.threats).toEqual(
      [],
    );
  });

  it("has the signals that name it, in whatever case they write it", () => {
    const named = makeCoverageLibrary({
      unknown_signal_sources: [{ name: "dnslogs", objectives: [] }],
    });
    expect(sourceImpact(named, ":dnslogs")!.signals).toEqual([SECOND_SIGNAL]);
  });

  it("serves the tactics of its rules", () => {
    const { tactics, rows } = sourceTactics(catalogWithLogs);
    expect(tactics).toEqual([
      "Execution",
      "Persistence",
      "Privilege Escalation",
    ]);
    const proxy = rows.find(({ impact }) => impact.row.name === "ProxyLogs")!;
    expect(proxy.cells.get("Execution")!.rules).toBe(1);
    expect(proxy.cells.get("Persistence")!.rules).toBe(1);
  });
});

describe("a table as CSV", () => {
  it("quotes what needs it and never writes a formula", () => {
    expect(
      toCsv(
        ["Name", "Share"],
        [
          ['A "b", c', 0.5],
          ["=1+1", null],
          ["-", -2],
        ],
      ),
    ).toBe('Name,Share\r\n"A ""b"", c",0.5\r\n\'=1+1,\r\n\'-,-2\r\n');
    expect(csvShare(1, 3)).toBe(0.3333);
    expect(csvShare(0, 0)).toBeNull();
  });
});
