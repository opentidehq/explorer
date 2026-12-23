import { describe, expect, it } from "vitest";
import {
  ALPHA_RULE,
  makeCoverageLibrary,
} from "@/lib/explorer/coverage-fixtures";
import { coverageModel, libraryActors } from "@/lib/explorer/coverage-models";
import { navigatorLayer } from "@/lib/graph/attack-navigator";
import {
  actorCounts,
  actorStanding,
  countScale,
  scaleColour,
  stepLabel,
  stepOfCount,
} from "@/lib/graph/attack-overlay";

const catalog = makeCoverageLibrary();
const model = coverageModel(catalog, "Enterprise");
const OPTIONS = {
  library: "Fixture",
  colour: "detection",
  platform: null,
  actors: [],
  theirs: null,
  actorCounts: new Map<string, number>(),
  show: "used",
} as const;

describe("the steps of a count", () => {
  it("are the numbers themselves while there are few", () => {
    const scale = countScale(3);
    expect(scale.least).toEqual([1, 2, 3]);
    expect([0, 1, 3].map((n) => stepOfCount(scale, n))).toEqual([0, 1, 3]);
    expect(scaleColour(3, 3)).toBe("#001489");
  });

  it("widen up to the highest, and say what they hold", () => {
    const scale = countScale(20);
    expect(scale.least).toEqual([1, 2, 3, 6, 11]);
    expect(scale.least.map((_, i) => stepLabel(scale, i))).toEqual([
      "1",
      "2",
      "3 to 5",
      "6 to 10",
      "11 or more",
    ]);
    expect(stepOfCount(scale, 20)).toBe(5);
    expect(stepOfCount(scale, 5)).toBe(3);
  });
});

describe("an actor's techniques", () => {
  it("are those of the threats that name it, held against what is detected", () => {
    const actors = libraryActors(catalog);
    // Alpha uses T1547 and Charlie T1059.
    const theirs = actors.get("APT29")!;
    expect(new Set(theirs)).toEqual(new Set(["T1547", "T1059"]));
    expect(actorStanding(model, theirs)).toEqual({
      techniques: 2,
      detected: 2,
      rules: 1,
      missing: 0,
    });
    expect(actorStanding(model, ["T1566", "T1547", "T9999"])).toEqual({
      techniques: 2,
      detected: 1,
      rules: 1,
      missing: 1,
    });
    expect(actorCounts(actors, ["APT29"]).get("T1547")).toBe(1);
  });
});

describe("the rules of one platform", () => {
  it("are the only ones that count", () => {
    const rulesOn = (platform: string) =>
      coverageModel(catalog, "Enterprise", platform)
        .techniqueById.get("T1547")!
        .objects.filter(({ role }) => role === "rule")
        .map(({ id }) => id);
    expect(rulesOn("splunk")).toEqual([ALPHA_RULE]);
    expect(rulesOn("sentinel")).toEqual([]);
  });
});

describe("a Navigator layer", () => {
  it("has what the format asks for", () => {
    const layer = navigatorLayer(model, OPTIONS);
    expect(layer).toMatchObject({
      name: "Fixture",
      versions: { layer: "4.5" },
      domain: "enterprise-attack",
      gradient: { minValue: 0, maxValue: 2 },
    });
    expect(
      Object.fromEntries(
        layer.techniques.map(({ techniqueID, score }) => [techniqueID, score]),
      ),
    ).toEqual({ T1547: 2, "T1059.001": 2, T1059: 1, T1566: 0 });
  });

  it("holds the picked actors' techniques alone, by the count shown", () => {
    const layer = navigatorLayer(model, {
      ...OPTIONS,
      colour: "threats",
      actors: ["APT29"],
      theirs: new Set(["T1547"]),
    });
    // Alpha and Delta.
    expect(layer.techniques.map((t) => [t.techniqueID, t.score])).toEqual([
      ["T1547", 2],
    ]);
    expect(layer.name).toBe("Fixture, APT29");
    expect(layer.legendItems[0]!.label).toMatch(/^Threats: /);
  });
});
