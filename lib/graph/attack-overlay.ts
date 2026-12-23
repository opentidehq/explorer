import type { AttackColour } from "@/lib/explorer/route";
import { coverageLevel } from "@/lib/graph/attack-columns";
import {
  resolveObjectTechniques,
  type AttackMatrixModel,
  type AttackTechniqueMapping,
} from "@/lib/graph/attack-mapping";
import type { GraphContext } from "@/lib/opentide/graph";
import type { BundleObjectSummary } from "@/lib/opentide/types";

/**
 * Whose techniques they are. The library ties an actor to a threat and a threat to its
 * techniques, so an actor's techniques are those of the threats that name it: what this
 * library knows of the actor, not all that ATT&CK has on it.
 */
export type ActorTechniques = ReadonlyMap<string, ReadonlySet<string>>;

export function actorTechniques(
  graph: GraphContext,
  threats: readonly BundleObjectSummary[],
  actorsOf: (threat: string) => readonly string[],
): ActorTechniques {
  const byActor = new Map<string, Set<string>>();
  for (const threat of threats) {
    const techniques = resolveObjectTechniques(graph, threat);
    for (const actor of actorsOf(threat.uuid)) {
      let theirs = byActor.get(actor);
      if (!theirs) byActor.set(actor, (theirs = new Set()));
      for (const technique of techniques) theirs.add(technique);
    }
  }
  return byActor;
}

/** How many of some actors use each technique. */
export function actorCounts(
  byActor: ActorTechniques,
  actors: Iterable<string>,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const actor of actors) {
    for (const id of byActor.get(actor) ?? []) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

export interface ActorStanding {
  /** Techniques of the matrix that any of them uses. */
  techniques: number;
  /** With neither an objective nor a rule. */
  gaps: number;
  /** With an objective, and no rule. */
  objective: number;
  rules: number;
}

/** What the actors picked use on this matrix, against what is detected. */
export function actorStanding(
  { techniqueById }: AttackMatrixModel,
  theirs: Iterable<string>,
): ActorStanding {
  const standing = { techniques: 0, gaps: 0, objective: 0, rules: 0 };
  for (const id of theirs) {
    const technique = techniqueById.get(id);
    if (!technique) continue;
    standing.techniques += 1;
    const level = coverageLevel(technique);
    if (level === "rule") standing.rules += 1;
    else if (level === "described") standing.objective += 1;
    else standing.gaps += 1;
  }
  return standing;
}

/* Colours ---------------------------------------------------------------------------------- */

/** Steps of a count's colour, from one to a lot; `least` is the lowest count of each. */
export interface CountScale {
  least: number[];
}

/** At most this many steps are told apart at a glance. */
const SCALE_STEPS = 5;

/**
 * Steps for counts up to a highest: each its own number while there are few, else steps that
 * widen, since most techniques are used once or twice and a few very often.
 */
export function countScale(highest: number): CountScale {
  if (highest <= SCALE_STEPS) {
    return {
      least: Array.from({ length: Math.max(highest, 0) }, (_, i) => i + 1),
    };
  }
  const least = [1];
  for (let i = 1; i < SCALE_STEPS; i += 1) {
    const next = Math.round(highest ** (i / SCALE_STEPS));
    least.push(Math.max(least[i - 1]! + 1, next));
  }
  return { least };
}

/** The step of a count, from 1; 0 for none. */
export function stepOfCount({ least }: CountScale, count: number): number {
  return least.findLastIndex((from) => count >= from) + 1;
}

/** `1`, `3 to 5`, `12 or more`. */
export function stepLabel({ least }: CountScale, i: number): string {
  const from = least[i]!;
  const next = least[i + 1];
  if (next === undefined) {
    return i > 0 && from - least[i - 1]! > 1 ? `${from} or more` : String(from);
  }
  return next - from > 1 ? `${from} to ${next - 1}` : String(from);
}

/** From one to a lot, light to dark: the sequential steps of the matrix. */
export const COUNT_COLOURS = [
  "#dfe6ff",
  "#aebcff",
  "#7d92f5",
  "#3f57cf",
  "#001489",
] as const;

/** The colours of a scale's steps: the last is the darkest, however few there are. */
export function scaleColour(
  step: number,
  steps: number,
): (typeof COUNT_COLOURS)[number] {
  const at =
    steps <= 1
      ? 2
      : Math.round(((step - 1) * (COUNT_COLOURS.length - 1)) / (steps - 1));
  return COUNT_COLOURS[Math.min(at, COUNT_COLOURS.length - 1)]!;
}

/** Whether a step is dark enough for white text. */
export function isDarkStep(step: number, steps: number): boolean {
  return COUNT_COLOURS.indexOf(scaleColour(step, steps)) >= 3;
}

export function countFor(
  { techniqueId, objects }: AttackTechniqueMapping,
  colour: Exclude<AttackColour, "detection">,
  actors: ReadonlyMap<string, number>,
): number {
  switch (colour) {
    case "actors":
      return actors.get(techniqueId) ?? 0;
    case "threats":
      return objects.filter(({ role }) => role === "threat").length;
    case "rules":
      return objects.filter(({ role }) => role === "rule").length;
  }
}

/** The highest count on a matrix: the end of its scale, whatever is shown of it. */
export function highestCount(
  { techniqueById }: AttackMatrixModel,
  colour: Exclude<AttackColour, "detection">,
  actors: ReadonlyMap<string, number>,
): number {
  let highest = 0;
  for (const technique of techniqueById.values()) {
    highest = Math.max(highest, countFor(technique, colour, actors));
  }
  return highest;
}
