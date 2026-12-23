/**
 * The bundle layout a site ships (0.2): each object once, in `flatIndex`.
 *
 * `opentide generate explorer` writes 0.1, which repeats every object in `models` and the
 * signals a third time in `signals`, and names a signal's objective in `owner`. The explorer
 * reads the objective from `_objective`, as generate-mock-bundle.mjs writes it.
 */

/** Bundle layout version: 0.2 drops the `models` and `signals` copies of `flatIndex`. */
export const BUNDLE_VERSION = "0.2.0";

/**
 * Where an embedded signal's objective is kept. The spec gives `parent` to a signal's parent
 * signal, so the bundle never writes the objective there (lib/opentide/graph.ts reads both).
 */
export const SIGNAL_OBJECTIVE_KEY = "_objective";

/** @typedef {Record<string, unknown>} Json */

/**
 * @param {unknown} value
 * @returns {Json}
 */
function record(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? /** @type {Json} */ (value)
    : {};
}

/**
 * A signal as the explorer reads it: its objective's entry, with the metadata of an object
 * of its own. A body without `owner` is returned as it is.
 * @param {string} uuid
 * @param {Json} body
 * @returns {Json}
 */
function promotedSignal(uuid, body) {
  const { owner, ...signal } = body;
  if (typeof owner !== "string") return body;
  return {
    ...signal,
    name: signal.name ?? uuid,
    metadata: { uuid, schema: "signal::1.0", ...record(signal.metadata) },
    [SIGNAL_OBJECTIVE_KEY]: owner,
  };
}

/**
 * `bundle` in the 0.2 layout, whichever layout it came in.
 * @param {unknown} bundle
 * @returns {Json & { flatIndex: Record<string, Json>, summaries: Json[] }}
 */
export function slimBundle(bundle) {
  const { models, signals, ...rest } = record(bundle);
  if (!rest.flatIndex && !models) {
    throw new Error("it has no objects (neither flatIndex nor models)");
  }
  if (!Array.isArray(rest.summaries)) throw new Error("it has no summaries");

  const byType = record(models);
  // The copies agree; the union keeps an object only one of them has.
  const objects = Object.assign(
    {},
    record(signals),
    ...Object.values(byType).map(record),
    record(rest.flatIndex),
  );
  const signalIds = new Set([
    ...Object.keys(record(signals)),
    ...Object.keys(record(byType.signal)),
  ]);
  /** @type {Json[]} */
  const summaries = rest.summaries.map(record);
  for (const summary of summaries) {
    if (summary.type === "signal") signalIds.add(String(summary.uuid));
  }

  /** @type {Record<string, Json>} */
  const flatIndex = {};
  for (const [uuid, body] of Object.entries(objects)) {
    flatIndex[uuid] = signalIds.has(uuid)
      ? promotedSignal(uuid, record(body))
      : record(body);
  }

  return {
    ...rest,
    version: BUNDLE_VERSION,
    flatIndex,
    summaries: summaries.map((summary) =>
      summary.type === "signal" && !summary.schema
        ? { ...summary, schema: "signal::1.0" }
        : summary,
    ),
  };
}
