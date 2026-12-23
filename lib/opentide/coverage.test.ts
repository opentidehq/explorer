import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { enrichBundle } from "./enrich-bundle";
import {
  objectiveRules,
  ruleCoverage,
  signalRules,
  threatsWithRules,
} from "./coverage";
import {
  childs,
  createGraphContext,
  effectiveSignals,
  parents,
  type GraphContext,
} from "./graph";
import type {
  BundleObjectSummary,
  ExplorerBundle,
  ObjectBody,
  ObjectType,
} from "./types";

const PLURALS: Record<string, ObjectType> = {
  threats: "threat",
  objectives: "objective",
  rules: "rule",
};

/** A graph of objects given by type, their signals embedded as in the corpus's files. */
function contextOf(
  objects: Array<{ type: ObjectType; id: string; body: ObjectBody }>,
): GraphContext {
  const flatIndex: Record<string, ObjectBody> = {};
  const summaries: BundleObjectSummary[] = [];
  for (const { type, id, body } of objects) {
    flatIndex[id] ??= body;
    summaries.push({
      uuid: id,
      type,
      name: id,
      techniques: [],
      actors: [],
      relatedCount: 0,
      platforms: [],
    });
  }
  const bundle: ExplorerBundle = {
    version: "test",
    generatedAt: "",
    models: { threat: {}, objective: {}, signal: {}, rule: {} },
    flatIndex,
    chaining: {},
    signals: {},
    summaries,
  };
  return createGraphContext(enrichBundle(bundle));
}

function objective(
  id: string,
  threats: string[],
  signals: ObjectBody[],
  schema = "objective::1.1",
) {
  return {
    type: "objective" as const,
    id,
    body: { metadata: { schema }, objective: { threats, signals } },
  };
}
const threat = (id: string) => ({
  type: "threat" as const,
  id,
  body: { threat: {} },
});
const rule = (id: string, model: string) => ({
  type: "rule" as const,
  id,
  body: { detection_model: model },
});
const defines = (uuid: string) => ({ uuid, name: uuid });

const REUSE = [
  threat("t1"),
  threat("t2"),
  threat("t3"),
  objective("o1", ["t1"], [defines("s1"), defines("s2")]),
  objective("o2", ["t2"], [{ reuse: "S1" }, defines("s3")]),
  objective("o3", ["t3"], [{ reuse: "s1" }]),
  rule("r1", "o1"),
  rule("r2", "s2"),
];

describe("signal reuse", () => {
  const ctx = contextOf(REUSE);

  it("gives an objective the signals it reuses, and leaves them to their owner", () => {
    expect(effectiveSignals(ctx, "o2")).toEqual([
      { id: "s1", reused: true },
      { id: "s3", reused: false },
    ]);
    expect(parents(ctx, "s1")).toEqual(["o1"]);
    expect(childs(ctx, "o2")).toEqual(["s3", "s1"]);
  });

  it("ignores a binding on objective::1.0, or beside a definition's fields", () => {
    const strict = contextOf([
      objective("o1", [], [defines("s1")]),
      objective("old", [], [{ reuse: "s1" }], "objective::1.0"),
      objective("mixed", [], [{ reuse: "s1", severity: "High" }]),
    ]);
    expect(effectiveSignals(strict, "old")).toEqual([]);
    expect(effectiveSignals(strict, "mixed")).toEqual([]);
  });

  it("tells direct cover from the partial cover of a shared signal", () => {
    expect(ruleCoverage(ctx, "r1")).toEqual({
      objective: "o1",
      scope: null,
      threats: ["t1"],
      indirect: [
        { objective: "o2", reason: "shares", via: ["s1"], threats: ["t2"] },
        { objective: "o3", reason: "shares", via: ["s1"], threats: ["t3"] },
      ],
    });
    // On one signal, a rule covers only what uses that signal.
    expect(ruleCoverage(ctx, "r2")).toEqual({
      objective: "o1",
      scope: "s2",
      threats: ["t1"],
      indirect: [],
    });
    expect(objectiveRules(ctx, "o1")).toEqual({
      direct: ["r1", "r2"],
      partial: [],
    });
    expect(objectiveRules(ctx, "o2")).toEqual({ direct: [], partial: ["r1"] });
  });

  it("does not count partial cover as a threat with a rule", () => {
    expect(threatsWithRules(ctx)).toEqual(new Set(["t1"]));
  });

  it("counts a rule for every signal its objective uses", () => {
    expect(signalRules(ctx, "s1")).toEqual(["r1"]);
    expect(signalRules(ctx, "s2")).toEqual(["r1", "r2"]);
    expect(signalRules(ctx, "s3")).toEqual([]);
  });

  it("covers nothing for a rule whose model dangles", () => {
    expect(ruleCoverage(contextOf([rule("r", "gone")]), "r")).toBeNull();
    expect(ruleCoverage(ctx, "o1")).toBeNull();
  });
});

const SPECS = process.env.SPECIFICATIONS_REPO_ROOT;

interface Expected {
  effective_signals: Record<string, string[]>;
  implements?: Record<string, string[]>;
  coverage?: Record<
    string,
    {
      direct: string;
      scope: string | null;
      direct_threats: string[];
      indirect: Array<{
        objective: string;
        reason: string;
        via: string[];
        threats: string[];
      }>;
    }
  >;
}

/** The specifications' own answers (fixtures/cross-object/signal-reuse). */
describe.skipIf(!SPECS)("the RFC 0011 fixtures", () => {
  const root = path.join(SPECS ?? "", "fixtures/cross-object/signal-reuse");

  function workspace(name: string): GraphContext {
    return contextOf(
      Object.entries(PLURALS).flatMap(([folder, type]) =>
        // A bundle has one slot per id: which object of a collision it holds is the
        // exporter's choice, so the fixture's duplicate rule is left out.
        readdirSync(path.join(root, name, folder))
          .filter((file) => file !== "collision.yaml")
          .map((file) => {
            const text = readFileSync(
              path.join(root, name, folder, file),
              "utf8",
            );
            const body = parse(text) as ObjectBody;
            const { uuid } = body["metadata"] as { uuid: string };
            return { type, id: uuid.toLowerCase(), body };
          }),
      ),
    );
  }
  const expected = (name: string): Expected =>
    JSON.parse(readFileSync(path.join(root, "expected.json"), "utf8"))[name];
  const signalsOf = (ctx: GraphContext, id: string) =>
    effectiveSignals(ctx, id).map((signal) => signal.id.toLowerCase());

  it.each(["valid", "invalid"])("effective signals, %s workspace", (name) => {
    const ctx = workspace(name);
    for (const [id, want] of Object.entries(expected(name).effective_signals)) {
      expect({ id, signals: signalsOf(ctx, id) }).toEqual({
        id,
        signals: want,
      });
    }
  });

  it("the rules that implement a signal", () => {
    const ctx = workspace("valid");
    for (const [id, want] of Object.entries(expected("valid").implements!)) {
      expect({ id, rules: signalRules(ctx, id).toSorted() }).toEqual({
        id,
        rules: want,
      });
    }
  });

  it("rule coverage", () => {
    const ctx = workspace("valid");
    for (const [id, want] of Object.entries(expected("valid").coverage ?? {})) {
      const got = ruleCoverage(ctx, id)!;
      expect({
        direct: got.objective,
        scope: got.scope,
        direct_threats: got.threats.toSorted(),
        indirect: got.indirect.map((entry) => ({
          ...entry,
          threats: entry.threats.toSorted(),
        })),
      }).toEqual({
        direct: want.direct,
        scope: want.scope,
        direct_threats: want.direct_threats,
        indirect: want.indirect,
      });
    }
  });
});
