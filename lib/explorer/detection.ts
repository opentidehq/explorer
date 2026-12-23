import {
  objectiveRules,
  ruleCoverage,
  threatsWithRules,
} from "@/lib/opentide/coverage";
import {
  childs,
  getType,
  signalObjective,
  type GraphContext,
} from "@/lib/opentide/graph";

/**
 * How far detection gets for an object: `none`, an `objective` that says what to look for, or
 * a `rule` that looks for it. The sea draws them red, yellow, and yellow with a solid core.
 * Partial cover (a rule of another objective that shares a signal) does not count, as in
 * specs/cross-object/coverage.
 */
export const DETECTIONS = ["none", "objective", "rule"] as const;
export type Detection = (typeof DETECTIONS)[number];

const caughtIn = new WeakMap<GraphContext, Set<string>>();

export function detectionOf(graph: GraphContext, id: string): Detection {
  switch (getType(graph, id)) {
    case "threat": {
      let caught = caughtIn.get(graph);
      if (!caught) caughtIn.set(graph, (caught = threatsWithRules(graph)));
      if (caught.has(id)) return "rule";
      return childs(graph, id).length ? "objective" : "none";
    }
    case "objective":
      return objectiveRules(graph, id).direct.length ? "rule" : "objective";
    case "signal": {
      // A rule that names one signal of the objective covers that signal alone.
      const objective = signalObjective(graph, id);
      const rules = objective ? objectiveRules(graph, objective).direct : [];
      return rules.some((rule) => {
        const scope = ruleCoverage(graph, rule)?.scope;
        return !scope || scope === id;
      })
        ? "rule"
        : "objective";
    }
    case "rule":
      return "rule";
    default:
      return "none";
  }
}
