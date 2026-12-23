import {
  FIELD_REGISTRY,
  buildEnrichedBody,
  resolveFieldValue,
  type FieldDefinition,
} from "@/lib/opentide/field-registry";
import { ownTechniques as techniquesOf } from "@/lib/opentide/graph";
import { asRecord, asText } from "@/lib/opentide/json";
import { encodePath, safeHttpUrl } from "@/lib/opentide/safe-href";
import type {
  BundleObjectSummary,
  ObjectBody,
  ObjectType,
} from "@/lib/opentide/types";
import { splitPillValues } from "@/lib/opentide/vocab";
import { searchField, writeClause } from "@/lib/search/tokens";

export { extractObjectDescription as objectDescription } from "@/lib/opentide/object-description";

/**
 * An object's spec fields, sorted for the reading view: single values become facts, lists become
 * lists of values, prose gets its own block. ATT&CK, the description, the terrain and the
 * references have dedicated sections and are left out here.
 */

export interface FieldEntry {
  field: FieldDefinition;
  value: unknown;
  values: string[];
}

export interface FieldGroups {
  facts: FieldEntry[];
  lists: FieldEntry[];
  prose: FieldEntry[];
}

/** Paths rendered by their own sections, per type. */
const DEDICATED = new Set([
  "description",
  "threat.description",
  "objective.description",
  "references",
  "threat.terrain",
  "threat.att&ck",
  "threat.mitre_attack",
  "objective.attack",
  "objective.mitre_attack",
  "techniques",
  "detection_model",
  "metadata.schema",
  "metadata.version",
  "metadata.tlp",
  "metadata.created",
  "metadata.modified",
  "metadata.author",
  "_status",
]);

function hasValue(value: unknown): boolean {
  if (value == null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

export function fieldGroups(
  summary: BundleObjectSummary,
  body: ObjectBody,
): FieldGroups {
  const enriched = buildEnrichedBody(summary, body);
  const groups: FieldGroups = { facts: [], lists: [], prose: [] };
  const seen = new Set<string>();

  for (const field of FIELD_REGISTRY[summary.type]) {
    if (DEDICATED.has(field.path) || field.format === "attack") continue;
    // Objective pins also describe their embedded signals; those render with the signal.
    if (
      summary.type === "objective" &&
      field.path.startsWith("objective.signals.")
    )
      continue;
    const value =
      // The registry reads a missing surface from the terrain, which is prose.
      field.format === "surface"
        ? asRecord(body["threat"])?.["surface"]
        : resolveFieldValue(enriched, field.path);
    if (!hasValue(value)) continue;

    if (field.format === "markdown") {
      if (typeof value === "string" && value.trim()) {
        groups.prose.push({ field, value, values: [value] });
      }
      continue;
    }

    const values =
      field.format === "text" || field.format === "number"
        ? [String(value)]
        : splitPillValues(value);
    if (!values.length) continue;
    const key = `${field.label}:${values.join("|")}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const entry = { field, value, values };
    if (values.length === 1 && values[0]!.length <= 48)
      groups.facts.push(entry);
    else groups.lists.push(entry);
  }

  return groups;
}

/** ATT&CK technique ids written on the object itself, whichever key the schema uses. */
export function ownTechniques(
  summary: BundleObjectSummary,
  body: ObjectBody,
): string[] {
  return techniquesOf(summary.type, body);
}

/** The object's file in the corpus repository, at the commit the bundle was built from. */
export function sourceUrl(
  source: { repository: string; ref: string } | undefined,
  path: string | undefined,
): string | null {
  if (!source || !path) return null;
  // A file name can hold `#` or a space, which mean something else in a URL.
  const file = encodePath(path);
  const repository = source.repository.replace(/\/+$/, "");
  return safeHttpUrl(`${repository}/blob/${encodePath(source.ref)}/${file}`);
}

/* What the registry does not know -------------------------------------------------------- */

/** A value no section knows, as text: `entity: Host · mappings: identifier: HostName`. */
function plainText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) {
    return value.map(plainText).filter(Boolean).join(", ");
  }
  if (typeof value === "object") {
    return Object.entries(value)
      .flatMap(([key, item]) => {
        const text = plainText(item);
        return text ? [`${spaced(key)}: ${text}`] : [];
      })
      .join(" · ");
  }
  return String(value).trim();
}

const spaced = (key: string) => key.replace(/_/g, " ");

export interface RawField {
  /** `scheduling.frequency`. */
  path: string;
  /** The path to a reader: `scheduling, frequency`. */
  label: string;
  values: string[];
}

/** How deep a mapping is opened into rows of its own; what is deeper is one row's text. */
const MAX_DEPTH = 4;

/**
 * Every value under `value` as rows, in the order the file has them. `skip` leaves out the
 * paths that something else shows.
 */
export function rawFields(
  value: unknown,
  skip: (path: string) => boolean = () => false,
): RawField[] {
  const rows: RawField[] = [];
  const visit = (node: unknown, path: string[]) => {
    const joined = path.join(".");
    if (path.length && skip(joined)) return;
    const record = asRecord(node);
    if (record && path.length < MAX_DEPTH) {
      for (const [key, child] of Object.entries(record)) {
        visit(child, [...path, key]);
      }
      return;
    }
    const values = (Array.isArray(node) ? node : [node])
      .map(plainText)
      .filter(Boolean);
    if (values.length) {
      rows.push({ path: joined, label: path.map(spaced).join(", "), values });
    }
  };
  visit(asRecord(value) ?? {}, []);
  return rows;
}

const METADATA = [
  "uuid",
  "schema",
  "version",
  "tlp",
  "pap",
  "created",
  "modified",
  "reviewed",
  "author",
  "organisation",
  "contributors",
].map((key) => `metadata.${key}`);

/** Paths the reading view shows for each type; anything else in a file is an "other field". */
const SHOWN: Record<ObjectType, Set<string>> = {
  threat: new Set([
    "criticality",
    ...[
      "description",
      "terrain",
      "surface",
      "actors",
      "att&ck",
      "mitre_attack",
      "attack",
      "techniques",
      "killchain",
      "severity",
      "viability",
      "leverage",
      "impact",
      "chaining",
    ].map((key) => `threat.${key}`),
  ]),
  objective: new Set(
    [
      "description",
      "threats",
      "signals",
      "mitre_attack",
      "att&ck",
      "attack",
      "techniques",
      "priority",
      "type",
      "investment",
      "composition.strategy",
      "composition.description",
    ].map((key) => `objective.${key}`),
  ),
  signal: new Set([
    "severity",
    "effort",
    "methodology",
    "detectors",
    "entities",
    "data.availability",
    "data.requirements",
    "examples",
    "parent",
    "_objective",
  ]),
  rule: new Set([
    "severity",
    "status",
    "techniques",
    "detection_model",
    "tags.coretide",
    "configurations",
    "response.alert_severity",
    "response.responders",
    "response.playbook",
    "response.procedure.analysis",
    "response.procedure.containment",
    "response.procedure.searches",
  ]),
};
const SHOWN_EVERYWHERE = new Set([
  "uuid",
  "name",
  "description",
  "references",
  ...METADATA,
]);

/** What the object's file holds that no section of the reading view shows. */
export function otherFields(type: ObjectType, body: ObjectBody): RawField[] {
  return rawFields(
    body,
    (path) => SHOWN_EVERYWHERE.has(path) || SHOWN[type].has(path),
  );
}

/* A value as a search -------------------------------------------------------------------- */

/** The search field that holds a registry path's values. */
const SEARCH_NAMES: Record<string, string> = {
  "threat.actors.name": "actor",
  "threat.killchain": "stage",
  "metadata.tlp": "tlp",
  "response.alert_severity": "severity",
  _status: "status",
};

/**
 * The search that lists the objects with this value: a clause where the search has the
 * field, the value as a phrase where only the text can tell. Null when neither would find
 * them: `High` in a text means nothing.
 */
export function valueQuery(path: string, value: string): string | null {
  const name = SEARCH_NAMES[path] ?? path.split(".").pop()!;
  const field = searchField(name);
  if (field) return writeClause({ field, op: ":", value });
  return value.includes("::") && !value.includes('"') ? `"${value}"` : null;
}

/** `2026-04-28` → `28 April 2026`; anything else as it is written. */
export function dayText(value: unknown): string | null {
  const text = asText(value)?.trim();
  if (!text) return null;
  const date = /^\d{4}-\d{2}-\d{2}/.test(text)
    ? new Date(`${text.slice(0, 10)}T00:00:00Z`)
    : null;
  if (!date || Number.isNaN(date.getTime())) return text;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
