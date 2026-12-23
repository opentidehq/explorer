import { platformLabel } from "@/lib/opentide/platforms";
import { OBJECT_TYPES, type ExplorerBundle } from "@/lib/opentide/types";
import { collectFilterOptions } from "@/lib/search/engine";
import {
  FIELD_ALIASES,
  searchField,
  type SearchField,
} from "@/lib/search/tokens";
import {
  formatVocabDisplayName,
  lookupVocabTerm,
  type VocabIndex,
} from "@/lib/opentide/vocab";

/** Searchable filter fields exposed as `field:value` tokens. */
export interface SearchFieldDef {
  key: SearchField;
  label: string;
  description: string;
  aliases?: readonly string[];
}

export const SEARCH_FIELDS: SearchFieldDef[] = [
  {
    key: "type",
    label: "type",
    description: "Object type (threat, objective, signal, rule)",
  },
  {
    key: "platform",
    label: "platform",
    description: "Detection platform (sentinel, splunk, …)",
  },
  {
    key: "status",
    label: "status",
    description: "Lifecycle status (DEVELOPMENT, STAGING, PRODUCTION, …)",
  },
  {
    key: "technique",
    label: "technique",
    description: "MITRE ATT&CK technique ID",
    aliases: FIELD_ALIASES.technique,
  },
  {
    key: "actor",
    label: "actor",
    description: "Threat actor name",
  },
  {
    key: "uuid",
    label: "uuid",
    description: "Object UUID",
  },
  {
    key: "schema",
    label: "schema",
    description: "Schema identifier (threat::1.0, …)",
  },
  {
    key: "tlp",
    label: "tlp",
    description: "Traffic Light Protocol label",
  },
  {
    key: "reach",
    label: "reach",
    description: "How far matches reach (matches, neighbours, chains)",
    aliases: FIELD_ALIASES.reach,
  },
  {
    key: "deploy",
    label: "deploy",
    description: "Deployment (staging, production)",
  },
];

const RELATION_VALUES = [
  {
    value: "matches",
    label: "matches",
    description: "Only what the search matches",
  },
  {
    value: "neighbours",
    label: "neighbours",
    description: "Matches and the objects they link to directly",
  },
  {
    value: "chains",
    label: "chains",
    description: "Matches with their whole detection chain",
  },
] as const;

/** The statuses bundled with opentide (specifications specs/deployment.md). */
const COMMON_STATUSES = [
  "DESIGN",
  "DEVELOPMENT",
  "IMPROVING",
  "STAGING",
  "ACCEPTANCE",
  "PRODUCTION",
  "DISABLED",
  "REMOVED",
];
const COMMON_TLP = ["CLEAR", "GREEN", "AMBER", "AMBER+STRICT", "RED"];
const COMMON_SCHEMAS = [
  "threat::1.0",
  "threat::1.1",
  "objective::1.0",
  "objective::1.1",
  "signal::1.0",
  "rule::1.0",
  "rule::1.1",
];

export interface TokenValueHint {
  label: string;
  description?: string;
}

export interface TokenVocabulary {
  types: string[];
  platforms: string[];
  statuses: string[];
  techniques: string[];
  actors: string[];
  schemas: string[];
  tlps: string[];
  /** Labels and descriptions per field, by value. */
  valueHints: Partial<Record<SearchField, ReadonlyMap<string, TokenValueHint>>>;
}

export function buildTokenVocabulary(bundle: ExplorerBundle): TokenVocabulary {
  const fromCorpus = collectFilterOptions(bundle);
  const schemas = new Set<string>(COMMON_SCHEMAS);
  const tlps = new Set<string>(COMMON_TLP);
  const statuses = new Set<string>([
    ...COMMON_STATUSES,
    ...fromCorpus.statuses,
  ]);

  for (const summary of bundle.summaries) {
    if (summary.schema) schemas.add(summary.schema);
    if (summary.tlp) tlps.add(summary.tlp.toUpperCase().replace(/^TLP:/, ""));
  }

  return {
    types: [...new Set([...OBJECT_TYPES, ...fromCorpus.types])].toSorted(),
    platforms: fromCorpus.platforms,
    statuses: [...statuses].toSorted(),
    techniques: fromCorpus.techniques,
    actors: fromCorpus.actors,
    schemas: [...schemas].toSorted(),
    tlps: [...tlps].toSorted(),
    valueHints: {
      platform: new Map(
        fromCorpus.platforms.map((id) => [id, { label: platformLabel(id) }]),
      ),
    },
  };
}

function hintFromTerm(term: {
  name: string;
  description?: string;
}): TokenValueHint {
  return {
    label: formatVocabDisplayName(term.name),
    description: term.description?.trim() || undefined,
  };
}

/** Attach vocab-backed labels and descriptions for searchable token values. */
export function enrichTokenVocabulary(
  vocab: TokenVocabulary,
  index: VocabIndex,
): TokenVocabulary {
  const hints = (bucket: string, values: readonly string[]) =>
    new Map(
      values.flatMap((value) => {
        const term = lookupVocabTerm(index, bucket, value);
        return term ? [[value, hintFromTerm(term)] as const] : [];
      }),
    );
  return {
    ...vocab,
    valueHints: {
      ...vocab.valueHints,
      actor: hints("actors", vocab.actors),
      technique: hints("att&ck", vocab.techniques),
    },
  };
}

export function valuesForField(
  field: string,
  vocab: TokenVocabulary,
): Array<{ value: string; label?: string; description?: string }> {
  const key = searchField(field);
  const values = (list: readonly string[]) =>
    list.map((value) => ({
      value,
      ...(key && vocab.valueHints[key]?.get(value)),
    }));

  switch (key) {
    case "type":
      return values(vocab.types);
    case "platform":
      return values(vocab.platforms);
    case "status":
      return values(vocab.statuses);
    case "technique":
      return values(vocab.techniques);
    case "actor":
      return values(vocab.actors);
    case "schema":
      return values(vocab.schemas);
    case "tlp":
      return values(vocab.tlps);
    case "reach":
      return [...RELATION_VALUES];
    case "deploy":
      return values(["staging", "production"]);
    default:
      return [];
  }
}

export function matchFields(partial: string): SearchFieldDef[] {
  const q = partial.toLowerCase();
  if (!q) return SEARCH_FIELDS;
  return SEARCH_FIELDS.filter(
    (f) =>
      f.key.startsWith(q) ||
      f.label.startsWith(q) ||
      f.aliases?.some((a) => a.startsWith(q)),
  );
}
