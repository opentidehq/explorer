import {
  ATTACK_MATRIX_KINDS,
  formatTacticLabel,
  type AttackMatrixKind,
  type AttackMatrixModel,
  type AttackObject,
  type AttackTechniqueMapping,
} from "@/lib/graph/attack-mapping";
import { OBJECT_TYPES, type ObjectType } from "@/lib/opentide/types";
import {
  ATTACK_SHOWS,
  type AttackShow,
  type Matrix,
} from "@/lib/explorer/route";
import { foldText } from "@/lib/search/text";

/**
 * A matrix as the coverage view draws it: a column per tactic, sub-techniques under their
 * technique, narrowed to what the reader asks for; and the same techniques ranked in a list.
 */

/**
 * How a technique stands: a threat uses it and nothing detects it (`gap`), an objective or a
 * signal says how to (`described`), a rule looks for it (`rule`), or the library never names it.
 */
export type CoverageLevel = "gap" | "described" | "rule" | "none";

export function coverageLevel({
  objects,
  detections,
}: Pick<AttackTechniqueMapping, "objects" | "detections">): CoverageLevel {
  if (!objects.length) return "none";
  if (!detections) return "gap";
  return objects.some((object) => object.role === "rule")
    ? "rule"
    : "described";
}

/**
 * Whether a technique is among those asked for. `theirs`: the techniques of the actors picked,
 * which every choice but `all` keeps to.
 */
export function shows(
  show: AttackShow,
  { techniqueId, objects, detections }: AttackTechniqueMapping,
  theirs: ReadonlySet<string> | null = null,
): boolean {
  if (show === "all") return true;
  if (theirs && !theirs.has(techniqueId)) return false;
  switch (show) {
    case "used":
      return objects.length > 0;
    case "gaps":
      return objects.length > 0 && !detections;
    case "objective":
      return coverageLevel({ objects, detections }) === "described";
    case "rules":
      return objects.some(({ role }) => role === "rule");
  }
}

/** How many techniques each choice shows. */
export function showCounts(
  techniques: Iterable<AttackTechniqueMapping>,
  theirs: ReadonlySet<string> | null = null,
): Record<AttackShow, number> {
  const counts = { used: 0, gaps: 0, objective: 0, rules: 0, all: 0 };
  for (const technique of techniques) {
    for (const show of ATTACK_SHOWS) {
      if (shows(show, technique, theirs)) counts[show] += 1;
    }
  }
  return counts;
}

export function countOf(objects: readonly AttackObject[], role: ObjectType) {
  return objects.filter((object) => object.role === role).length;
}

/** `T1059` of `T1059.001`; null for a technique that is not a sub-technique. */
export function parentTechnique(id: string): string | null {
  const dot = id.indexOf(".");
  return dot > 0 ? id.slice(0, dot) : null;
}

/** `PowerShell` of `Command and Scripting Interpreter: PowerShell`, under its technique. */
export function subTechniqueName(
  sub: Pick<AttackTechniqueMapping, "name">,
  parent: Pick<AttackTechniqueMapping, "name">,
): string {
  const prefix = `${parent.name}: `;
  return sub.name.startsWith(prefix) ? sub.name.slice(prefix.length) : sub.name;
}

const LONG_WORD = /[a-z]{10,}/gi;
const ENDING =
  /^(.{3,}?)(tration|mation|cation|tation|ation|ading|structure|phishing|naissance|ments?|mental|bilities|tories|graphy|promise|sonate|dencies)$/i;

/**
 * A name with soft hyphens in its longest words, and a place to break after a slash: a narrow
 * column would cut them anywhere.
 */
export function hyphenated(name: string): string {
  return name
    .replace(LONG_WORD, (word) => word.replace(ENDING, "$1\u00ad$2"))
    .replaceAll("/", "/\u200b");
}

export interface TechniqueFamily {
  /** The technique, or a sub-technique whose own technique the vocabulary lacks. */
  head: AttackTechniqueMapping;
  /** Its sub-techniques in this tactic that are shown. */
  subs: AttackTechniqueMapping[];
  /** A search found a sub-technique and not the head: the family opens. */
  found: boolean;
}

export interface TacticStanding {
  /** Techniques of the tactic, sub-techniques included. */
  total: number;
  /** Those an object names. */
  used: number;
  /** By a rule. */
  detected: number;
  /** With an objective, and no rule. */
  objective: number;
  gaps: number;
}

export interface TacticColumn {
  tactic: string;
  label: string;
  /** The whole tactic, whatever is shown of it; of the picked actors' techniques, if any. */
  standing: TacticStanding;
  families: TechniqueFamily[];
}

export function standingOf(
  techniques: Iterable<AttackTechniqueMapping>,
): TacticStanding {
  const standing = { total: 0, used: 0, detected: 0, objective: 0, gaps: 0 };
  for (const technique of techniques) {
    standing.total += 1;
    const level = coverageLevel(technique);
    if (level === "none") continue;
    standing.used += 1;
    if (level === "rule") standing.detected += 1;
    else if (level === "described") standing.objective += 1;
    else standing.gaps += 1;
  }
  return standing;
}

/** Whether a technique answers a search: its id from the start, or every word in its name. */
export function techniqueMatcher(
  text: string,
): (
  technique: Pick<AttackTechniqueMapping, "techniqueId" | "name">,
) => boolean {
  const words = foldText(text).split(" ").filter(Boolean);
  return ({ techniqueId, name }) => {
    if (!words.length) return true;
    const id = techniqueId.toLowerCase();
    const folded = foldText(name);
    return words.every((word) => id.startsWith(word) || folded.includes(word));
  };
}

const byName = (a: AttackTechniqueMapping, b: AttackTechniqueMapping) =>
  a.name.localeCompare(b.name);

interface Shown {
  show: AttackShow;
  text: string;
  /** The techniques of the actors picked. */
  theirs?: ReadonlySet<string> | null;
}

/** Columns with something to show, in the matrix's own order. */
export function tacticColumns(
  model: AttackMatrixModel,
  { show, text, theirs = null }: Shown,
): TacticColumn[] {
  const byTactic = new Map<string, AttackTechniqueMapping[]>();
  for (const technique of model.techniques) {
    const techniques = byTactic.get(technique.tactic);
    if (techniques) techniques.push(technique);
    else byTactic.set(technique.tactic, [technique]);
  }
  const matches = techniqueMatcher(text);
  const searching = text.trim() !== "";

  return model.tactics.flatMap((tactic) => {
    const techniques = byTactic.get(tactic) ?? [];
    const heads = new Map<string, AttackTechniqueMapping>();
    const subsOf = new Map<string, AttackTechniqueMapping[]>();
    for (const technique of techniques) {
      const parent = parentTechnique(technique.techniqueId);
      // A technique may sit in fewer tactics than its sub-techniques: it still heads them.
      const head = parent ? model.techniqueById.get(parent) : technique;
      const id = head?.techniqueId ?? technique.techniqueId;
      if (!heads.has(id)) heads.set(id, head ?? technique);
      if (head && parent) {
        const subs = subsOf.get(id);
        if (subs) subs.push(technique);
        else subsOf.set(id, [technique]);
      }
    }

    const families: TechniqueFamily[] = [];
    for (const [id, head] of heads) {
      const whole = !searching || matches(head);
      const subs = (subsOf.get(id) ?? []).filter(
        (sub) => shows(show, sub, theirs) && (whole || matches(sub)),
      );
      if (!subs.length && !(whole && shows(show, head, theirs))) continue;
      families.push({ head, subs, found: searching && !matches(head) });
    }
    if (!families.length) return [];
    // As attack.mitre.org orders a tactic.
    families.sort((a, b) => byName(a.head, b.head));
    for (const family of families) family.subs.sort(byName);
    return {
      tactic,
      label: formatTacticLabel(tactic),
      standing: standingOf(
        theirs
          ? techniques.filter(({ techniqueId }) => theirs.has(techniqueId))
          : techniques,
      ),
      families,
    };
  });
}

export interface TechniqueRow {
  technique: AttackTechniqueMapping;
  level: CoverageLevel;
  tactics: string[];
  counts: Record<ObjectType, number>;
}

/** Each technique of the matrix once, whatever number of tactics it is in. */
export function techniqueRows(
  model: AttackMatrixModel,
  { show, text, tactic, theirs = null }: Shown & { tactic: string | null },
): TechniqueRow[] {
  const matches = techniqueMatcher(text);
  const rows = new Map<string, TechniqueRow>();
  for (const technique of model.techniques) {
    const { techniqueId, objects } = technique;
    const row = rows.get(techniqueId);
    if (row) {
      row.tactics.push(technique.tactic);
      continue;
    }
    if (!shows(show, technique, theirs) || !matches(technique)) continue;
    const counts = { threat: 0, objective: 0, signal: 0, rule: 0 };
    for (const { role } of objects) counts[role] += 1;
    rows.set(techniqueId, {
      technique,
      level: coverageLevel(technique),
      tactics: [technique.tactic],
      counts,
    });
  }
  const list = [...rows.values()];
  return tactic ? list.filter((row) => row.tactics.includes(tactic)) : list;
}

export type TechniqueSortKey = "name" | ObjectType;
export interface TechniqueSort {
  key: TechniqueSortKey;
  descending: boolean;
}

/** Ties go to the technique more threats use, then the lower id. */
export function sortTechniqueRows(
  rows: readonly TechniqueRow[],
  { key, descending }: TechniqueSort,
): TechniqueRow[] {
  const by = (a: TechniqueRow, b: TechniqueRow) =>
    key === "name"
      ? a.technique.name.localeCompare(b.technique.name)
      : a.counts[key] - b.counts[key];
  return rows.toSorted(
    (a, b) =>
      (descending ? by(b, a) : by(a, b)) ||
      b.counts.threat - a.counts.threat ||
      (a.technique.techniqueId < b.technique.techniqueId ? -1 : 1),
  );
}

/** Objects in the order the technique pane lists them: threats first, each type by name. */
export function orderedObjects(
  objects: readonly AttackObject[],
): AttackObject[] {
  return objects.toSorted(
    (a, b) =>
      OBJECT_TYPES.indexOf(a.role) - OBJECT_TYPES.indexOf(b.role) ||
      a.name.localeCompare(b.name),
  );
}

export const MATRIX_KIND: Record<Matrix, AttackMatrixKind> = {
  enterprise: "Enterprise",
  ics: "ICS",
  mobile: "Mobile",
};

/** The model a technique is in, and the technique; undefined for an id in none of them. */
export function findTechnique(
  modelOf: (matrix: AttackMatrixKind) => AttackMatrixModel,
  id: string,
): { model: AttackMatrixModel; technique: AttackTechniqueMapping } | undefined {
  const wanted = id.trim().toUpperCase();
  for (const kind of ATTACK_MATRIX_KINDS) {
    const model = modelOf(kind);
    const technique = model.techniqueById.get(wanted);
    if (technique) return { model, technique };
  }
  return undefined;
}
