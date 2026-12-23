import { describe, expect, it } from "vitest";
import { buildCatalog, techniqueUrl } from "@/lib/explorer/catalog";
import { fieldGroups, sourceUrl } from "@/lib/explorer/fields";
import { linkGroups } from "@/lib/explorer/links";
import {
  FOLLOW_UP_ID,
  OBJECTIVE_ID,
  RULE_ID,
  SIGNAL_B_ID,
  SIGNAL_ID,
  SIGNAL_MAPPED_RULE_ID,
  SIGNAL_RULE_ID,
  THREAT_ID,
  chainThreat,
  makeGraphFixtureBundle,
} from "@/lib/graph/test-fixtures";
import type { ExplorerBundle } from "@/lib/opentide/types";

const BORROWER_ID = "fb62e879-0000-4000-8000-000000000001";

/** A second objective, on its own threat, that reuses the first one's signal. */
function withBorrower(): ExplorerBundle {
  const bundle = makeGraphFixtureBundle();
  chainThreat(bundle, FOLLOW_UP_ID, "support::enabled", THREAT_ID, "Why");
  bundle.flatIndex[BORROWER_ID] = bundle.models.objective[BORROWER_ID] = {
    metadata: { schema: "objective::1.1" },
    objective: { threats: [FOLLOW_UP_ID], signals: [{ reuse: SIGNAL_ID }] },
  };
  bundle.summaries.push({
    ...bundle.summaries.find((s) => s.uuid === OBJECTIVE_ID)!,
    uuid: BORROWER_ID,
    name: "Borrower",
  });
  return bundle;
}

const links = (bundle: ExplorerBundle, id: string) =>
  Object.fromEntries(
    linkGroups(buildCatalog(bundle, {}), id).map((group) => [
      group.key,
      group.cards.map((card) => [card.otherId, card.field, card.kind]),
    ]),
  );

describe("linkGroups", () => {
  it("names the field each link is written in", () => {
    const bundle = withBorrower();
    expect(links(bundle, SIGNAL_RULE_ID)).toEqual({
      implements: [[SIGNAL_ID, "rule.detection_model", "uuid"]],
      detects: [[THREAT_ID, "objective.threats", "derived"]],
      "partly-detects": [[FOLLOW_UP_ID, "objective.threats", "partial"]],
    });
    expect(links(bundle, SIGNAL_ID)).toEqual({
      "part-of": [[OBJECTIVE_ID, "objective.signals[]", "nested"]],
      "reused-by": [[BORROWER_ID, "objective.signals[].reuse", "uuid"]],
      detects: [[THREAT_ID, "objective.threats", "derived"]],
      "implemented-by": [[SIGNAL_RULE_ID, "rule.detection_model", "uuid"]],
    });
  });

  it("keeps a rule's model and the signal its text names apart", () => {
    const bundle = makeGraphFixtureBundle();
    expect(links(bundle, SIGNAL_MAPPED_RULE_ID)["implements"]).toEqual([
      [OBJECTIVE_ID, "rule.detection_model", "uuid"],
      [SIGNAL_B_ID, "objective.signals[]", "derived"],
    ]);
    // Drawn under the signal, the rule still names the objective.
    expect(links(bundle, OBJECTIVE_ID)["implemented-by"]).toEqual([
      [RULE_ID, "rule.detection_model", "uuid"],
      [SIGNAL_MAPPED_RULE_ID, "rule.detection_model", "uuid"],
    ]);
  });

  it("labels cover through a shared signal as partial, on both ends", () => {
    const groups = links(withBorrower(), BORROWER_ID);
    expect(groups["reuses"]).toEqual([
      [SIGNAL_ID, "objective.signals[].reuse", "uuid"],
    ]);
    expect(groups["implemented-by"]).toBeUndefined();
    expect(groups["partly-implemented-by"]).toEqual(
      expect.arrayContaining([
        [SIGNAL_RULE_ID, "objective.signals[].reuse", "partial"],
      ]),
    );
  });

  it("reads chaining entries that are not what the spec says", () => {
    const bundle = withBorrower();
    bundle.flatIndex[FOLLOW_UP_ID]!["threat"] = { chaining: { vector: 1 } };
    const [group] = linkGroups(buildCatalog(bundle, {}), FOLLOW_UP_ID).filter(
      ({ key }) => key === "chains-to",
    );
    expect(group?.cards).toMatchObject([{ relation: "support::enabled" }]);
  });
});

describe("the overview", () => {
  it("counts only threats a rule covers in full", () => {
    const { overview } = buildCatalog(withBorrower(), {});
    expect(overview.coveredThreats).toBe(2);
    expect(overview.threatsWithRules).toBe(1);
  });

  it("names platforms as the registry does, whichever way they are written", () => {
    const bundle = makeGraphFixtureBundle();
    bundle.stagingIndex = {
      deployments: {
        a: { google_secops: "PRODUCTION" },
        b: { "google secops": "Staging", "my plugin": "production" },
      },
      stagingObjects: [],
      productionObjects: [],
    };
    expect(buildCatalog(bundle, {}).overview.platforms).toEqual([
      {
        name: "google_secops",
        label: "Google Security Operations",
        rules: 2,
        production: 1,
      },
      { name: "my_plugin", label: "my plugin", rules: 1, production: 1 },
    ]);
  });
});

it("builds URLs from corpus text without letting it change the URL", () => {
  expect(techniqueUrl("T1059.001")).toBe(
    "https://attack.mitre.org/techniques/T1059/001/",
  );
  expect(techniqueUrl("T1?q=#x")).toBe(
    "https://attack.mitre.org/techniques/T1%3Fq%3D%23x/",
  );
  expect(
    sourceUrl(
      { repository: "https://github.com/o/r/", ref: "main" },
      "objects/threats/50% C#.yaml",
    ),
  ).toBe("https://github.com/o/r/blob/main/objects/threats/50%25%20C%23.yaml");
  expect(
    sourceUrl({ repository: "javascript:alert(1)", ref: "x" }, "a.yaml"),
  ).toBeNull();
});

it("shows the fields rule::1.1 added", () => {
  const bundle = makeGraphFixtureBundle();
  const rule = bundle.summaries.find((s) => s.uuid === RULE_ID)!;
  const { facts } = fieldGroups(rule, {
    metadata: { reviewed: "2026-11-02", pap: "amber" },
    response: { responders: "SOC tier 2", playbook: "PB-12" },
  });
  expect(facts.map(({ field, value }) => [field.label, value])).toEqual([
    ["PAP", "amber"],
    ["Reviewed", "2026-11-02"],
    ["Responders", "SOC tier 2"],
    ["Playbook", "PB-12"],
  ]);
});
