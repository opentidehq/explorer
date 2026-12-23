import {
  effectiveSignals,
  getType,
  parents,
  signalObjective,
  type GraphContext,
} from "./graph";

/**
 * What a rule covers (specs/cross-object/coverage, RFC 0011). Directly: the objective its
 * `detection_model` names, or the objective of the signal it names. Indirectly: the other
 * objectives that use one of the same signals. Indirect cover is partial, and any view that
 * shows it must say so.
 */
export interface RuleCoverage {
  objective: string;
  /** The one signal a signal-level `detection_model` narrows the cover to, else null. */
  scope: string | null;
  /** Threats of the objective. */
  threats: readonly string[];
  indirect: IndirectCoverage[];
}

export interface IndirectCoverage {
  objective: string;
  /** `owns`: it defines one of the shared signals. `shares`: it reuses them too. */
  reason: "owns" | "shares";
  /** The shared signals. */
  via: string[];
  threats: readonly string[];
}

/** Objectives per signal they use. */
const consumersOf = new WeakMap<GraphContext, Map<string, string[]>>();

function consumers(ctx: GraphContext): Map<string, string[]> {
  let index = consumersOf.get(ctx);
  if (!index) {
    index = new Map();
    for (const [objective, signals] of ctx.signals) {
      for (const { id } of signals) {
        const list = index.get(id);
        if (list) list.push(objective);
        else index.set(id, [objective]);
      }
    }
    consumersOf.set(ctx, index);
  }
  return index;
}

export function ruleCoverage(
  ctx: GraphContext,
  ruleId: string,
): RuleCoverage | null {
  const model = getType(ctx, ruleId) === "rule" && parents(ctx, ruleId)[0];
  if (!model) return null;
  const scope = getType(ctx, model) === "signal" ? model : null;
  const objective = scope ? signalObjective(ctx, scope) : model;
  if (!objective) return null;

  const signals = scope
    ? [scope]
    : effectiveSignals(ctx, objective).map(({ id }) => id);
  const via = new Map<string, string[]>();
  for (const signal of signals) {
    for (const other of consumers(ctx).get(signal) ?? []) {
      if (other === objective) continue;
      const list = via.get(other);
      if (list) list.push(signal);
      else via.set(other, [signal]);
    }
  }

  return {
    objective,
    scope,
    threats: parents(ctx, objective),
    indirect: [...via]
      .map(([other, shared]) => ({
        objective: other,
        reason: shared.some((id) => signalObjective(ctx, id) === other)
          ? ("owns" as const)
          : ("shares" as const),
        via: shared.toSorted(),
        threats: parents(ctx, other),
      }))
      .toSorted((a, b) => (a.objective < b.objective ? -1 : 1)),
  };
}

export interface ObjectiveRules {
  /** Rules whose detection model is the objective or a signal it defines. */
  direct: string[];
  /** Rules of other objectives that share a signal with it: partial cover. */
  partial: string[];
}

const rulesOf = new WeakMap<GraphContext, Map<string, ObjectiveRules>>();

/** The rules that cover an objective, directly and in part. */
export function objectiveRules(
  ctx: GraphContext,
  objectiveId: string,
): ObjectiveRules {
  let index = rulesOf.get(ctx);
  if (!index) {
    const built = new Map<string, ObjectiveRules>();
    const entry = (id: string) => {
      let rules = built.get(id);
      if (!rules) built.set(id, (rules = { direct: [], partial: [] }));
      return rules;
    };
    for (const rule of Object.keys(ctx.models.rule)) {
      const coverage = ruleCoverage(ctx, rule);
      if (!coverage) continue;
      entry(coverage.objective).direct.push(rule);
      for (const { objective } of coverage.indirect) {
        entry(objective).partial.push(rule);
      }
    }
    index = built;
    rulesOf.set(ctx, index);
  }
  return index.get(objectiveId) ?? { direct: [], partial: [] };
}

const signalRulesOf = new WeakMap<GraphContext, Map<string, string[]>>();

/**
 * The rules that implement a signal (RFC 0011): those that name it, and those that name an
 * objective that uses it, its own or one that reuses it.
 */
export function signalRules(
  ctx: GraphContext,
  signalId: string,
): readonly string[] {
  let index = signalRulesOf.get(ctx);
  if (!index) {
    index = new Map();
    for (const rule of Object.keys(ctx.models.rule)) {
      const model = parents(ctx, rule)[0];
      if (!model) continue;
      const signals =
        getType(ctx, model) === "signal"
          ? [model]
          : effectiveSignals(ctx, model).map(({ id }) => id);
      for (const signal of signals) {
        const rules = index.get(signal);
        if (rules) rules.push(rule);
        else index.set(signal, [rule]);
      }
    }
    signalRulesOf.set(ctx, index);
  }
  return index.get(signalId) ?? [];
}

/** Threats with a rule on an objective that names them. Partial cover does not count. */
export function threatsWithRules(ctx: GraphContext): Set<string> {
  const covered = new Set<string>();
  for (const objective of Object.keys(ctx.models.objective)) {
    if (!objectiveRules(ctx, objective).direct.length) continue;
    for (const threat of parents(ctx, objective)) covered.add(threat);
  }
  return covered;
}
