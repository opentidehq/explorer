import { describe, expect, it } from "vitest";
import { slimBundle } from "./slim-bundle.mjs";

const objective = {
  name: "Detect spraying",
  metadata: { uuid: "o1", schema: "objective::1.0" },
  objective: { signals: [{ uuid: "s1", name: "Failed sign-ins" }] },
};
/** As `opentide generate explorer` writes a signal: no metadata, its objective in `owner`. */
const signal = { uuid: "s1", name: "Failed sign-ins", owner: "o1" };

/** The 0.1 layout: every object twice, signals three times. */
const cli = {
  version: "0.1.0",
  generatedAt: "2026-01-01T00:00:00Z",
  models: {
    threat: {},
    objective: { o1: objective },
    signal: { s1: signal },
    rule: {},
  },
  flatIndex: { o1: objective, s1: signal },
  signals: { s1: signal },
  chaining: {},
  summaries: [
    { uuid: "o1", type: "objective", name: "Detect spraying" },
    { uuid: "s1", type: "signal", name: "Failed sign-ins", schema: null },
  ],
  stagingIndex: { deployments: {} },
};

describe("slimBundle", () => {
  it("keeps each object of the CLI's bundle once", () => {
    const slim = slimBundle(cli);
    expect(slim).not.toHaveProperty("models");
    expect(slim).not.toHaveProperty("signals");
    expect(slim.version).toBe("0.2.0");
    expect(slim.flatIndex.o1).toEqual(objective);
    expect(slim.generatedAt).toBe(cli.generatedAt);
    expect(slim.stagingIndex).toEqual(cli.stagingIndex);
  });

  it("links the CLI's signals to their objective, which it names in `owner`", () => {
    const slim = slimBundle(cli);
    expect(slim.flatIndex.s1).toEqual({
      uuid: "s1",
      name: "Failed sign-ins",
      metadata: { uuid: "s1", schema: "signal::1.0" },
      _objective: "o1",
    });
    expect(slim.summaries[1]?.schema).toBe("signal::1.0");
  });

  it("leaves a 0.2 bundle as it is", () => {
    const slim = slimBundle(cli);
    expect(slimBundle(slim)).toEqual(slim);
  });

  it("leaves `owner` alone on anything but a signal", () => {
    const rule = { name: "Rule", owner: "blue team" };
    const slim = slimBundle({
      flatIndex: { r1: rule },
      summaries: [{ uuid: "r1", type: "rule", name: "Rule" }],
    });
    expect(slim.flatIndex.r1).toEqual(rule);
  });

  it("takes objects only `models` has", () => {
    const { flatIndex: _flat, ...bundle } = cli;
    expect(Object.keys(slimBundle(bundle).flatIndex).toSorted()).toEqual([
      "o1",
      "s1",
    ]);
  });

  it("refuses what is not a bundle", () => {
    expect(() => slimBundle([])).toThrow("no objects");
    expect(() => slimBundle({ flatIndex: {} })).toThrow("no summaries");
  });
});
