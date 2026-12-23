import { describe, expect, it } from "vitest";
import {
  findLogSource,
  logSourceKey,
  logSourcesFor,
  matchesLogSource,
  normalizeTlp,
  normalizeVisibility,
  objectsOfSource,
  showsTelemetry,
  sortTelemetry,
  telemetryRows,
  visibilityOverview,
  type TelemetryShow,
} from "@/lib/opentide/visibility";
import { VISIBILITY_FIXTURE } from "@/lib/opentide/test-fixtures";

describe("normalizeVisibility", () => {
  it("reads the export opentide writes", () => {
    const visibility = normalizeVisibility(VISIBILITY_FIXTURE);
    expect(visibility).not.toBeNull();
    expect(visibility!.tlp).toBe("amber");
    expect(visibility!.logsources.map(logSourceKey)).toEqual([
      "sentinel:SecurityEvent",
      "sentinel:Contoso_Audit_CL",
      "splunk:WinEventLog:Security",
    ]);
    const security = findLogSource(visibility!, "sentinel:SecurityEvent")!;
    expect(security.columns[0]).toEqual({
      name: "EventID",
      type: "int",
      description: "The event's identifier.",
    });
  });

  it("refuses what it cannot read rather than guessing", () => {
    expect(normalizeVisibility(null)).toBeNull();
    expect(normalizeVisibility("nope")).toBeNull();
    expect(normalizeVisibility({ version: "2.0", logsources: [] })).toBeNull();
    expect(normalizeVisibility({ logsources: [] })).toBeNull();
  });

  it("tolerates missing keys, and marks an unknown TLP red", () => {
    const visibility = normalizeVisibility({
      version: "1.0",
      tlp: "pink",
      logsources: [{ name: "X", system: "sentinel", read_by: ["r"] }],
    })!;
    expect(visibility.tlp).toBe("red");
    expect(visibility.logsources[0]!.rules).toEqual(["r"]);
    expect(visibility.logsources[0]!.columns).toEqual([]);
    expect(visibility.undeclared).toEqual([]);
  });
});

describe("normalizeTlp", () => {
  it("reads the TLP with spaces, any case and a `tlp:` prefix", () => {
    expect(normalizeTlp("amber")).toBe("amber");
    expect(normalizeTlp("  green \n")).toBe("green");
    expect(normalizeTlp("TLP:CLEAR")).toBe("clear");
    expect(normalizeTlp("tlp: amber+strict")).toBe("amber+strict");
    expect(normalizeTlp(" TLP:Amber ")).toBe("amber");
  });

  it("fails safe: a value it does not know, or none, is red", () => {
    for (const value of ["pink", "white", "tlp:", "", null, undefined, 3, {}]) {
      expect(normalizeTlp(value)).toBe("red");
    }
    expect(normalizeVisibility({ version: "1.0" })!.tlp).toBe("red");
    expect(normalizeVisibility({ version: "1.0", tlp: "TLP:GREEN" })!.tlp).toBe(
      "green",
    );
  });
});

describe("what uses a log source", () => {
  const visibility = normalizeVisibility(VISIBILITY_FIXTURE);

  it("finds a rule's, a signal's and an objective's log sources, and how", () => {
    expect(
      logSourcesFor(visibility, "rule-1").map(({ source, how }) => [
        logSourceKey(source),
        how,
      ]),
    ).toEqual([
      ["sentinel:SecurityEvent", "query"],
      ["splunk:WinEventLog:Security", "signal"],
    ]);
    expect(logSourcesFor(visibility, "signal-1").map(({ how }) => how)).toEqual(
      ["signal"],
    );
    expect(
      logSourcesFor(visibility, "objective-1").map(({ how }) => how),
    ).toEqual(["objective"]);
    expect(logSourcesFor(null, "rule-1")).toEqual([]);
  });

  it("counts log sources per system and what needs attention", () => {
    const overview = visibilityOverview(visibility!);
    expect(overview).toMatchObject({
      logsources: 3,
      withColumns: 1,
      used: 2,
      withoutColumns: 2,
      unused: 1,
      undeclared: 1,
    });
    expect(overview.systems[0]).toEqual({
      name: "sentinel",
      logsources: 2,
      withColumns: 1,
      used: 1,
    });
  });

  it("searches names and descriptions", () => {
    expect(matchesLogSource({ name: "SecurityEvent" }, "security")).toBe(true);
    expect(
      matchesLogSource(
        { name: "X", description: "domain controllers" },
        "domain",
      ),
    ).toBe(true);
    expect(matchesLogSource({ name: "X" }, "audit")).toBe(false);
  });
});

describe("telemetry rows", () => {
  const visibility = normalizeVisibility({
    ...VISIBILITY_FIXTURE,
    undeclared: [
      ...VISIBILITY_FIXTURE.undeclared,
      { system: "", name: "CloudTrail", rules: ["rule-3"] },
    ],
    unknown_signal_sources: [
      { name: "CloudTrail", objectives: ["objective-2"] },
      { name: "Proxy logs", objectives: ["objective-2"] },
    ],
  })!;
  const rows = telemetryRows(visibility);
  const names = (list: typeof rows) => list.map((row) => row.name);

  it("puts declared, read and only named log sources in one list, each once", () => {
    expect(rows.map(({ key, status }) => `${key} ${status}`)).toEqual([
      "sentinel:SecurityEvent declared",
      "sentinel:Contoso_Audit_CL declared",
      "splunk:WinEventLog:Security declared",
      "sentinel:SigninLogs undeclared",
      ":CloudTrail undeclared",
      ":Proxy logs named",
    ]);
    // Read by a rule and named by a signal: one log source nobody declared.
    expect(rows[4]).toMatchObject({
      rules: ["rule-3"],
      objectives: ["objective-2"],
    });
  });

  it("answers what is not declared, not used and without columns", () => {
    const shown = (show: TelemetryShow) =>
      names(rows.filter((row) => showsTelemetry(show, row)));
    expect(shown("undeclared")).toEqual([
      "SigninLogs",
      "CloudTrail",
      "Proxy logs",
    ]);
    expect(shown("unused")).toEqual(["Contoso_Audit_CL"]);
    expect(shown("no-columns")).toEqual([
      "Contoso_Audit_CL",
      "WinEventLog:Security",
    ]);
    expect(shown("all")).toHaveLength(6);
  });

  it("sorts what needs declaring first, and by any column", () => {
    expect(
      names(sortTelemetry(rows, { key: "status", descending: false })),
    ).toEqual([
      "CloudTrail",
      "SigninLogs",
      "Proxy logs",
      "SecurityEvent",
      "WinEventLog:Security",
      "Contoso_Audit_CL",
    ]);
    expect(
      names(sortTelemetry(rows, { key: "name", descending: true }))[0],
    ).toBe("WinEventLog:Security");
    expect(
      names(sortTelemetry(rows, { key: "signals", descending: true }))[0],
    ).toBe("WinEventLog:Security");
  });

  it("lists what uses a log source once, rules first", () => {
    expect(objectsOfSource(rows[2]!)).toEqual([
      "rule-1",
      "signal-1",
      "objective-1",
    ]);
  });
});
