import { describe, expect, it } from "vitest";
import { snippet } from "@/lib/explorer/snippet";

const of = (description: unknown) =>
  snippet({ description } as Parameters<typeof snippet>[0]);

describe("snippet", () => {
  it("is the description's first words without its markup", () => {
    expect(
      of(
        "# Overview\n\nAn **attacker** runs `cmd`, see [the\nreport](https://x.y).",
      ),
    ).toBe("An attacker runs cmd, see the report.");
  });

  it("is short, however long the description", () => {
    expect(of("word ".repeat(10_000)).length).toBeLessThanOrEqual(220);
  });

  it("is empty without one", () => {
    expect(of(undefined)).toBe("");
    expect(of({ not: "text" })).toBe("");
    expect(snippet(undefined)).toBe("");
  });
});
