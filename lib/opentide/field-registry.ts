import {
  FIELD_REGISTRY as PINNED_FIELDS,
  type FieldDefinition,
} from "@/lib/opentide/generated/field-registry";
import { asRecord, asStrings } from "@/lib/opentide/json";
import type {
  BundleObjectSummary,
  ObjectBody,
  ObjectType,
} from "@/lib/opentide/types";
import { flattenReferences } from "@/lib/opentide/vocab";

export type { FieldDefinition };

const PAP: FieldDefinition = {
  path: "metadata.pap",
  label: "PAP",
  format: "pills",
  vocab: "pap",
};

/**
 * The fields each type shows, in order: the vocabulary pins generated from the specifications
 * (`pnpm codegen:specs`), then fields the object specs define and that no pin covers.
 */
export const FIELD_REGISTRY: Record<ObjectType, FieldDefinition[]> = {
  threat: [...PINNED_FIELDS.threat, PAP],
  objective: [...PINNED_FIELDS.objective, PAP],
  signal: [
    ...PINNED_FIELDS.signal,
    { path: "effort", label: "Effort", format: "number" },
    { path: "detectors", label: "Detectors", format: "pills" },
  ],
  rule: [
    ...PINNED_FIELDS.rule,
    PAP,
    { path: "status", label: "Status", format: "text" },
    { path: "metadata.reviewed", label: "Reviewed", format: "text" },
    { path: "response.responders", label: "Responders", format: "text" },
    { path: "response.playbook", label: "Playbook", format: "text" },
  ],
};

const REF_KEYS = ["name", "id", "value", "label"] as const;

function isRefKey(part: string): boolean {
  return (REF_KEYS as readonly string[]).includes(part);
}

function projectArrayItem(item: unknown, part: string): unknown[] {
  if (item == null) return [];
  // Primitive list items are the pin value only for identity paths
  // (`threat.actors.name`). Other segments must not steal those strings.
  if (typeof item !== "object") return isRefKey(part) ? [item] : [];
  const record = item as Record<string, unknown>;
  const next = record[part];
  if (typeof next === "string" && next.trim()) return [next.trim()];
  if (next !== undefined && next !== null && next !== "") return [next];
  if (!isRefKey(part)) return [];
  for (const key of REF_KEYS) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.trim()) {
      return [candidate.trim()];
    }
  }
  return [];
}

function getValueAtPath(body: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = body;
  for (const part of parts) {
    if (current == null) return undefined;
    if (Array.isArray(current)) {
      current = current.flatMap((item) => projectArrayItem(item, part));
      continue;
    }
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Corpus files and pin tables do not always agree on a path: specifications pin
 * `threat.mitre_attack` while catalogues still write `att&ck` (threats) and `attack`
 * (objectives). Each path falls back to its other spellings.
 */
const FIELD_PATH_FALLBACKS: Record<string, string[]> = {
  "threat.mitre_attack": ["threat.att&ck", "threat.attack"],
  "threat.att&ck": ["threat.mitre_attack", "threat.attack"],
  "objective.mitre_attack": ["objective.attack", "objective.att&ck"],
  "objective.attack": ["objective.mitre_attack", "objective.att&ck"],
  "objective.composition.strategy": ["composition.strategy"],
  "objective.composition.description": ["composition.description"],
  author: ["metadata.author"],
  "metadata.author": ["author"],
  status: ["_status"],
  techniques: ["_techniques"],
  "threat.actors.name": ["threat.actors"],
  "threat.surface": ["threat.terrain"],
};

/** ATT&CK technique ids of a rule: its own, those the bundle resolved, or its alerts'. */
export function collectRuleTechniques(body: Record<string, unknown>): string[] {
  for (const key of ["techniques", "_techniques"]) {
    const stated = asStrings(body[key]);
    if (stated.length) return [...new Set(stated)];
  }
  const alerts = Object.values(asRecord(body["configurations"]) ?? {}).flatMap(
    (config) => asStrings(asRecord(asRecord(config)?.alert)?.techniques),
  );
  return [...new Set(alerts)];
}

function hasFieldValue(value: unknown): boolean {
  if (value == null || value === "") return false;
  // Empty projections (e.g. `.name` over string actors) must not block fallbacks.
  if (Array.isArray(value) && value.length === 0) return false;
  return true;
}

/** Resolve a registry path, including bundle shapes that omit type prefixes. */
export function resolveFieldValue(
  body: Record<string, unknown>,
  path: string,
): unknown {
  if (path === "techniques") {
    const techniques = collectRuleTechniques(body);
    if (techniques.length > 0) return techniques;
  }

  if (path === "references") {
    const direct = getValueAtPath(body, path);
    const flattened = flattenReferences(direct);
    if (flattened.length > 0) return flattened;
  }

  const direct = getValueAtPath(body, path);
  if (hasFieldValue(direct)) return direct;
  for (const alt of FIELD_PATH_FALLBACKS[path] ?? []) {
    const value = getValueAtPath(body, alt);
    if (hasFieldValue(value)) return value;
  }
  return direct;
}

/** A body with what its summary adds, as the registry's paths expect to find it. */
export function buildEnrichedBody(
  summary: BundleObjectSummary,
  body: ObjectBody,
): Record<string, unknown> {
  return {
    ...body,
    _status: summary.status,
    ...(summary.type === "rule" && summary.techniques.length > 0
      ? { _techniques: summary.techniques }
      : {}),
    metadata: {
      ...asRecord(body["metadata"]),
      ...(summary.schema != null ? { schema: summary.schema } : {}),
      ...(summary.version != null ? { version: summary.version } : {}),
      ...(summary.tlp != null ? { tlp: summary.tlp } : {}),
    },
  };
}
