import { asArray, asRecord, asStrings } from "./json";
import type { ModelsIndex, ObjectBody, ObjectType } from "./types";
import { OBJECT_TYPES } from "./types";

/** The parts of a bundle the ontology is read from. */
interface GraphSource {
  readonly models: ModelsIndex;
  readonly flatIndex: Record<string, ObjectBody>;
}

/**
 * The ontology of one bundle (an immutable snapshot), indexed once: every lookup below is a
 * read of these maps. Ids going in and out are the ones the bundle uses.
 */
export interface GraphContext extends GraphSource {
  /** The bundle's id for a reference, or null when the reference dangles. */
  readonly resolve: IdResolver;
  readonly types: ReadonlyMap<string, ObjectType>;
  readonly parents: ReadonlyMap<string, readonly string[]>;
  readonly children: ReadonlyMap<string, readonly string[]>;
  readonly signals: ReadonlyMap<string, readonly EffectiveSignal[]>;
}

/** A signal an objective uses: one it defines, or one it reuses from another objective. */
export interface EffectiveSignal {
  id: string;
  reused: boolean;
}

/**
 * Where the bundle keeps an embedded signal's objective. The spec gives a signal's `parent`
 * to its parent signal, so the generator never writes the objective there.
 */
export const SIGNAL_OBJECTIVE_KEY = "_objective";

/** ATT&CK keys across schema generations (specifications pin `mitre_attack`); rules use the last. */
const TECHNIQUE_KEYS = ["mitre_attack", "att&ck", "attack", "techniques"];

/** Fields that make an `objective.signals[]` entry a definition, not a `reuse` binding (RFC 0011). */
const SIGNAL_DEFINITION_FIELDS = [
  "name",
  "uuid",
  "description",
  "severity",
  "methodology",
  "entities",
  "data",
  "effort",
  "detectors",
  "examples",
  "parent",
];

export type IdResolver = (reference: unknown) => string | null;

/**
 * Finds the object a UUID reference names. Case does not matter in a UUID (specs, RFC 0011),
 * so `ABC…` written in one file is the `abc…` of another.
 */
export function idResolver(ids: Iterable<string>): IdResolver {
  const exact = new Set(ids);
  const folded = new Map<string, string>();
  for (const id of exact) {
    const key = id.toLowerCase();
    if (!folded.has(key)) folded.set(key, id);
  }
  return (reference) => {
    if (typeof reference !== "string") return null;
    if (exact.has(reference)) return reference;
    return folded.get(reference.toLowerCase()) ?? null;
  };
}

/** The section of a body named after its type; a signal's and a rule's fields are at its root. */
export function typeSection(
  type: ObjectType,
  body: ObjectBody | undefined,
): ObjectBody | undefined {
  return type === "threat" || type === "objective"
    ? asRecord(body?.[type])
    : body;
}

/** ATT&CK technique ids written on the object itself, whichever key its schema uses. */
export function ownTechniques(
  type: ObjectType,
  body: ObjectBody | undefined,
): string[] {
  const section = typeSection(type, body);
  for (const key of TECHNIQUE_KEYS) {
    const ids = normalizeTechniques(asStrings(section?.[key]));
    if (ids.length) return ids;
  }
  return [];
}

/** Technique ids as ATT&CK writes them, each once. */
export function normalizeTechniques(ids: readonly string[]): string[] {
  return [...new Set(ids.map((id) => id.trim().toUpperCase()).filter(Boolean))];
}

class Relations {
  private readonly lists = new Map<string, string[]>();

  add(from: string, to: string): void {
    const list = this.lists.get(from);
    if (!list) this.lists.set(from, [to]);
    else if (!list.includes(to)) list.push(to);
  }

  get map(): ReadonlyMap<string, readonly string[]> {
    return this.lists;
  }
}

/** The signal an `objective.signals[]` entry binds with `reuse`, when the entry is a binding. */
function reuseBinding(entry: ObjectBody): unknown {
  if (SIGNAL_DEFINITION_FIELDS.some((field) => Object.hasOwn(entry, field))) {
    return undefined;
  }
  return entry["reuse"];
}

export function createGraphContext(source: GraphSource): GraphContext {
  const { models, flatIndex } = source;
  const resolve = idResolver(Object.keys(flatIndex));

  const types = new Map<string, ObjectType>();
  for (const type of OBJECT_TYPES) {
    for (const id of Object.keys(models[type])) types.set(id, type);
  }
  /** The object of this type a reference names. */
  const named = (reference: unknown, ...wanted: ObjectType[]) => {
    const id = resolve(reference);
    const type = id === null ? undefined : types.get(id);
    return id !== null && type && wanted.includes(type) ? id : null;
  };

  const parentsOf = new Relations();
  const childrenOf = new Relations();
  const link = (parent: string, child: string) => {
    parentsOf.add(child, parent);
    childrenOf.add(parent, child);
  };

  for (const [id, body] of Object.entries(models.objective)) {
    for (const reference of asStrings(asRecord(body["objective"])?.threats)) {
      const threat = named(reference, "threat");
      if (threat) link(threat, id);
    }
  }

  const owners = new Map<string, string>();
  for (const [id, body] of Object.entries(models.signal)) {
    // Bundles from earlier generators put the objective in `parent`, which the spec gives to
    // a parent signal, so `parent` counts as whichever of the two it names.
    const owner =
      named(body[SIGNAL_OBJECTIVE_KEY], "objective") ??
      named(body["parent"], "objective");
    if (owner) {
      owners.set(id, owner);
      link(owner, id);
    }
    const parent = named(body["parent"], "signal");
    if (parent && parent !== id) link(parent, id);
  }

  const signals = new Map<string, EffectiveSignal[]>();
  for (const [id, body] of Object.entries(models.objective)) {
    const used = new Map<string, EffectiveSignal>();
    const include = (signal: string | null) => {
      if (signal && !used.has(signal)) {
        used.set(signal, { id: signal, reused: owners.get(signal) !== id });
      }
    };
    const canReuse = asRecord(body["metadata"])?.schema !== "objective::1.0";
    for (const value of asArray(asRecord(body["objective"])?.signals)) {
      const entry = asRecord(value);
      if (!entry) continue;
      const binding = reuseBinding(entry);
      if (binding !== undefined) {
        if (canReuse) include(named(binding, "signal"));
        continue;
      }
      // A UUID has one definition: a later objective's copy adds nothing.
      const defined = named(entry["uuid"], "signal");
      if (defined && owners.get(defined) === id) include(defined);
    }
    // Signals the bundle ships beside the objective without repeating them in its list.
    for (const child of childrenOf.map.get(id) ?? []) include(child);
    signals.set(id, [...used.values()]);
    for (const { id: signal, reused } of used.values()) {
      if (reused) childrenOf.add(id, signal);
    }
  }

  for (const [id, body] of Object.entries(models.rule)) {
    const written = body["detection_model"] ?? asRecord(body["tags"])?.coretide;
    for (const reference of asStrings(written)) {
      const model = named(reference, "objective", "signal");
      if (model) link(model, id);
    }
  }

  return {
    models,
    flatIndex,
    resolve,
    types,
    parents: parentsOf.map,
    children: childrenOf.map,
    signals,
  };
}

const NONE: readonly never[] = [];

export function getType(ctx: GraphContext, id: string): ObjectType | null {
  return ctx.types.get(id) ?? null;
}

/**
 * What an object is written under: an objective's threats; a signal's objective, and its
 * parent signal when it has one; a rule's detection model. Dangling references are left out.
 */
export function parents(ctx: GraphContext, id: string): readonly string[] {
  return ctx.parents.get(id) ?? NONE;
}

/** What names this object as a parent, and for an objective also the signals it reuses. */
export function childs(ctx: GraphContext, id: string): readonly string[] {
  return ctx.children.get(id) ?? NONE;
}

/** The signals an objective uses, in the order it lists them, each once (RFC 0011). */
export function effectiveSignals(
  ctx: GraphContext,
  objectiveId: string,
): readonly EffectiveSignal[] {
  return ctx.signals.get(objectiveId) ?? NONE;
}

/** The objective a signal is defined in. */
export function signalObjective(
  ctx: GraphContext,
  signalId: string,
): string | null {
  return (
    parents(ctx, signalId).find((id) => getType(ctx, id) === "objective") ??
    null
  );
}

/** The first of these ids, in their order, that any string in a value contains. */
function firstMentioned(value: unknown, ids: readonly string[]): string | null {
  const wanted = ids.map((id) => id.toLowerCase());
  let best = wanted.length;
  const visit = (node: unknown): void => {
    if (typeof node === "string") {
      const text = node.toLowerCase();
      for (let i = 0; i < best; i += 1) {
        if (text.includes(wanted[i]!)) best = i;
      }
    } else if (node !== null && typeof node === "object") {
      for (const child of Object.values(node)) if (best > 0) visit(child);
    }
  };
  visit(value);
  return ids[best] ?? null;
}

/**
 * The signal a rule implements when its `detection_model` is that signal's objective: a rule
 * names one model, so authors point at the signal from the rule's text. A reading aid for
 * the graph; coverage (`ruleCoverage`) follows the spec and does not use it.
 */
export function mentionedSignal(
  ctx: GraphContext,
  ruleId: string,
  objectiveId: string,
): string | null {
  const defined = effectiveSignals(ctx, objectiveId).flatMap((signal) =>
    signal.reused ? [] : [signal.id],
  );
  return defined.length ? firstMentioned(ctx.flatIndex[ruleId], defined) : null;
}

/**
 * ATT&CK techniques of an object as `opentide` resolves them: a threat's own; an objective's
 * own, else its threats'; a signal's objective's; a rule's own and its detection model's.
 */
export function techniquesResolver(ctx: GraphContext, id: string): string[] {
  const type = getType(ctx, id);
  if (!type) return [];
  const own = ownTechniques(type, ctx.flatIndex[id]);
  switch (type) {
    case "threat":
      return own;
    case "objective":
      return own.length ? own : inherited(ctx, parents(ctx, id));
    case "signal": {
      const objective = signalObjective(ctx, id);
      return objective ? techniquesResolver(ctx, objective) : [];
    }
    case "rule":
      return [...new Set([...own, ...inherited(ctx, parents(ctx, id))])];
  }
}

function inherited(ctx: GraphContext, ids: readonly string[]): string[] {
  return [...new Set(ids.flatMap((id) => techniquesResolver(ctx, id)))];
}
