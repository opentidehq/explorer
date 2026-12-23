import { describe, expect, it } from "vitest";
import {
  childs,
  createGraphContext,
  effectiveSignals,
  getType,
  mentionedSignal,
  ownTechniques,
  parents,
  signalObjective,
  techniquesResolver,
} from "./graph";
import type { ModelsIndex, ObjectBody } from "./types";

const THREAT_ID = "59548b96-9b01-414c-badd-c0bf2ab40d9a";
const OBJECTIVE_ID = "fb62e879-9e91-4c5b-aaa7-999b2b1b3897";
const SIGNAL_ID = "a3f7d796-146c-44b0-8d22-7a08daa0d963";
const RULE_ID = "bfae62bb-7ce1-46cd-a131-39803832fa9d";
const SIGNAL_RULE_ID = "c1ae62bb-7ce1-46cd-a131-39803832fa9e";

function makeFixture(): {
  models: ModelsIndex;
  flatIndex: Record<string, ObjectBody>;
} {
  const threat: ObjectBody = {
    name: "Shai-Hulud",
    metadata: { uuid: THREAT_ID, schema: "threat::1.0" },
    threat: {
      "att&ck": ["T1195.001", "T1059.007"],
      chaining: [
        {
          relation: "atomicity::implements",
          vector: "d24f2b4a-80fc-4ee7-9293-3f6e9e3bbbe4",
        },
      ],
    },
  };

  const objective: ObjectBody = {
    name: "Detect Shai-Hulud",
    metadata: { uuid: OBJECTIVE_ID, schema: "objective::1.0" },
    objective: {
      threats: [THREAT_ID],
      signals: [{ uuid: SIGNAL_ID, name: "Install anomaly" }],
    },
  };

  const signal: ObjectBody = {
    name: "Package Manager Install",
    metadata: { uuid: SIGNAL_ID, schema: "signal::1.0" },
    parent: OBJECTIVE_ID,
  };

  const rule: ObjectBody = {
    name: "Shai-Hulud Rule",
    metadata: { uuid: RULE_ID, schema: "rule::1.0" },
    detection_model: OBJECTIVE_ID,
    configurations: {
      defender_for_endpoint: { status: "PRODUCTION" },
    },
  };

  const signalRule: ObjectBody = {
    name: "Shai-Hulud Signal Rule",
    metadata: { uuid: SIGNAL_RULE_ID, schema: "rule::1.0" },
    detection_model: SIGNAL_ID,
    configurations: {
      sentinel: { status: "STAGING" },
    },
  };

  const models: ModelsIndex = {
    threat: { [THREAT_ID]: threat },
    objective: { [OBJECTIVE_ID]: objective },
    signal: { [SIGNAL_ID]: signal },
    rule: { [RULE_ID]: rule, [SIGNAL_RULE_ID]: signalRule },
  };

  const flatIndex = {
    [THREAT_ID]: threat,
    [OBJECTIVE_ID]: objective,
    [SIGNAL_ID]: signal,
    [RULE_ID]: rule,
    [SIGNAL_RULE_ID]: signalRule,
  };

  return { models, flatIndex };
}

describe("graph engine", () => {
  const fixture = makeFixture();
  const ctx = createGraphContext(fixture);

  it("resolves object types from schema", () => {
    expect(getType(ctx, THREAT_ID)).toBe("threat");
    expect(getType(ctx, OBJECTIVE_ID)).toBe("objective");
    expect(getType(ctx, SIGNAL_ID)).toBe("signal");
    expect(getType(ctx, RULE_ID)).toBe("rule");
  });

  it("walks parent relationships", () => {
    expect(parents(ctx, OBJECTIVE_ID)).toEqual([THREAT_ID]);
    expect(parents(ctx, SIGNAL_ID)).toEqual([OBJECTIVE_ID]);
    expect(parents(ctx, RULE_ID)).toEqual([OBJECTIVE_ID]);
    expect(parents(ctx, THREAT_ID)).toEqual([]);
  });

  it("walks child relationships", () => {
    expect(childs(ctx, THREAT_ID)).toContain(OBJECTIVE_ID);
    expect(childs(ctx, OBJECTIVE_ID)).toContain(RULE_ID);
    expect(childs(ctx, OBJECTIVE_ID)).toContain(SIGNAL_ID);
    expect(childs(ctx, SIGNAL_ID)).toContain(SIGNAL_RULE_ID);
  });

  it("resolves a signal's techniques, and its rules', through its objective", () => {
    expect(techniquesResolver(ctx, SIGNAL_ID)).toEqual([
      "T1195.001",
      "T1059.007",
    ]);
    expect(techniquesResolver(ctx, SIGNAL_RULE_ID)).toEqual([
      "T1195.001",
      "T1059.007",
    ]);
  });

  it("treats a dangling reference as nothing rather than throw", () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    const orphan: ObjectBody = {
      name: "Orphan Rule",
      metadata: { uuid: RULE_ID, schema: "rule::1.0" },
      detection_model: missing,
      configurations: { sentinel: { status: "STAGING" } },
    };
    const broken = createGraphContext({
      models: {
        threat: {},
        objective: {},
        signal: {},
        rule: { [RULE_ID]: orphan },
      },
      flatIndex: { [RULE_ID]: orphan },
    });
    expect(techniquesResolver(broken, RULE_ID)).toEqual([]);
    expect(childs(broken, missing)).toEqual([]);
    expect(getType(broken, missing)).toBeNull();
    expect(parents(broken, RULE_ID)).toEqual([]);
  });

  it("resolves techniques recursively", () => {
    expect(techniquesResolver(ctx, RULE_ID)).toEqual([
      "T1195.001",
      "T1059.007",
    ]);
    expect(techniquesResolver(ctx, THREAT_ID)).toEqual([
      "T1195.001",
      "T1059.007",
    ]);
  });

  it("reads objective.attack before inheriting parent techniques", () => {
    const ownObjectiveId = "obj-attack-own";
    const objective: ObjectBody = {
      name: "Detect Abuse of Valid Azure Credentials",
      metadata: { uuid: ownObjectiveId, schema: "objective::1.0" },
      objective: {
        attack: ["T1078.004", "T1110", "T1555"],
        threats: [THREAT_ID],
      },
    };
    const ownCtx = createGraphContext({
      models: {
        ...fixture.models,
        objective: {
          ...fixture.models.objective,
          [ownObjectiveId]: objective,
        },
      },
      flatIndex: { ...fixture.flatIndex, [ownObjectiveId]: objective },
    });

    expect(techniquesResolver(ownCtx, ownObjectiveId)).toEqual([
      "T1078.004",
      "T1110",
      "T1555",
    ]);
  });

  it("finds the signal a rule on an objective points at in its text", () => {
    const { models, flatIndex } = makeFixture();
    const mentioning = {
      ...flatIndex[RULE_ID],
      description: `Implements ${SIGNAL_ID.toUpperCase()}`,
    };
    models.rule[RULE_ID] = flatIndex[RULE_ID] = mentioning;
    const mentions = createGraphContext({ models, flatIndex });
    expect(mentionedSignal(mentions, RULE_ID, OBJECTIVE_ID)).toBe(SIGNAL_ID);
    expect(mentionedSignal(ctx, RULE_ID, OBJECTIVE_ID)).toBeNull();
  });

  it("resolves references whatever their case, to the id the bundle uses", () => {
    const { models, flatIndex } = makeFixture();
    models.rule[RULE_ID] = flatIndex[RULE_ID] = {
      ...flatIndex[RULE_ID],
      detection_model: OBJECTIVE_ID.toUpperCase(),
    };
    const cased = createGraphContext({ models, flatIndex });
    expect(parents(cased, RULE_ID)).toEqual([OBJECTIVE_ID]);
    expect(childs(cased, OBJECTIVE_ID)).toContain(RULE_ID);
    expect(techniquesResolver(cased, RULE_ID)).toContain("T1059.007");
  });

  it("survives a cycle of parent signals and malformed sections", () => {
    const a: ObjectBody = { parent: "b", _objective: 7 };
    const b: ObjectBody = { parent: "a" };
    const objective: ObjectBody = { objective: "text", metadata: null };
    const models: ModelsIndex = {
      threat: { t: { threat: [] } },
      objective: {
        o: objective,
        p: { objective: { signals: {}, threats: 4 } },
      },
      signal: { a, b },
      rule: { r: { detection_model: { uuid: "o" } } },
    };
    const flatIndex = Object.assign({}, ...Object.values(models));
    const odd = createGraphContext({ models, flatIndex });
    for (const id of Object.keys(flatIndex)) {
      expect(techniquesResolver(odd, id)).toEqual([]);
    }
    expect(parents(odd, "a")).toEqual(["b"]);
    expect(signalObjective(odd, "a")).toBeNull();
    // Names of Object's own members are ids like any other: absent.
    expect(getType(odd, "constructor")).toBeNull();
    expect(childs(odd, "__proto__")).toEqual([]);
  });
});

describe("ownTechniques", () => {
  it("reads whichever key the schema uses, as ATT&CK writes ids", () => {
    const own = (section: ObjectBody) =>
      ownTechniques("threat", { threat: section });
    expect(own({ mitre_attack: ["t1059.001 ", "T1059.001"] })).toEqual([
      "T1059.001",
    ]);
    expect(own({ mitre_attack: [], "att&ck": ["T1"] })).toEqual(["T1"]);
    expect(own({ attack: [null, 3] })).toEqual([]);
    expect(ownTechniques("rule", { techniques: ["T2"] })).toEqual(["T2"]);
  });
});

describe("signal objectives", () => {
  const CHILD_SIGNAL_ID = "b4f7d796-146c-44b0-8d22-7a08daa0d964";

  /** Signals as the generator writes them: the spec's `parent` is a parent signal. */
  function specContext() {
    const { models, flatIndex } = makeFixture();
    const signal: ObjectBody = {
      name: "Package Manager Install",
      metadata: { uuid: SIGNAL_ID, schema: "signal::1.0" },
      _objective: OBJECTIVE_ID,
    };
    const child: ObjectBody = {
      name: "Package Manager Install from CI",
      metadata: { uuid: CHILD_SIGNAL_ID, schema: "signal::1.0" },
      parent: SIGNAL_ID,
      _objective: OBJECTIVE_ID,
    };
    models.signal = { [SIGNAL_ID]: signal, [CHILD_SIGNAL_ID]: child };
    flatIndex[SIGNAL_ID] = signal;
    flatIndex[CHILD_SIGNAL_ID] = child;
    return createGraphContext({ models, flatIndex });
  }

  it("reads a signal's objective from its own key, and keeps its parent signal", () => {
    const ctx = specContext();
    expect(parents(ctx, CHILD_SIGNAL_ID)).toEqual([OBJECTIVE_ID, SIGNAL_ID]);
    expect(parents(ctx, SIGNAL_ID)).toEqual([OBJECTIVE_ID]);
    expect(childs(ctx, OBJECTIVE_ID)).toEqual(
      expect.arrayContaining([SIGNAL_ID, CHILD_SIGNAL_ID]),
    );
    expect(childs(ctx, SIGNAL_ID)).toContain(CHILD_SIGNAL_ID);
    expect(techniquesResolver(ctx, CHILD_SIGNAL_ID)).toEqual([
      "T1195.001",
      "T1059.007",
    ]);
  });

  it("reads a parent as whichever of objective or signal it names", () => {
    // Earlier bundles wrote the objective over `parent`.
    const ctx = createGraphContext(makeFixture());
    expect(parents(ctx, SIGNAL_ID)).toEqual([OBJECTIVE_ID]);

    const spec = specContext();
    delete spec.models.signal[CHILD_SIGNAL_ID]!["_objective"];
    const orphan = createGraphContext(spec);
    expect(parents(orphan, CHILD_SIGNAL_ID)).toEqual([SIGNAL_ID]);
  });

  it("adds a rule's own techniques to those of what it implements", () => {
    const { models, flatIndex } = makeFixture();
    flatIndex[RULE_ID] = { ...flatIndex[RULE_ID], techniques: ["T1003"] };
    models.rule[RULE_ID] = flatIndex[RULE_ID]!;
    const ctx = createGraphContext({ models, flatIndex });
    expect(techniquesResolver(ctx, RULE_ID)).toEqual([
      "T1003",
      "T1195.001",
      "T1059.007",
    ]);
  });

  it("lists an objective's signals in its order, each once", () => {
    expect(effectiveSignals(specContext(), OBJECTIVE_ID)).toEqual([
      { id: SIGNAL_ID, reused: false },
      { id: CHILD_SIGNAL_ID, reused: false },
    ]);
  });
});
