import { describe, expect, it } from "vitest";
import { buildCatalog } from "@/lib/explorer/catalog";
import {
  chainRole,
  chainSteps,
  danglingReferences,
  linkedCount,
} from "@/lib/explorer/links";
import {
  DISTANT_ID,
  FOLLOW_UP_ID,
  OBJECTIVE_ID,
  PRECURSOR_ID,
  RULE_ID,
  SIGNAL_B_ID,
  SIGNAL_ID,
  SIGNAL_MAPPED_RULE_ID,
  SIGNAL_RULE_ID,
  THREAT_ID,
  chainThreat,
  makeGraphFixtureBundle,
  withThreatChain,
} from "@/lib/graph/test-fixtures";
import type { ExplorerBundle } from "@/lib/opentide/types";

const BORROWER_ID = "fb62e879-0000-4000-8000-000000000001";

/** The chain of threats, whose follow-up has an objective that reuses the first one's signal. */
function withBorrower(): ExplorerBundle {
  const bundle = withThreatChain();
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

const steps = (bundle: ExplorerBundle, id: string) =>
  chainSteps(buildCatalog(bundle, {}), id).map((step) => [
    step.key,
    step.cards.map((card) => card.otherId),
  ]);

describe("chainRole", () => {
  it("reads a relation from both of its ends", () => {
    expect(chainRole("sequence::preceeds", "out")).toBe("after");
    expect(chainRole("sequence::preceeds", "in")).toBe("before");
    expect(chainRole("atomicity::implements", "out")).toBe("form");
    expect(chainRole("atomicity::implements", "in")).toBe("variant");
    expect(chainRole("support::synergize", "in")).toBe("with");
    expect(chainRole("something new", "out")).toBe("with");
    expect(chainRole(undefined, "out")).toBe("with");
  });
});

describe("chainSteps", () => {
  it("puts a threat between what comes before and after it, with its detection", () => {
    expect(steps(withBorrower(), THREAT_ID)).toEqual([
      ["before", [PRECURSOR_ID]],
      ["self", []],
      ["objectives", [OBJECTIVE_ID]],
      ["signals", [SIGNAL_ID, SIGNAL_B_ID]],
      ["rules", [RULE_ID, SIGNAL_RULE_ID, SIGNAL_MAPPED_RULE_ID]],
      ["after", [FOLLOW_UP_ID]],
    ]);
  });

  it("says when nothing watches, and when cover is only partial", () => {
    const catalog = buildCatalog(withBorrower(), {});
    const none = chainSteps(catalog, DISTANT_ID);
    expect(none.find(({ key }) => key === "objectives")?.note).toBe(
      "Nothing. No objective names it.",
    );

    const partly = chainSteps(catalog, FOLLOW_UP_ID);
    expect(partly.find(({ key }) => key === "rules")?.note).toBe(
      "No rule yet.",
    );
    const partial = partly.find(({ key }) => key === "partial-rules")!;
    expect(partial.partial).toBe(true);
    expect(partial.note).toMatch(/^Partial/);
    expect(partial.cards.map((card) => card.kind)).toEqual(
      partial.cards.map(() => "partial"),
    );
  });

  it("walks an objective, a signal and a rule from the threat down", () => {
    const bundle = makeGraphFixtureBundle();
    expect(steps(bundle, OBJECTIVE_ID)).toEqual([
      ["threats", [THREAT_ID]],
      ["self", []],
      ["signals", [SIGNAL_ID, SIGNAL_B_ID]],
      ["rules", [RULE_ID, SIGNAL_MAPPED_RULE_ID, SIGNAL_RULE_ID]],
    ]);
    expect(steps(bundle, SIGNAL_ID)).toEqual([
      ["threats", [THREAT_ID]],
      ["objective", [OBJECTIVE_ID]],
      ["self", []],
      ["rules", [SIGNAL_RULE_ID]],
      ["objective-rules", [RULE_ID, SIGNAL_MAPPED_RULE_ID]],
    ]);
    // The rule names the other signal, so it does not reach this one.
    expect(steps(bundle, SIGNAL_B_ID)).toContainEqual([
      "objective-rules",
      [RULE_ID],
    ]);
    expect(steps(bundle, SIGNAL_MAPPED_RULE_ID)).toEqual([
      ["threats", [THREAT_ID]],
      ["objective", [OBJECTIVE_ID]],
      ["signal", [SIGNAL_B_ID]],
      ["self", []],
    ]);
  });

  it("counts an object linked in several ways once", () => {
    const bundle = withThreatChain();
    chainThreat(bundle, THREAT_ID, "support::enabled", FOLLOW_UP_ID, "Again");
    const chain = chainSteps(buildCatalog(bundle, {}), THREAT_ID);
    const after = chain.find(({ key }) => key === "after")!;
    expect(after.cards).toHaveLength(1);
    expect(linkedCount(chain)).toBe(8);
  });

  it("has nothing for an id the corpus lacks", () => {
    expect(steps(makeGraphFixtureBundle(), "nope")).toEqual([]);
  });
});

describe("danglingReferences", () => {
  it("lists what the file names and the library does not have", () => {
    const bundle = makeGraphFixtureBundle();
    bundle.flatIndex[OBJECTIVE_ID]!["objective"] = {
      threats: [THREAT_ID, "gone-threat", 7],
      signals: [{ reuse: "gone-signal" }, null, "text"],
    };
    bundle.flatIndex[RULE_ID]!["detection_model"] = "gone-model";
    bundle.flatIndex[THREAT_ID]!["threat"] = { chaining: "not a list" };
    const catalog = buildCatalog(bundle, {});
    expect(danglingReferences(catalog, OBJECTIVE_ID)).toEqual([
      { field: "objective.threats", reference: "gone-threat" },
      { field: "objective.signals[].reuse", reference: "gone-signal" },
    ]);
    expect(danglingReferences(catalog, RULE_ID)).toEqual([
      { field: "rule.detection_model", reference: "gone-model" },
    ]);
    expect(danglingReferences(catalog, THREAT_ID)).toEqual([]);
  });
});
