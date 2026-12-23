import { describe, expect, it } from "vitest";
import { buildListViewModel } from "@/lib/graph/list-view-data";
import { createGraphContext } from "@/lib/opentide/graph";
import type { ModelsIndex, ObjectBody } from "@/lib/opentide/types";

const THREAT_ID = "59548b96-9b01-414c-badd-c0bf2ab40d9a";
const THREAT_B_ID = "69548b96-9b01-414c-badd-c0bf2ab40d9b";
const OBJECTIVE_ID = "fb62e879-9e91-4c5b-aaa7-999b2b1b3897";
const OBJECTIVE_B_ID = "fb62e879-9e91-4c5b-aaa7-999b2b1b3898";
const SIGNAL_ID = "a3f7d796-146c-44b0-8d22-7a08daa0d963";
const SIGNAL_B_ID = "a3f7d796-146c-44b0-8d22-7a08daa0d964";
const RULE_ID = "bfae62bb-7ce1-46cd-a131-39803832fa9d";
const SIGNAL_RULE_ID = "c1ae62bb-7ce1-46cd-a131-39803832fa9e";

function makeFixture() {
  const models: ModelsIndex = {
    threat: {
      [THREAT_ID]: {
        name: "Shai-Hulud",
        metadata: { uuid: THREAT_ID, schema: "threat::1.0" },
        threat: { "att&ck": ["T1195.001"] },
      },
      [THREAT_B_ID]: {
        name: "Zeta Threat",
        metadata: { uuid: THREAT_B_ID, schema: "threat::1.0" },
        threat: { "att&ck": ["T1059"] },
      },
    },
    objective: {
      [OBJECTIVE_ID]: {
        name: "Detect Shai-Hulud",
        metadata: { uuid: OBJECTIVE_ID, schema: "objective::1.0" },
        objective: {
          threats: [THREAT_ID],
          signals: [
            { uuid: SIGNAL_ID, name: "Install anomaly" },
            { uuid: SIGNAL_B_ID, name: "Secondary signal" },
          ],
        },
      },
      [OBJECTIVE_B_ID]: {
        name: "Monitor Zeta",
        metadata: { uuid: OBJECTIVE_B_ID, schema: "objective::1.0" },
        objective: { threats: [THREAT_B_ID] },
      },
    },
    signal: {
      [SIGNAL_ID]: {
        name: "Package Manager Install",
        metadata: { uuid: SIGNAL_ID, schema: "signal::1.0" },
        parent: OBJECTIVE_ID,
      },
      [SIGNAL_B_ID]: {
        name: "Secondary Signal",
        metadata: { uuid: SIGNAL_B_ID, schema: "signal::1.0" },
        parent: OBJECTIVE_ID,
      },
    },
    rule: {
      [RULE_ID]: {
        name: "Objective Rule",
        metadata: { uuid: RULE_ID, schema: "rule::1.0" },
        detection_model: OBJECTIVE_ID,
      },
      [SIGNAL_RULE_ID]: {
        name: "Signal Rule",
        metadata: { uuid: SIGNAL_RULE_ID, schema: "rule::1.0" },
        detection_model: SIGNAL_ID,
      },
    },
  };

  const flatIndex: Record<string, ObjectBody> = {
    ...models.threat,
    ...models.objective,
    ...models.signal,
    ...models.rule,
  };

  const summaries = [
    {
      uuid: THREAT_ID,
      type: "threat" as const,
      name: "Shai-Hulud",
      techniques: ["T1195.001"],
      actors: [],
      relatedCount: 1,
      platforms: [],
    },
    {
      uuid: THREAT_B_ID,
      type: "threat" as const,
      name: "Zeta Threat",
      techniques: ["T1059"],
      actors: [],
      relatedCount: 1,
      platforms: [],
    },
    {
      uuid: OBJECTIVE_ID,
      type: "objective" as const,
      name: "Detect Shai-Hulud",
      techniques: ["T1195.001"],
      actors: [],
      relatedCount: 2,
      platforms: [],
    },
    {
      uuid: OBJECTIVE_B_ID,
      type: "objective" as const,
      name: "Monitor Zeta",
      techniques: ["T1059"],
      actors: [],
      relatedCount: 1,
      platforms: [],
    },
    {
      uuid: SIGNAL_ID,
      type: "signal" as const,
      name: "Package Manager Install",
      techniques: [],
      actors: [],
      relatedCount: 2,
      platforms: [],
    },
    {
      uuid: SIGNAL_B_ID,
      type: "signal" as const,
      name: "Secondary Signal",
      techniques: [],
      actors: [],
      relatedCount: 1,
      platforms: [],
    },
    {
      uuid: RULE_ID,
      type: "rule" as const,
      name: "Objective Rule",
      techniques: ["T1195.001"],
      actors: [],
      relatedCount: 1,
      platforms: [],
    },
    {
      uuid: SIGNAL_RULE_ID,
      type: "rule" as const,
      name: "Signal Rule",
      techniques: [],
      actors: [],
      relatedCount: 1,
      platforms: [],
    },
  ];

  const ctx = createGraphContext({ models, flatIndex });
  const visibleIds = new Set(summaries.map((s) => s.uuid));

  return { ctx, summaries, visibleIds };
}

describe("buildListViewModel", () => {
  it("gives an objective its rules, and nests signals under objectives", () => {
    const { ctx, summaries, visibleIds } = makeFixture();
    const model = buildListViewModel(ctx, summaries, visibleIds);

    expect(model.threats.map((t) => t.id)).toEqual([THREAT_ID, THREAT_B_ID]);
    expect(model.objectives).toHaveLength(2);
    const primary = model.objectives.find(
      (row) => row.objective.id === OBJECTIVE_ID,
    );
    expect(primary?.signalIds).toEqual([SIGNAL_ID, SIGNAL_B_ID]);
    expect(primary?.ruleIds.toSorted()).toEqual(
      [RULE_ID, SIGNAL_RULE_ID].toSorted(),
    );
    expect(model.rules).toHaveLength(2);
  });

  it("respects visibleIds filtering", () => {
    const { ctx, summaries } = makeFixture();
    const visibleIds = new Set([THREAT_ID, OBJECTIVE_ID]);
    const model = buildListViewModel(ctx, summaries, visibleIds);

    expect(model.threats).toHaveLength(1);
    expect(model.rules).toHaveLength(0);
  });
});

describe("buildListViewModel with partial chains", () => {
  it("lists every visible rule and the signals whose objective is out of view", () => {
    const { ctx, summaries } = makeFixture();
    const model = buildListViewModel(
      ctx,
      summaries,
      new Set([SIGNAL_ID, SIGNAL_RULE_ID]),
    );

    expect(model.objectives).toHaveLength(0);
    expect(model.rules.map((rule) => rule.id)).toEqual([SIGNAL_RULE_ID]);
    expect(
      model.looseSignals.map(({ id, objectiveId }) => ({ id, objectiveId })),
    ).toEqual([{ id: SIGNAL_ID, objectiveId: OBJECTIVE_ID }]);
  });

  it("does not repeat a signal its objective already holds", () => {
    const { ctx, summaries, visibleIds } = makeFixture();
    const model = buildListViewModel(ctx, summaries, visibleIds);
    expect(model.looseSignals).toEqual([]);
  });
});
