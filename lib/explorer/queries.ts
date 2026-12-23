import { asArray, asRecord, asText } from "@/lib/opentide/json";
import type { ObjectBody } from "@/lib/opentide/types";

/** A query a rule holds, and where it is written. */
export interface RuleQuery {
  /** The field, to a reader: `query`, `sequences 2`, `events`. */
  name: string;
  /** Its place in the body, for the language server's findings. */
  path: Array<string | number>;
  /** The text without the blank space around it. */
  text: string;
}

export interface HuntSearch extends RuleQuery {
  system: string;
  purpose: string | null;
  language: string | null;
}

/**
 * Where each platform's block keeps its queries (opentide-analysis, `tide/injection.rs`).
 * `*` is every item of a list. Every platform can have the first two.
 */
const COMMON = ["query", "search"];
const QUERY_FIELDS = new Map([
  ["elastic", ["threat.query"]],
  ["sysdig", ["condition", "output", "macros.*.condition"]],
  ["harfanglab", ["yara.signature"]],
  ["bitdefender", ["yara.signature"]],
  ["exabeam", ["sequences.*.query"]],
  ["datadog", ["queries.*.query"]],
  ["google_secops", ["setup", "events", "outcome", "condition", "export"]],
  [
    "sentinel_one",
    [
      "condition.single_event.query",
      "condition.correlation.sub_queries.*.query",
    ],
  ],
]);

function textsAt(
  value: unknown,
  steps: readonly string[],
  path: Array<string | number>,
): Array<{ path: Array<string | number>; text: string }> {
  const [step, ...rest] = steps;
  if (step === undefined) {
    const text = asText(value)?.trim();
    return text ? [{ path, text }] : [];
  }
  if (step === "*") {
    return asArray(value).flatMap((item, i) =>
      textsAt(item, rest, [...path, i]),
    );
  }
  return textsAt(asRecord(value)?.[step], rest, [...path, step]);
}

/** `["sequences", 1, "query"]` → `sequences 2`; a lone `query` keeps its name. */
function fieldName(path: ReadonlyArray<string | number>): string {
  const last = path.at(-1);
  const shown =
    path.length > 1 && last === "query" ? path.slice(0, -1) : [...path];
  return shown
    .map((step) => (typeof step === "number" ? String(step + 1) : step))
    .join(" ")
    .replace(/_/g, " ");
}

/** The queries of a rule's `configurations.<platform>` block. */
export function platformQueries(
  body: ObjectBody,
  platform: string,
): RuleQuery[] {
  const block = asRecord(body["configurations"])?.[platform];
  const base = ["configurations", platform];
  return [...COMMON, ...(QUERY_FIELDS.get(platform) ?? [])].flatMap((field) =>
    textsAt(block, field.split("."), base).map(({ path, text }) => ({
      name: fieldName(path.slice(base.length)),
      path,
      text,
    })),
  );
}

/** The hunts a rule's response procedure suggests (`response.procedure.searches`). */
export function huntSearches(body: ObjectBody): HuntSearch[] {
  const procedure = asRecord(asRecord(body["response"])?.procedure);
  return asArray(procedure?.searches).flatMap((value, i) => {
    const search = asRecord(value);
    const text = asText(search?.query)?.trim();
    if (!text) return [];
    return {
      name: `search ${i + 1}`,
      path: ["response", "procedure", "searches", i, "query"],
      text,
      system: asText(search?.system) ?? "",
      purpose: asText(search?.purpose) ?? null,
      language: asText(search?.language) ?? null,
    };
  });
}
