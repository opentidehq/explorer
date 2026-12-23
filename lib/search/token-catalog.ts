import { platformLabel } from "@/lib/opentide/platforms";
import { OBJECT_TYPES, type ExplorerBundle } from "@/lib/opentide/types";
import type { Detection } from "@/lib/explorer/detection";
import { LEVELS } from "@/lib/explorer/levels";
import { collectFilterOptions, type DocumentFacts } from "@/lib/search/engine";
import {
  FIELD_ALIASES,
  searchField,
  type SearchField,
} from "@/lib/search/tokens";
import {
  formatVocabDisplayName,
  lookupVocabTerm,
  type VocabIndex,
  type VocabTerm,
} from "@/lib/opentide/vocab";

/** Searchable filter fields exposed as `field:value` tokens. */
export interface SearchFieldDef {
  key: SearchField;
  label: string;
  description: string;
  aliases?: readonly string[];
}

export const SEARCH_FIELDS: readonly SearchFieldDef[] = [
  {
    key: "detection",
    label: "detection",
    description: "How far detection gets: none, objective or rule",
    aliases: FIELD_ALIASES.detection,
  },
  {
    key: "stage",
    label: "stage",
    description: "Kill chain step",
    aliases: FIELD_ALIASES.stage,
  },
  {
    key: "technique",
    label: "technique",
    description: "ATT&CK technique, its sub-techniques included",
    aliases: FIELD_ALIASES.technique,
  },
  { key: "tactic", label: "tactic", description: "ATT&CK tactic" },
  {
    key: "actor",
    label: "actor",
    description: "Threat actor, by any of its names",
  },
  {
    key: "surface",
    label: "surface",
    description: "What is attacked, and what lies under it",
  },
  {
    key: "platform",
    label: "platform",
    description: "Platform a rule runs on",
  },
  {
    key: "criticality",
    label: "criticality",
    description: "Criticality, priority or severity",
    aliases: FIELD_ALIASES.criticality,
  },
  {
    key: "status",
    label: "status",
    description: "A rule's status",
  },
  {
    key: "deploy",
    label: "deploy",
    description: "Rules running in staging or production",
  },
  {
    key: "type",
    label: "type",
    description: "Threat, objective, signal or rule",
  },
  {
    key: "tlp",
    label: "tlp",
    description: "Traffic Light Protocol label",
  },
  {
    key: "schema",
    label: "schema",
    description: "Schema and its version",
  },
  {
    key: "uuid",
    label: "uuid",
    description: "One object, by its id",
  },
  {
    key: "reach",
    label: "reach",
    description: "What is shown beside the matches",
    aliases: FIELD_ALIASES.reach,
  },
];

const DETECTION_VALUES: ReadonlyArray<{
  value: Detection;
  description: string;
}> = [
  { value: "none", description: "No objective covers it" },
  { value: "objective", description: "An objective covers it, no rule does" },
  { value: "rule", description: "A rule detects it" },
];

const RELATION_VALUES = [
  {
    value: "matches",
    label: "matches",
    description: "What the search matches, and nothing else",
  },
  {
    value: "neighbours",
    label: "neighbours",
    description: "And the objects they link to",
  },
  {
    value: "chains",
    label: "chains",
    description: "And their whole detection chains",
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
  /** Other names a reader may know the value by. */
  aliases?: readonly string[];
}

export interface TokenVocabulary {
  types: string[];
  stages: string[];
  techniques: string[];
  tactics: string[];
  actors: string[];
  surfaces: string[];
  platforms: string[];
  /** The most pressing first. */
  criticalities: string[];
  statuses: string[];
  schemas: string[];
  tlps: string[];
  /** Labels and descriptions per field, by value. */
  valueHints: Partial<Record<SearchField, ReadonlyMap<string, TokenValueHint>>>;
}

/** Paths and every path above them: `OS::Windows` brings `OS`. */
export function withParents(paths: readonly string[]): string[] {
  return paths.flatMap((path) => {
    const parts = path.split("::");
    return parts.map((_, i) => parts.slice(0, i + 1).join("::"));
  });
}

/** The distinct strings of many lists, in the order `rank` gives them, else alphabetical. */
function distinct(
  lists: Iterable<readonly string[]>,
  order: readonly string[] = [],
): string[] {
  const place = (value: string) => {
    const at = order.indexOf(value);
    return at < 0 ? order.length : at;
  };
  return [...new Set([...lists].flat())].toSorted(
    (a, b) => place(a) - place(b) || a.localeCompare(b),
  );
}

/**
 * The values the search box can offer.
 * @param facts What the library knows of each object beyond its summary.
 * @param steps The kill chain's steps, in its order.
 */
export function buildTokenVocabulary(
  bundle: ExplorerBundle,
  facts: readonly DocumentFacts[] = [],
  steps: readonly string[] = [],
): TokenVocabulary {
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
    stages: distinct(
      facts.map((fact) => fact.stages),
      steps,
    ),
    techniques: fromCorpus.techniques,
    tactics: distinct(facts.map((fact) => fact.tactics)),
    actors: facts.length
      ? distinct(facts.map((fact) => fact.actors))
      : fromCorpus.actors,
    surfaces: distinct(facts.map((fact) => withParents(fact.surfaces))),
    platforms: fromCorpus.platforms,
    criticalities: distinct(
      facts.map(({ criticality }) => (criticality ? [criticality] : [])),
      LEVELS,
    ),
    statuses: [...statuses].toSorted(),
    schemas: [...schemas].toSorted(),
    tlps: [...tlps].toSorted(),
    valueHints: {
      detection: new Map(
        DETECTION_VALUES.map(({ value, description }) => [
          value,
          { label: value, description },
        ]),
      ),
      platform: new Map(
        fromCorpus.platforms.map((id) => [id, { label: platformLabel(id) }]),
      ),
    },
  };
}

function hintFromTerm(term: VocabTerm): TokenValueHint {
  return {
    label: formatVocabDisplayName(term.name),
    // One line of plain text: a link in Markdown says its words.
    description:
      term.description?.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim() ||
      undefined,
    aliases: term.aliases,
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
  // An actor is offered by the name it is shown by, which its entry may write with its matrix.
  const actors = new Map<string, VocabTerm>();
  for (const term of Object.values(index["actors"] ?? {})) {
    const name = formatVocabDisplayName(term.name);
    if (!actors.get(name)?.aliases?.length) actors.set(name, term);
  }
  return {
    ...vocab,
    valueHints: {
      ...vocab.valueHints,
      actor: new Map([
        ...hints("actors", vocab.actors),
        ...vocab.actors.flatMap((name) => {
          const term = actors.get(name);
          return term ? [[name, hintFromTerm(term)] as const] : [];
        }),
      ]),
      technique: hints("att&ck", vocab.techniques),
    },
  };
}

export function valuesForField(
  field: string,
  vocab: TokenVocabulary,
): Array<{ value: string } & Partial<TokenValueHint>> {
  const key = searchField(field);
  const values = (list: readonly string[]) =>
    list.map((value) => ({
      value,
      ...(key && vocab.valueHints[key]?.get(value)),
    }));

  switch (key) {
    case "type":
      return values(vocab.types);
    case "detection":
      return values(DETECTION_VALUES.map(({ value }) => value));
    case "stage":
      return values(vocab.stages);
    case "technique":
      return values(vocab.techniques);
    case "tactic":
      return values(vocab.tactics);
    case "actor":
      return values(vocab.actors);
    case "surface":
      return values(vocab.surfaces);
    case "platform":
      return values(vocab.platforms);
    case "criticality":
      return values(vocab.criticalities);
    case "status":
      return values(vocab.statuses);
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

export function matchFields(partial: string): readonly SearchFieldDef[] {
  const q = partial.toLowerCase();
  if (!q) return SEARCH_FIELDS;
  return SEARCH_FIELDS.filter(
    (f) =>
      f.key.startsWith(q) ||
      f.label.startsWith(q) ||
      f.aliases?.some((a) => a.startsWith(q)),
  );
}
