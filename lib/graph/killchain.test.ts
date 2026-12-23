import { describe, expect, it } from "vitest";
import { getThreatKillchain } from "@/lib/graph/killchain";

describe("getThreatKillchain", () => {
  it("reads threat killchain from body", () => {
    expect(
      getThreatKillchain({
        threat: { killchain: "Persistence" },
      }),
    ).toBe("Persistence");
    expect(
      getThreatKillchain({
        threat: { killchain: ["Execution", "Impact"] },
      }),
    ).toBe("Execution");
    expect(getThreatKillchain({ threat: {} })).toBeNull();
  });
});
