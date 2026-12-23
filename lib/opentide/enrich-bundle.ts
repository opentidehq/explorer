import { SIGNAL_OBJECTIVE_KEY, idResolver } from "@/lib/opentide/graph";
import {
  asArray,
  asRecord,
  asStrings,
  asText,
  emptyIndex,
} from "@/lib/opentide/json";
import {
  OBJECT_TYPES,
  type BundleObjectSummary,
  type BundleSource,
  type ExplorerBundle,
  type ModelsIndex,
  type ObjectBody,
  type ObjectType,
  type StagingIndex,
} from "@/lib/opentide/types";

/**
 * Embedded signals have no schema of their own: this names their shape for the views, in
 * bundles whose generator gives them none.
 */
const SIGNAL_SCHEMA = "signal::1.0";

function isObjectType(value: unknown): value is ObjectType {
  return OBJECT_TYPES.includes(value as ObjectType);
}

/** One summary per object, its fields of the types they claim, or absent. */
function readSummaries(summaries: unknown): Map<string, BundleObjectSummary> {
  const byId = new Map<string, BundleObjectSummary>();
  for (const value of asArray(summaries)) {
    const summary = asRecord(value);
    const uuid = asText(summary?.uuid);
    const type = summary?.type;
    if (!summary || !uuid || !isObjectType(type) || byId.has(uuid)) continue;
    const { version, relatedCount } = summary;
    byId.set(uuid, {
      uuid,
      type,
      name: asText(summary.name) ?? uuid,
      schema: asText(summary.schema),
      version: typeof version === "number" ? version : undefined,
      tlp: asText(summary.tlp),
      status: asText(summary.status),
      techniques: asStrings(summary.techniques),
      actors: asStrings(summary.actors),
      relatedCount: typeof relatedCount === "number" ? relatedCount : 0,
      platforms: asStrings(summary.platforms),
      path: asText(summary.path),
    });
  }
  return byId;
}

/** Where each rule is deployed; without the index, what the rules' own statuses say. */
function readStagingIndex(
  value: unknown,
  summaries: Iterable<BundleObjectSummary>,
): StagingIndex {
  const index = asRecord(value);
  if (!index) {
    const rules = [...summaries].filter(({ type }) => type === "rule");
    const having = (wanted: string) =>
      rules.flatMap(({ uuid, status }) =>
        status?.toUpperCase() === wanted ? uuid : [],
      );
    return {
      deployments: emptyIndex(),
      stagingObjects: having("STAGING"),
      productionObjects: having("PRODUCTION"),
    };
  }
  const deployments = emptyIndex<Record<string, string>>();
  for (const [uuid, statuses] of Object.entries(
    asRecord(index.deployments) ?? {},
  )) {
    const platforms = emptyIndex<string>();
    for (const [platform, status] of Object.entries(asRecord(statuses) ?? {})) {
      if (typeof status === "string") platforms[platform] = status;
    }
    deployments[uuid] = platforms;
  }
  return {
    deployments,
    stagingObjects: asStrings(index.stagingObjects),
    productionObjects: asStrings(index.productionObjects),
  };
}

function readSource(value: unknown): BundleSource | undefined {
  const source = asRecord(value);
  // Addresses under it are written with what follows: `…/tree/main`.
  const repository = asText(source?.repository)?.replace(/(\.git)?\/*$/, "");
  const ref = asText(source?.ref);
  return repository && ref ? { repository, ref } : undefined;
}

/**
 * A signal's body, whoever wrote it: this repository's generator names the objective in
 * `_objective`, `opentide generate explorer` in `owner`, and an entry read out of its
 * objective says nothing.
 */
function signalBody(
  id: string,
  body: ObjectBody,
  objective?: string,
): ObjectBody {
  const { owner, ...rest } = body;
  const named = rest[SIGNAL_OBJECTIVE_KEY] ?? owner ?? objective;
  return {
    ...rest,
    name: asText(rest.name) ?? "Embedded signal",
    metadata: {
      uuid: id,
      schema: SIGNAL_SCHEMA,
      ...asRecord(rest.metadata),
    },
    ...(named === undefined ? {} : { [SIGNAL_OBJECTIVE_KEY]: named }),
  };
}

/** The summary of an object the generator gave none: an embedded signal, a model alone. */
function missingSummary(
  uuid: string,
  type: ObjectType,
  body: ObjectBody,
): BundleObjectSummary {
  // A signal has a severity, not a deployment status; the generators give it none either.
  return {
    uuid,
    type,
    name: asText(body.name) ?? uuid,
    schema:
      type === "signal"
        ? SIGNAL_SCHEMA
        : asText(asRecord(body.metadata)?.schema),
    techniques: [],
    actors: [],
    relatedCount: 1 + asStrings(body.entities).length,
    platforms: [],
  };
}

/**
 * The bundle every view reads, from whichever generator wrote it. A corpus is third-party
 * content, so what is malformed is dropped here, once: after this, every summary has a known
 * type, a body and a unique id, and every index can be read with any key. Signals embedded in
 * an objective become objects of their own.
 */
export function enrichBundle(bundle: ExplorerBundle): ExplorerBundle {
  const summaries = readSummaries(bundle.summaries);
  const types = new Map<string, ObjectType>();
  const flatIndex = emptyIndex<ObjectBody>();
  const models: ModelsIndex = {
    threat: emptyIndex(),
    objective: emptyIndex(),
    signal: emptyIndex(),
    rule: emptyIndex(),
  };
  const put = (type: ObjectType, id: string, body: ObjectBody) => {
    // An id is one object's: the first that claims it.
    if (types.has(id)) return;
    types.set(id, type);
    flatIndex[id] = models[type][id] =
      type === "signal" ? signalBody(id, body) : body;
  };

  for (const { uuid, type, name } of summaries.values()) {
    const body =
      asRecord(bundle.flatIndex[uuid]) ?? asRecord(bundle.models[type]?.[uuid]);
    put(type, uuid, body ?? { name });
  }
  for (const type of OBJECT_TYPES) {
    for (const [id, value] of Object.entries(bundle.models[type] ?? {})) {
      const body = asRecord(value);
      if (body) put(type, id, body);
    }
  }

  let resolve = idResolver(types.keys());
  const embedded = new Map<string, string>();
  for (const [objective, body] of Object.entries(models.objective)) {
    for (const value of asArray(asRecord(body.objective)?.signals)) {
      const entry = asRecord(value);
      const id = asText(entry?.uuid);
      const key = id?.toLowerCase();
      if (!entry || !id || !key || resolve(id) || embedded.has(key)) continue;
      embedded.set(key, id);
      put("signal", id, signalBody(id, entry, objective));
    }
  }
  for (const [id, type] of types) {
    const summary = summaries.get(id);
    if (!summary) summaries.set(id, missingSummary(id, type, flatIndex[id]!));
    else if (type === "signal") summary.schema ??= SIGNAL_SCHEMA;
  }

  resolve = idResolver(types.keys());
  const chaining = emptyIndex<Record<string, string[]>>();
  for (const [reference, value] of Object.entries(bundle.chaining)) {
    const source = resolve(reference);
    if (!source) continue;
    const relations = (chaining[source] ??= emptyIndex());
    for (const [relation, targets] of Object.entries(asRecord(value) ?? {})) {
      relations[relation] = asStrings(targets).flatMap((t) => resolve(t) ?? []);
    }
  }

  return {
    version: bundle.version,
    generatedAt: asText(bundle.generatedAt) ?? "",
    models,
    flatIndex,
    chaining,
    signals: models.signal,
    summaries: [...summaries.values()],
    stagingIndex: readStagingIndex(bundle.stagingIndex, summaries.values()),
    source: readSource(bundle.source),
  };
}
