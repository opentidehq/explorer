import { describe, expect, it } from "vitest";
import { normalizeExplorerBundle } from "@/lib/data/catalog";
import { enrichBundle } from "./enrich-bundle";
import { createGraphContext, parents, techniquesResolver } from "./graph";
import type { ObjectBody, RawExplorerBundle } from "./types";

const enrich = (raw: unknown) =>
  enrichBundle(normalizeExplorerBundle(raw as RawExplorerBundle));

const summary = (uuid: string, type: string, extra: ObjectBody = {}) => ({
  uuid,
  type,
  name: uuid,
  techniques: [],
  actors: [],
  platforms: [],
  relatedCount: 0,
  ...extra,
});

describe("enrichBundle", () => {
  it("reads a signal's objective as `opentide generate explorer` writes it", () => {
    const signal = { uuid: "s", name: "Logon", owner: "o" };
    const objective = {
      objective: { mitre_attack: ["T1078"], signals: [signal] },
    };
    const bundle = enrich({
      version: "0.1.0",
      models: {
        threat: {},
        objective: { o: objective },
        signal: { s: signal },
        rule: {},
      },
      signals: { s: signal },
      flatIndex: { o: objective, s: signal },
      summaries: [
        summary("o", "objective"),
        summary("s", "signal", { schema: null, version: null, status: null }),
      ],
    });

    expect(bundle.flatIndex["s"]).toEqual({
      uuid: "s",
      name: "Logon",
      metadata: { uuid: "s", schema: "signal::1.0" },
      _objective: "o",
    });
    expect(bundle.signals["s"]).toBe(bundle.flatIndex["s"]);
    const ctx = createGraphContext(bundle);
    expect(parents(ctx, "s")).toEqual(["o"]);
    expect(techniquesResolver(ctx, "s")).toEqual(["T1078"]);
    const [, signalSummary] = bundle.summaries;
    expect(signalSummary).toMatchObject({ schema: "signal::1.0" });
    expect(signalSummary?.status).toBeUndefined();
  });

  it("promotes an embedded signal once: its first definition's", () => {
    const flatIndex = {
      a: { objective: { signals: [{ uuid: "SIG", name: "First" }] } },
      b: { objective: { signals: [{ uuid: "sig", name: "Second" }] } },
    };
    const bundle = enrich({
      flatIndex,
      summaries: [summary("a", "objective"), summary("b", "objective")],
    });
    const signals = bundle.summaries.filter((s) => s.type === "signal");
    expect(signals.map((s) => s.name)).toEqual(["First"]);
    expect(parents(createGraphContext(bundle), "SIG")).toEqual(["a"]);
  });

  it("drops what is malformed and keeps the rest", () => {
    const bundle = enrich({
      generatedAt: 12,
      source: { repository: 5 },
      flatIndex: {
        r: { name: "Rule" },
        listed: "not an object",
        o: { objective: { signals: [null, 3, { uuid: 9 }, { name: "x" }] } },
      },
      chaining: { r: null, gone: { "a::b": ["r"] }, o: { "a::b": ["r", 1] } },
      stagingIndex: {
        deployments: { r: { sentinel: "STAGING", splunk: 4 }, o: null },
      },
      summaries: [
        summary("r", "rule", { name: 7, tlp: {}, platforms: "sentinel" }),
        summary("r", "threat"),
        summary("listed", "threat"),
        summary("o", "objective"),
        summary("x", "constructor"),
        summary("", "rule"),
        { type: "rule" },
      ],
    });

    expect(bundle.summaries.map((s) => [s.uuid, s.type, s.name])).toEqual([
      ["r", "rule", "r"],
      ["listed", "threat", "listed"],
      ["o", "objective", "o"],
    ]);
    expect(bundle.summaries[0]?.tlp).toBeUndefined();
    expect(bundle.flatIndex["listed"]).toEqual({ name: "listed" });
    expect(bundle.chaining).toEqual({ r: {}, o: { "a::b": ["r"] } });
    expect(bundle.stagingIndex?.deployments["r"]).toEqual({
      sentinel: "STAGING",
    });
    expect(bundle.source).toBeUndefined();
    expect(bundle.generatedAt).toBe("");
  });

  it.each(["", "/", ".git", ".git/"])(
    "reads a repository's address written with %j at its end",
    (end) => {
      const repository = "https://example.org/team/library";
      const { source } = enrich({
        source: { repository: repository + end, ref: "main" },
      });
      expect(source).toEqual({ repository, ref: "main" });
    },
  );

  it("lists an object that has a model and no summary", () => {
    const bundle = enrich({
      models: {
        threat: { t: { name: "Threat", metadata: { schema: "threat::2.1" } } },
        objective: {},
        signal: {},
        rule: { r: {} },
      },
      signals: {},
      flatIndex: { t: { name: "Threat" }, r: {} },
      summaries: [],
    });
    expect(
      bundle.summaries.map(({ uuid, type, name }) => [uuid, type, name]),
    ).toEqual([
      ["t", "threat", "Threat"],
      ["r", "rule", "r"],
    ]);
  });

  it("reads where rules are deployed from their status without the index", () => {
    const status = (uuid: string, value: string) =>
      summary(uuid, "rule", { status: value });
    const { stagingIndex } = enrich({
      flatIndex: { a: {}, b: {}, c: {} },
      summaries: [
        status("a", "PRODUCTION"),
        status("b", "staging"),
        status("c", "DEVELOPMENT"),
      ],
    });
    expect(stagingIndex?.productionObjects).toEqual(["a"]);
    expect(stagingIndex?.stagingObjects).toEqual(["b"]);
  });

  it("indexes by ids that name Object's own members", () => {
    const raw = JSON.parse(`{
      "flatIndex": {"__proto__": {"name": "Proto"}, "t": {"name": "T"}},
      "chaining": {"t": {"constructor": ["__proto__"]}},
      "summaries": [
        ${JSON.stringify(summary("__proto__", "threat"))},
        ${JSON.stringify(summary("t", "threat"))}
      ]
    }`);
    const bundle = enrich(raw);
    expect(bundle.flatIndex["__proto__"]).toEqual({ name: "Proto" });
    expect(bundle.flatIndex["constructor"]).toBeUndefined();
    expect(bundle.models.rule["toString"]).toBeUndefined();
    expect(bundle.chaining["t"]?.["constructor"]).toEqual(["__proto__"]);
  });
});
