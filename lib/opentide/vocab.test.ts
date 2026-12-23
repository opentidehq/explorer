import { describe, expect, it } from "vitest";
import {
  flattenReferences,
  formatVocabDisplayName,
  lookupVocabTerm,
  normalizeReference,
  splitPillValues,
  type VocabIndex,
} from "@/lib/opentide/vocab";

describe("formatVocabDisplayName", () => {
  it("strips bracket and colon matrix prefixes", () => {
    expect(formatVocabDisplayName("[Enterprise] Supply Chain Compromise")).toBe(
      "Supply Chain Compromise",
    );
    expect(
      formatVocabDisplayName("Industrial : Activate Firmware Update Mode"),
    ).toBe("Activate Firmware Update Mode");
    expect(
      formatVocabDisplayName("Mobile : Abuse Elevation Control Mechanism"),
    ).toBe("Abuse Elevation Control Mechanism");
  });
});

describe("splitPillValues", () => {
  it("deduplicates pill values case-insensitively", () => {
    expect(
      splitPillValues(["att&ck::G0007", "att&ck::G0007", "att&ck::G0016"]),
    ).toEqual(["att&ck::G0007", "att&ck::G0016"]);
  });

  it("unwraps ThreatActor objects by name without collapsing them", () => {
    expect(
      splitPillValues([
        { name: "att&ck::G0125" },
        { name: "misp::4f05d6c1-aaaa-bbbb-cccc-ddddeeeeffff" },
        { name: "att&ck::G0125" },
      ]),
    ).toEqual(["att&ck::G0125", "misp::4f05d6c1-aaaa-bbbb-cccc-ddddeeeeffff"]);
  });

  it("falls back to id and ignores objects without a stable key", () => {
    expect(
      splitPillValues([{ id: "att&ck::G0007" }, { foo: "bar" }, "G0016"]),
    ).toEqual(["att&ck::G0007", "G0016"]);
  });

  it("flattens nested arrays from projected signal fields", () => {
    expect(
      splitPillValues([
        ["user", "host"],
        ["process"],
        { name: "att&ck::G0007" },
      ]),
    ).toEqual(["user", "host", "process", "att&ck::G0007"]);
  });
});

describe("normalizeReference", () => {
  it("accepts string URLs", () => {
    expect(normalizeReference("https://example.com/doc")).toEqual({
      url: "https://example.com/doc",
      label: "https://example.com/doc",
    });
  });

  it("drops script and protocol-relative targets", () => {
    expect(normalizeReference("javascript:alert(1)")).toBeNull();
    expect(normalizeReference("//evil.example/phish")).toBeNull();
    expect(normalizeReference({ url: "data:text/html,hi" })).toBeNull();
  });

  it("extracts url and title from objects", () => {
    expect(
      normalizeReference({
        url: "https://example.com/report",
        title: "Annual report",
      }),
    ).toEqual({
      url: "https://example.com/report",
      label: "Annual report",
    });
  });

  it("flattens nested ObjectReferences maps", () => {
    expect(
      flattenReferences({
        public: {
          1: "https://example.com/a",
          2: "https://example.com/b",
        },
      }),
    ).toEqual(["https://example.com/a", "https://example.com/b"]);
  });
});

describe("lookupVocabTerm", () => {
  const index: VocabIndex = {
    surface: {
      Windows: { name: "Windows", description: "Microsoft Windows" },
      "OS::Windows::11": {
        name: "OS::Windows::11",
        description: "Windows 11",
      },
    },
    "detection.composition": {
      Risk: {
        name: "Risk",
        description: "Risk scoring strategy",
      },
    },
  };

  it("matches by exact key, name leaf, and case-insensitive alias", () => {
    expect(lookupVocabTerm(index, "surface", "OS::Windows::11")?.name).toBe(
      "OS::Windows::11",
    );
    expect(lookupVocabTerm(index, "surface", "windows")?.name).toBe("Windows");
    expect(
      lookupVocabTerm(index, "detection.composition", "Risk")?.description,
    ).toBe("Risk scoring strategy");
  });
});
