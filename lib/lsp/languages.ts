/**
 * The query languages the opentide language server analyses on their own, by the names a
 * signal's `examples[].language` may give them (letters and digits only, in lower case).
 * Examples can be fragments, so only their tokens and hovers are shown, never findings.
 */
const LANGUAGES = new Map(
  Object.entries({
    kql: ["kql", "kusto", "kustoquerylanguage", "kqlkusto"],
    spl: ["spl", "splunk", "splunkspl"],
    esql: ["esql", "elasticesql"],
    eql: ["eql", "elasticeql"],
    kuery: ["kuery", "kibanakql", "kqlkibana"],
    lucene: ["lucene"],
    falco: ["falco"],
    cql: ["cql", "logscale", "crowdstrikecql"],
    yaral: ["yaral", "yaral2", "yaral20"],
    exabeam: ["exabeam", "exabeamquerylanguage"],
    datadog: ["datadog"],
    yara: ["yara"],
    s1ql: ["s1ql", "s1ql2", "s1ql20"],
    sigma: ["sigma"],
  }).flatMap(([id, names]) => names.map((name) => [name, id] as const)),
);

/** The server's language id for an example's language, or null when it has none. */
export function exampleLanguage(
  name: string | null | undefined,
): string | null {
  if (!name) return null;
  return LANGUAGES.get(name.toLowerCase().replace(/[^a-z0-9]/g, "")) ?? null;
}

/** The URI an object's example is opened under: one per example. */
export function exampleUri(
  uuid: string,
  index: number,
  language: string,
): string {
  return `inmemory:///explorer/examples/${uuid}/${index}.${language}`;
}
