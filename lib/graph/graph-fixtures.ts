import type { Catalog } from "@/lib/explorer/catalog";
import { makeCatalog, type FixtureObject } from "@/lib/explorer/test-fixtures";

/** Small libraries for tests of the graph, written as `"a > b"`. */

const WRITTEN: Record<string, string> = {
  ">": "sequence::preceeds",
  "<": "sequence::succeeds",
  "=>": "support::enabled",
  "<=": "support::enabling",
  "-|": "atomicity::implements",
  "|-": "atomicity::implemented",
  "~": "support::synergize",
};

/** `t1` → the id of that threat, `o1` of that objective, `s1` a signal, `r1` a rule. */
export function idOf(name: string): string {
  const kind = { t: "1", o: "2", s: "3", r: "4" }[name.charAt(0)] ?? "9";
  const number = name.slice(1).padStart(7, "0");
  return `${kind}${number}-0000-4000-8000-000000000000`;
}

export const nameIn = (catalog: Catalog, id: string) =>
  catalog.summaries.get(id)!.name;

/**
 * @param threats All of them, by name, in any order.
 * @param links Chains such as `t1 > t2`; the first writes the link.
 * @param detections Objectives with what they watch, their signals, and the signals' rules:
 * `{ o1: { threats: ["t1"], signals: { s1: ["r1"] } } }`.
 */
export function chained(
  threats: readonly string[],
  links: readonly string[] = [],
  detections: Record<
    string,
    { threats: readonly string[]; signals?: Record<string, readonly string[]> }
  > = {},
): Catalog {
  const chaining: Record<string, Record<string, string[]>> = {};
  const bodies = new Map<string, Array<Record<string, unknown>>>();
  for (const link of links) {
    const [from, sign, to] = link.split(" ") as [string, string, string];
    const written = WRITTEN[sign]!;
    ((chaining[idOf(from)] ??= {})[written] ??= []).push(idOf(to));
    const list = bodies.get(from) ?? [];
    bodies.set(from, list);
    list.push({
      relation: written,
      vector: idOf(to),
      description: `How ${from} leads to ${to}`,
    });
  }
  const objects: FixtureObject[] = threats.map((name) => ({
    id: idOf(name),
    type: "threat",
    name,
    body: { threat: { chaining: bodies.get(name) ?? [] } },
  }));
  for (const [objective, { threats: watched, signals = {} }] of Object.entries(
    detections,
  )) {
    objects.push({
      id: idOf(objective),
      type: "objective",
      name: objective,
      body: { objective: { threats: watched.map(idOf) } },
    });
    for (const [signal, rules] of Object.entries(signals)) {
      objects.push({
        id: idOf(signal),
        type: "signal",
        name: signal,
        body: { _objective: idOf(objective) },
      });
      for (const rule of rules) {
        objects.push({
          id: idOf(rule),
          type: "rule",
          name: rule,
          platforms: ["sentinel"],
          body: { detection_model: idOf(signal) },
        });
      }
    }
  }
  return makeCatalog(objects, chaining);
}
