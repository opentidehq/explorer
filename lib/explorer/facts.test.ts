import { describe, expect, it } from "vitest";
import { makeCatalog } from "@/lib/explorer/test-fixtures";
import { searchCatalog } from "@/lib/search/engine";
import { parseFilterTokens } from "@/lib/search/filters";

/** One threat with an objective, its signal and a Splunk rule; one with nothing. */
const catalog = makeCatalog([
  {
    id: "caught",
    type: "threat",
    techniques: ["T1547"],
    actors: ["att&ck::G0016"],
    body: {
      criticality: "severe",
      metadata: { created: "2025-01-01", modified: "2026-06-18T10:00:00Z" },
      threat: {
        killchain: "initial foothold::persistence",
        surface: ["OS::Windows::Desktop"],
        actors: ["att&ck::G0016"],
      },
    },
  },
  {
    id: "missed",
    type: "threat",
    body: {
      criticality: "Odd",
      metadata: { modified: "yesterday" },
      threat: { killchain: ["Delivery"], surface: "OS::Linux", actors: 7 },
    },
  },
  {
    id: "objective",
    type: "objective",
    body: {
      metadata: { created: "2026-02-03" },
      objective: { priority: "Critical", threats: ["caught"] },
    },
  },
  {
    id: "signal",
    type: "signal",
    body: { severity: "Medium", _objective: "objective" },
  },
  {
    id: "rule",
    type: "rule",
    platforms: ["splunk"],
    body: {
      detection_model: "objective",
      response: { alert_severity: "High" },
      configurations: { splunk: {} },
    },
  },
]);

describe("facts", () => {
  it("leaves out surfaces and actors that say nothing", () => {
    const { facts } = makeCatalog([
      {
        id: "blank",
        type: "threat",
        actors: ["", "  "],
        body: { threat: { surface: ["", " :: ", "OS::::Linux "] } },
      },
    ]);
    expect(facts.get("blank")).toMatchObject({
      actors: [],
      surfaces: ["OS::Linux"],
    });
  });

  it("reads a threat's own", () => {
    expect(catalog.facts.get("caught")).toEqual({
      detection: "rule",
      stages: ["Persistence"],
      tactics: ["Persistence", "Privilege Escalation"],
      surfaces: ["OS::Windows::Desktop"],
      criticality: "Severe",
      rank: 1,
      actors: ["APT29"],
      platforms: ["splunk"],
      changed: "2026-06-18",
    });
  });

  it("keeps a level and drops a date it cannot read", () => {
    expect(catalog.facts.get("missed")).toMatchObject({
      detection: "none",
      criticality: "Odd",
      surfaces: ["OS::Linux"],
      actors: [],
      changed: null,
    });
  });

  it("gives what detects a threat the threat's step, surface and actors", () => {
    for (const id of ["objective", "signal", "rule"]) {
      expect(catalog.facts.get(id)).toMatchObject({
        detection: "rule",
        stages: ["Persistence"],
        surfaces: ["OS::Windows::Desktop"],
        actors: ["APT29"],
        platforms: ["splunk"],
      });
    }
    expect(
      ["objective", "signal", "rule"].map(
        (id) => catalog.facts.get(id)?.criticality,
      ),
    ).toEqual(["Critical", "Medium", "High"]);
  });

  it("dates a signal by its objective's file", () => {
    expect(catalog.facts.get("signal")?.changed).toBe("2026-02-03");
  });
});

describe("searching by facts", () => {
  const find = (query: string) =>
    searchCatalog(catalog.search, parseFilterTokens(query)).map(
      (doc) => doc.uuid,
    );

  it("finds what a clause names on every type of object", () => {
    expect(find("detection:none")).toEqual(["missed"]);
    expect(find("detection!=none type:threat")).toEqual(["caught"]);
    expect(find("stage:persistence type:rule")).toEqual(["rule"]);
    expect(find('tactic:"Privilege Escalation" type:threat')).toEqual([
      "caught",
    ]);
    expect(find("criticality:Severe")).toEqual(["caught"]);
    expect(find("severity:High")).toEqual(["rule"]);
    expect(find("platform:splunk type:threat")).toEqual(["caught"]);
    expect(find("actor:APT29 type:rule")).toEqual(["rule"]);
  });

  it("takes a surface with all that lies under it, never a name that starts the same", () => {
    expect(find("surface:OS type:threat")).toEqual(["caught", "missed"]);
    expect(find("surface:OS::Windows type:threat")).toEqual(["caught"]);
    // Still being typed: every path it is a part of.
    expect(find("surface:linu")).toEqual(["missed"]);
    expect(find("surface!=OS::Windows type:threat")).toEqual(["missed"]);
  });

  it("does not let words match what an object only takes from another", () => {
    expect(find("splunk")).toEqual(["rule"]);
    expect(find("apt29")).toEqual(["caught"]);
    expect(find('"cozy bear"')).toEqual(["caught"]);
  });
});
