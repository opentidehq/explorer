import type { AttackShow } from "@/lib/explorer/route";
import { describe, expect, it } from "vitest";
import {
  coverageLevel,
  findTechnique,
  hyphenated,
  orderedObjects,
  sortTechniqueRows,
  standingOf,
  subTechniqueName,
  tacticColumns,
  techniqueRows,
} from "@/lib/graph/attack-columns";
import type {
  AttackMatrixModel,
  AttackTechniqueMapping,
} from "@/lib/graph/attack-mapping";
import type { ObjectType } from "@/lib/opentide/types";

function technique(
  techniqueId: string,
  name: string,
  tactic: string,
  roles: ObjectType[] = [],
): AttackTechniqueMapping {
  return {
    techniqueId,
    name,
    tactic,
    matrix: "Enterprise",
    objects: roles.map((role, i) => ({
      id: `${techniqueId}-${i}`,
      name: `${role} ${i}`,
      role,
    })),
    detections: roles.filter((role) => role !== "threat").length,
  };
}

const TECHNIQUES = [
  technique("T1047", "Windows Management Instrumentation", "execution", [
    "threat",
    "threat",
  ]),
  technique("T1059", "Command and Scripting Interpreter", "execution"),
  technique(
    "T1059.001",
    "Command and Scripting Interpreter: PowerShell",
    "execution",
    ["threat", "objective", "rule"],
  ),
  technique(
    "T1059.004",
    "Command and Scripting Interpreter: Unix Shell",
    "execution",
    ["threat"],
  ),
  technique("T1078", "Valid Accounts", "persistence", ["threat", "objective"]),
  technique("T1078", "Valid Accounts", "initial-access", [
    "threat",
    "objective",
  ]),
  technique("T1566", "Phishing", "initial-access"),
];

const MODEL: AttackMatrixModel = {
  matrix: "Enterprise",
  versionLabel: null,
  tactics: ["initial-access", "execution", "persistence"],
  techniques: TECHNIQUES,
  techniqueById: new Map(TECHNIQUES.map((t) => [t.techniqueId, t])),
};

const shape = (show: AttackShow, text = "") =>
  tacticColumns(MODEL, { show, text }).map((column) => [
    column.tactic,
    column.families.map(({ head, subs }) =>
      [head, ...subs].map((t) => t.techniqueId).join("+"),
    ),
  ]);

describe("coverageLevel", () => {
  it("tells a gap from a described detection, a rule and a technique nothing names", () => {
    const level = (...roles: ObjectType[]) =>
      coverageLevel(technique("T1", "x", "t", roles));
    expect(level()).toBe("none");
    expect(level("threat")).toBe("gap");
    expect(level("threat", "objective")).toBe("described");
    expect(level("signal")).toBe("described");
    expect(level("threat", "objective", "rule")).toBe("rule");
  });
});

describe("tacticColumns", () => {
  it("folds sub-techniques under their technique, even one the library does not name", () => {
    expect(shape("used")).toEqual([
      ["initial-access", ["T1078"]],
      ["execution", ["T1059+T1059.001+T1059.004", "T1047"]],
      ["persistence", ["T1078"]],
    ]);
  });

  it("shows only the gaps, only what has an objective, or only what has a rule, and leaves empty tactics out", () => {
    expect(shape("gaps")).toEqual([
      ["execution", ["T1059+T1059.004", "T1047"]],
    ]);
    expect(shape("objective")).toEqual([
      ["initial-access", ["T1078"]],
      ["persistence", ["T1078"]],
    ]);
    expect(shape("rules")).toEqual([["execution", ["T1059+T1059.001"]]]);
    expect(shape("all")[0]).toEqual(["initial-access", ["T1566", "T1078"]]);
  });

  it("finds by the start of an id or by the words of a name", () => {
    expect(shape("used", "t1059.0")).toEqual([
      ["execution", ["T1059+T1059.001+T1059.004"]],
    ]);
    expect(shape("used", "shell unix")).toEqual([
      ["execution", ["T1059+T1059.004"]],
    ]);
    // A technique that matches keeps its sub-techniques.
    expect(shape("used", "scripting")).toEqual([
      ["execution", ["T1059+T1059.001+T1059.004"]],
    ]);
    expect(shape("used", "phishing")).toEqual([]);
  });

  it("opens a family whose sub-technique alone was found", () => {
    const found = (text: string) =>
      tacticColumns(MODEL, { show: "used", text })[0]!.families[0]!.found;
    expect(found("powershell")).toBe(true);
    expect(found("scripting")).toBe(false);
  });

  it("counts the whole tactic, whatever is shown of it", () => {
    const [column] = tacticColumns(MODEL, { show: "gaps", text: "unix" });
    expect(column!.standing).toEqual({
      total: 4,
      used: 3,
      detected: 1,
      objective: 0,
      gaps: 2,
    });
  });

  it("shows a sub-technique whose technique the vocabulary lacks by itself", () => {
    const orphan = technique("T9999.001", "Alone", "impact", ["threat"]);
    const model = {
      ...MODEL,
      tactics: ["impact"],
      techniques: [orphan],
      techniqueById: new Map([[orphan.techniqueId, orphan]]),
    };
    expect(
      tacticColumns(model, { show: "used", text: "" })[0]!.families,
    ).toEqual([{ head: orphan, subs: [], found: false }]);
  });
});

describe("the ranked list", () => {
  const ids = (options: Partial<Parameters<typeof techniqueRows>[1]> = {}) =>
    sortTechniqueRows(
      techniqueRows(MODEL, {
        show: "used",
        text: "",
        tactic: null,
        ...options,
      }),
      { key: "threat", descending: true },
    ).map((row) => row.technique.techniqueId);

  it("has each technique once, the one most threats use first", () => {
    expect(ids()).toEqual(["T1047", "T1059.001", "T1059.004", "T1078"]);
    expect(ids({ show: "gaps" })).toEqual(["T1047", "T1059.004"]);
  });

  it("keeps every tactic of a technique, and narrows to one", () => {
    const row = techniqueRows(MODEL, { show: "used", text: "", tactic: null });
    expect(row.at(-1)!.tactics).toEqual(["persistence", "initial-access"]);
    expect(ids({ tactic: "initial-access" })).toEqual(["T1078"]);
  });

  it("sorts by name and by any count", () => {
    const rows = techniqueRows(MODEL, { show: "used", text: "", tactic: null });
    const first = (key: "name" | "rule", descending: boolean) =>
      sortTechniqueRows(rows, { key, descending })[0]!.technique.techniqueId;
    expect(first("name", false)).toBe("T1059.001");
    expect(first("name", true)).toBe("T1047");
    expect(first("rule", true)).toBe("T1059.001");
  });
});

describe("helpers", () => {
  it("counts each technique once", () => {
    expect(standingOf(MODEL.techniqueById.values())).toEqual({
      total: 6,
      used: 4,
      detected: 1,
      objective: 1,
      gaps: 2,
    });
  });

  it("names a sub-technique without its technique's name", () => {
    expect(subTechniqueName(TECHNIQUES[2]!, TECHNIQUES[1]!)).toBe("PowerShell");
    expect(subTechniqueName(TECHNIQUES[0]!, TECHNIQUES[1]!)).toBe(
      "Windows Management Instrumentation",
    );
  });

  it("breaks only the long words of a name", () => {
    expect(hyphenated("Modify Authentication Process")).toBe(
      "Modify Authenti\u00adcation Process",
    );
    expect(hyphenated("Environmental Keying")).toBe(
      "Environ\u00admental Keying",
    );
    expect(hyphenated("SMB/Windows Admin Shares")).toBe(
      "SMB/\u200bWindows Admin Shares",
    );
    expect(hyphenated("System Time Discovery")).toBe("System Time Discovery");
  });

  it("lists threats first, then each type by name", () => {
    const objects = [
      { id: "r", name: "a", role: "rule" as const },
      { id: "t2", name: "b", role: "threat" as const },
      { id: "t1", name: "a", role: "threat" as const },
    ];
    expect(orderedObjects(objects).map((o) => o.id)).toEqual(["t1", "t2", "r"]);
  });

  it("finds a technique in whichever matrix has it, in any case", () => {
    const empty = { ...MODEL, techniqueById: new Map() };
    const modelOf = (kind: string) => (kind === "Mobile" ? MODEL : empty);
    expect(findTechnique(modelOf, " t1059.001 ")?.technique.name).toMatch(
      /PowerShell/,
    );
    expect(findTechnique(modelOf, "T0000")).toBeUndefined();
  });
});
