import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  hasVisibilitySync,
  objectRouteParams,
  plainDescription,
  readBundle,
} from "@/lib/data/server";
import type { RawExplorerBundle } from "@/lib/opentide/types";

const OBJECTIVE = "00000000-0000-4000-8000-0000000000a1";
const SIGNAL = "00000000-0000-4000-8000-0000000000a2";

/** An export that leaves its objective's signals embedded, as `opentide generate` may. */
const raw = {
  version: "0.2.0",
  generatedAt: "",
  flatIndex: {
    [OBJECTIVE]: {
      name: "Detect spraying",
      metadata: { uuid: OBJECTIVE, schema: "objective::1.0" },
      objective: { signals: [{ uuid: SIGNAL, name: "Failed sign-ins" }] },
    },
  },
  summaries: [
    {
      uuid: OBJECTIVE,
      type: "objective",
      name: "Detect spraying",
      techniques: [],
      relatedCount: 0,
    },
  ],
} as unknown as RawExplorerBundle;

describe("objectRouteParams", () => {
  it("has a permalink for every signal the client promotes", () => {
    expect(objectRouteParams(readBundle(raw))).toEqual([
      { type: "objectives", uuid: OBJECTIVE },
      { type: "signals", uuid: SIGNAL },
    ]);
  });

  it("gives an empty corpus the one page a static export needs", () => {
    const empty = readBundle({ ...raw, flatIndex: {}, summaries: [] });
    expect(objectRouteParams(empty)).toHaveLength(1);
  });

  it("skips an unknown type and an id that cannot be a folder", () => {
    const bundle = readBundle(raw);
    const [summary] = bundle.summaries;
    const params = objectRouteParams({
      ...bundle,
      summaries: [
        summary!,
        { ...summary!, type: "dataset" as never },
        { ...summary!, uuid: "../../etc" },
      ],
    });
    expect(params).toEqual([{ type: "objectives", uuid: OBJECTIVE }]);
  });
});

describe("hasVisibilitySync", () => {
  it("says whether the corpus exported its visibility", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explorer-data-"));
    try {
      expect(hasVisibilitySync(dir)).toBe(false);
      fs.writeFileSync(path.join(dir, "explorer.visibility.json"), "{}");
      expect(hasVisibilitySync(dir)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("plainDescription", () => {
  it("drops markdown, keeps identifiers, and cuts at a word", () => {
    expect(plainDescription("**Uses** [the table](https://x) `Sign_In`")).toBe(
      "Uses the table Sign_In",
    );
    expect(plainDescription("one two three", 9)).toBe("one two…");
  });
});
