/**
 * The query languages the opentide language server analyses on their own, by the names a
 * signal's `examples[].language` may give them. Examples can be fragments, so only their
 * tokens and hovers are shown, never findings.
 */
const LANGUAGES: Record<string, string> = {
  kql: "kql",
  kusto: "kql",
  spl: "spl",
  splunk: "spl",
  esql: "esql",
  eql: "eql",
  kuery: "kuery",
  kibanakql: "kuery",
  lucene: "lucene",
  falco: "falco",
  cql: "cql",
  logscale: "cql",
  yaral: "yaral",
  yaral2: "yaral",
  yaral20: "yaral",
  exabeam: "exabeam",
  datadog: "datadog",
  yara: "yara",
};

/** The server's language id for an example's language, or null when it has none (Sigma). */
export function exampleLanguage(
  name: string | null | undefined,
): string | null {
  if (!name) return null;
  const key = name.toLowerCase().replace(/[^a-z0-9_]/g, "");
  return LANGUAGES[key] ?? null;
}

/** The URI an object's example is opened under: one per example. */
export function exampleUri(
  uuid: string,
  index: number,
  language: string,
): string {
  return `inmemory:///explorer/examples/${uuid}/${index}.${language}`;
}
