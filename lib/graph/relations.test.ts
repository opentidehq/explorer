import { describe, expect, it } from "vitest";
import { chained, idOf } from "@/lib/graph/graph-fixtures";
import {
  linkNotes,
  linksOf,
  otherEnd,
  relationGraph,
  relationWords,
} from "@/lib/graph/relations";

const read = (catalog: ReturnType<typeof chained>) =>
  relationGraph(catalog)
    .links.map(
      ({ source, target, relations }) =>
        `${catalog.summaries.get(source)!.name} ${relations.join("+")} ${catalog.summaries.get(target)!.name}`,
    )
    .toSorted();

describe("the links of the library", () => {
  it("point the way the attack runs, whichever threat wrote them", () => {
    expect(
      read(
        chained(
          ["t1", "t2", "t3", "t4"],
          ["t1 > t2", "t3 < t2", "t3 => t4", "t1 <= t4"],
        ),
      ),
    ).toEqual([
      "t1 precedes t2",
      "t2 precedes t3",
      "t3 enables t4",
      "t4 enables t1",
    ]);
  });

  it("are one link with every relation between two objects in one direction", () => {
    expect(
      read(chained(["t1", "t2"], ["t1 => t2", "t2 < t1", "t2 -| t1"])),
    ).toEqual(["t1 precedes+enables t2", "t2 form t1"]);
  });

  it("have no direction when both threats support each other", () => {
    expect(read(chained(["t1", "t2"], ["t2 ~ t1", "t1 ~ t2"]))).toEqual([
      "t1 with t2",
    ]);
  });

  it("leave out what is not in the library, and a threat's link to itself", () => {
    expect(read(chained(["t1"], ["t1 > t9", "t1 > t1"]))).toEqual([]);
  });

  it("lead from a threat to its rules", () => {
    const catalog = chained(["t1"], [], {
      o1: { threats: ["t1"], signals: { s1: ["r1"] } },
    });
    expect(read(catalog)).toEqual([
      "o1 detected s1",
      "s1 detected r1",
      "t1 detected o1",
    ]);
    const [link] = linksOf(relationGraph(catalog), idOf("t1"));
    expect(otherEnd(link!, idOf("t1"))).toBe(idOf("o1"));
    expect(linksOf(relationGraph(catalog), "nobody")).toEqual([]);
  });
});

describe("a link in words", () => {
  const threats = { source: "threat", target: "threat" } as const;

  it("reads from either of its ends", () => {
    expect(relationWords("precedes", "out", threats)).toBe("precedes");
    expect(relationWords("precedes", "in", threats)).toBe("comes after");
    expect(relationWords("enables", "in", threats)).toBe("is enabled by");
    expect(relationWords("form", "in", threats)).toBe("has the form");
  });

  it("says what detection does at each step", () => {
    const words = (
      source: "threat" | "objective" | "signal",
      target: "objective" | "signal" | "rule",
    ) => relationWords("detected", "out", { source, target });
    expect(words("threat", "objective")).toBe("is watched by");
    expect(words("objective", "signal")).toBe("looks for the signal");
    expect(words("signal", "rule")).toBe("is implemented by");
  });

  it("carries what its author wrote, once when both files say it", () => {
    const catalog = chained(["t1", "t2"], ["t1 > t2", "t2 < t1"]);
    const notes = linkNotes(catalog, {
      source: idOf("t1"),
      target: idOf("t2"),
    });
    expect(notes).toEqual([
      {
        writer: idOf("t1"),
        written: "sequence::preceeds",
        description: "How t1 leads to t2",
      },
      {
        writer: idOf("t2"),
        written: "sequence::succeeds",
        description: "How t2 leads to t1",
      },
    ]);
  });
});
