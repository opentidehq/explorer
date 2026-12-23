import type { Detection } from "@/lib/explorer/detection";
import { idle } from "@/lib/explorer/idle";
import { platformId } from "@/lib/opentide/platforms";
import type {
  BundleObjectSummary,
  ExplorerBundle,
  ObjectBody,
  ObjectType,
  SearchDocument,
  StagingIndex,
} from "@/lib/opentide/types";
import { UUID_RE } from "@/lib/opentide/uuid";
import type {
  CatalogFilters,
  ClauseSet,
  ExcludedValues,
} from "@/lib/search/filters";
import { foldText } from "@/lib/search/text";

/**
 * Catalogue search: plain substring matching over folded text, synchronously on every
 * keystroke. A few hundred objects take well under a millisecond and 5,000 about 15. An
 * object's body is read the first time a search looks past its name, or before that by
 * `warmSearch`.
 */

const TECHNIQUE_RE = /^T\d{4}(\.\d{3})?$/i;
/** Keeps one enormous body from filling memory; the library's longest has 20,000. */
const CONTENT_LIMIT = 50_000;

const TYPE_RANK: Record<ObjectType, number> = {
  threat: 0,
  objective: 1,
  signal: 2,
  rule: 3,
};

/** Every string and number in an object body, keys left out, joined for substring search. */
function bodyText(body: ObjectBody | undefined): string {
  const parts: string[] = [];
  let length = 0;
  const walk = (value: unknown) => {
    if (length > CONTENT_LIMIT) return;
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value);
      parts.push(text);
      length += text.length + 1;
    } else if (value !== null && typeof value === "object") {
      for (const item of Object.values(value)) walk(item);
    }
  };
  walk(body);
  return parts.join(" ").slice(0, CONTENT_LIMIT);
}

/** What the catalogue knows about an object beyond its summary. */
export interface SearchSources {
  /**
   * What `technique:` matches; the catalogue passes the resolution the ATT&CK matrix uses,
   * so a cell's filter finds the objects the cell counts.
   */
  techniquesOf?: (summary: BundleObjectSummary) => string[];
  /** An actor's name and aliases: an object holds only its id (`att&ck::G0007`). */
  actorNames?: (actor: string) => string[];
  /** What clauses match beyond the summary (lib/explorer/facts.ts). */
  factsOf?: (summary: BundleObjectSummary) => DocumentFacts | undefined;
}

/**
 * What an object is by its place in the library: some of it its own, some taken from what it
 * detects or what detects it. Clauses match it; words do not, or a search for a platform's
 * name would find every threat its rules detect.
 */
export interface DocumentFacts {
  detection: Detection;
  /** The kill chain steps of its threats, in the chain's order. */
  stages: string[];
  /** The ATT&CK tactics of its techniques, the one most of them serve first. */
  tactics: string[];
  /** Surfaces as the vocabulary writes them: `OS::Windows::Desktop`. */
  surfaces: string[];
  /** Criticality, priority or severity, whichever its type has. */
  criticality: string | null;
  /** The names of the actors its threats name. */
  actors: string[];
  /** The platforms of the rules that detect it. */
  platforms: string[];
}

/** A search document with what clauses match beside it. */
export interface IndexableDocument extends SearchDocument {
  facts?: DocumentFacts;
}

/** Search documents straight from the bundle: one per object. */
export function buildSearchDocuments(
  bundle: ExplorerBundle,
  { techniquesOf, actorNames, factsOf }: SearchSources = {},
): IndexableDocument[] {
  return bundle.summaries.map((summary) => ({
    id: summary.uuid,
    uuid: summary.uuid,
    type: summary.type,
    name: summary.name,
    techniques: techniquesOf?.(summary) ?? summary.techniques,
    actors: summary.actors.flatMap((actor) => [
      actor,
      ...(actorNames?.(actor) ?? []),
    ]),
    platforms: summary.platforms,
    schema: summary.schema ?? "",
    tlp: summary.tlp ?? "",
    status: summary.status ?? "",
    relatedCount: summary.relatedCount,
    body: bundle.flatIndex[summary.uuid],
    facts: factsOf?.(summary),
  }));
}

/** The fields a clause compares with a list of values, each value folded. */
type ValueField = Exclude<keyof ExcludedValues, "deploy">;

class IndexedDocument {
  readonly name: string;
  readonly values: Record<ValueField, readonly string[]>;
  /** The actors it names itself, for words. */
  readonly ownActors: readonly string[];
  private text: string | undefined;

  constructor(readonly doc: IndexableDocument) {
    const { facts } = doc;
    this.name = foldText(doc.name);
    this.ownActors = doc.actors.map(foldValue);
    this.values = {
      types: [doc.type],
      uuids: [doc.uuid.toLowerCase()],
      detections: facts ? [facts.detection] : [],
      stages: facts?.stages.map(foldValue) ?? [],
      tactics: facts?.tactics.map(foldValue) ?? [],
      surfaces: facts?.surfaces.map(foldValue) ?? [],
      criticalities: facts?.criticality ? [foldValue(facts.criticality)] : [],
      platforms: [
        ...new Set([
          ...doc.platforms.map(platformId),
          ...(facts?.platforms ?? []),
        ]),
      ],
      statuses: doc.status ? [foldText(doc.status)] : [],
      techniques: doc.techniques.map((id) => id.toUpperCase()),
      actors: [
        ...new Set([
          ...this.ownActors,
          ...(facts?.actors.map(foldValue) ?? []),
        ]),
      ],
      schemas: doc.schema ? [foldText(doc.schema)] : [],
      tlps: doc.tlp ? [foldTlp(doc.tlp)] : [],
    };
  }

  /** Everything free text looks in, folded: the body too, so it is built when first asked. */
  get hay(): string {
    this.text ??= [
      this.name,
      ...this.values.uuids,
      this.values.techniques.join(" ").toLowerCase(),
      this.ownActors.join(" "),
      this.doc.platforms.join(" ").toLowerCase(),
      this.doc.platforms.map(platformId).join(" "),
      foldText(bodyText(this.doc.body)),
    ].join("\n");
    return this.text;
  }

  /** Read the body now rather than in a search. */
  warm(): void {
    void this.hay;
  }
}

/** A value as a clause can write it: quotes have no place in one. */
function foldValue(value: string): string {
  return foldText(value.replaceAll('"', ""));
}

/** `TLP:AMBER+STRICT` in one bundle is `amber+strict` in another. */
function foldTlp(value: string): string {
  return foldText(value).replace(/^tlp:/, "");
}

export interface SearchIndex {
  entries: IndexedDocument[];
  /** Entries by lower-case UUID. */
  byId: Map<string, IndexedDocument>;
  /** Every value the corpus has for a field. */
  known: (field: ValueField) => ReadonlySet<string>;
}

export function createSearchIndex(documents: IndexableDocument[]): SearchIndex {
  const entries = documents.map((doc) => new IndexedDocument(doc));
  const known = new Map<ValueField, ReadonlySet<string>>();
  return {
    entries,
    byId: new Map(
      entries.map((entry) => [entry.doc.uuid.toLowerCase(), entry]),
    ),
    known(field) {
      let values = known.get(field);
      if (!values) {
        values = new Set(entries.flatMap((entry) => entry.values[field]));
        known.set(field, values);
      }
      return values;
    },
  };
}

/** How long one slice of `warmSearch` may hold the page, in milliseconds. */
const WARM_SLICE_MS = 8;

/**
 * Read every body while the page is idle, so the first search of a large corpus does not wait
 * for all of them at once. A search that comes sooner reads what is left.
 */
export async function warmSearch(
  index: SearchIndex,
  signal: AbortSignal,
  wait: () => Promise<void> = idle,
): Promise<void> {
  const entries = index.entries.values();
  for (;;) {
    await wait();
    if (signal.aborted) return;
    const end = performance.now() + WARM_SLICE_MS;
    do {
      const { value: entry, done } = entries.next();
      if (done) return;
      entry.warm();
    } while (performance.now() < end);
  }
}

/** A path and what lies under it: `os::windows` holds `os::windows::desktop`. */
function isWithin(path: string, parent: string): boolean {
  return path === parent || path.startsWith(`${parent}::`);
}

function includesTechnique(techniques: readonly string[], id: string): boolean {
  return techniques.some((t) => t === id || t.startsWith(`${id}.`));
}

type ValueTest = (values: readonly string[]) => boolean;

/**
 * What one clause value matches. A value the corpus has means that value: `sentinel` is not
 * `sentinel_one`, nor `amber` `amber+strict`. Any other is one being typed, or part of a
 * name (`actor:bear`), and matches the values that contain it.
 */
function valueTest(
  index: SearchIndex,
  field: ValueField,
  value: string,
): ValueTest {
  if (field === "techniques") {
    const id = value.toUpperCase();
    return (techniques) => includesTechnique(techniques, id);
  }
  const wanted =
    field === "platforms"
      ? platformId(value)
      : field === "tlps"
        ? foldTlp(value)
        : foldValue(value);
  if (field === "surfaces") {
    // Part of the corpus's paths, or still being typed.
    for (const known of index.known(field)) {
      if (isWithin(known, wanted)) {
        return (paths) => paths.some((path) => isWithin(path, wanted));
      }
    }
  }
  const whole =
    field === "types" ||
    field === "detections" ||
    field === "uuids" ||
    index.known(field).has(wanted);
  return whole
    ? (values) => values.includes(wanted)
    : (values) => values.some((v) => v.includes(wanted));
}

const VALUE_FIELDS: readonly ValueField[] = [
  "types",
  "detections",
  "stages",
  "techniques",
  "tactics",
  "actors",
  "surfaces",
  "platforms",
  "criticalities",
  "statuses",
  "schemas",
  "tlps",
  "uuids",
];

type EntryTest = (entry: IndexedDocument) => boolean;

/** The structured part of a clause set as one test, built once per search. */
function filterPredicate(
  index: SearchIndex,
  filters: ClauseSet,
  deploy: DeploySets,
): EntryTest {
  const tests: EntryTest[] = [];
  for (const field of VALUE_FIELDS) {
    const tester = (value: string) => valueTest(index, field, value);
    const wanted = filters[field].map(tester);
    const excluded = filters.exclude[field].map(tester);
    if (wanted.length) {
      tests.push(({ values }) => wanted.some((has) => has(values[field])));
    }
    if (excluded.length) {
      tests.push(({ values }) => !excluded.some((has) => has(values[field])));
    }
  }
  const deployed = (target: keyof DeploySets, wanted: boolean) => {
    const uuids = deploy[target];
    if (uuids) tests.push(({ doc }) => uuids.has(doc.uuid) === wanted);
  };
  if (filters.stagingOnly) deployed("staging", true);
  if (filters.productionOnly) deployed("production", true);
  for (const target of filters.exclude.deploy) deployed(target, false);
  return (entry) => tests.every((test) => test(entry));
}

/** How well one term matches; 0 means it does not. */
function termScore(entry: IndexedDocument, term: string): number {
  const { name, values, ownActors } = entry;
  if (name === term) return 120;
  if (name.startsWith(term)) return 80;
  const at = name.indexOf(term);
  if (at > 0) return /[\p{L}\p{N}]/u.test(name[at - 1]!) ? 35 : 55;
  if (
    TECHNIQUE_RE.test(term) &&
    includesTechnique(values.techniques, term.toUpperCase())
  ) {
    return 45;
  }
  if (ownActors.some((actor) => actor.includes(term))) return 30;
  return entry.hay.includes(term) ? 8 : 0;
}

interface DeploySets {
  staging?: ReadonlySet<string>;
  production?: ReadonlySet<string>;
}

const deploySets = new WeakMap<StagingIndex, DeploySets>();

function deployFor(stagingIndex: StagingIndex | undefined): DeploySets {
  if (!stagingIndex) return {};
  let sets = deploySets.get(stagingIndex);
  if (!sets) {
    sets = {
      staging: new Set(stagingIndex.stagingObjects),
      production: new Set(stagingIndex.productionObjects),
    };
    deploySets.set(stagingIndex, sets);
  }
  return sets;
}

/**
 * The words of free text, folded; a quoted run is one phrase, matched whole. A quote left
 * open while typing still makes a phrase of what follows it.
 */
export function searchTerms(query: string): string[] {
  const terms: string[] = [];
  for (const [, phrase, word] of query.matchAll(/"([^"]*)"?|([^\s"]+)/g)) {
    const term = foldText(phrase ?? word ?? "").trim();
    if (term) terms.push(term);
  }
  return terms;
}

/** A clause set ready to test: its filters as one predicate, its free text as terms. */
interface CompiledSet {
  matches: EntryTest;
  terms: string[];
}

/** Every term must match somewhere, and the name counts most; 0 when one does not. */
function textScore(entry: IndexedDocument, terms: string[]): number {
  let score = 0;
  for (const term of terms) {
    const s = termScore(entry, term);
    if (s === 0) return 0;
    score += s;
  }
  return score;
}

/** How well an object matches a group: every part must, so 0 when one does not. */
function groupScore(entry: IndexedDocument, parts: CompiledSet[]): number {
  let score = 0;
  for (const part of parts) {
    if (!part.matches(entry)) return 0;
    if (!part.terms.length) {
      score += 1;
      continue;
    }
    const s = textScore(entry, part.terms);
    if (s === 0) return 0;
    score += s;
  }
  return score;
}

/** Names are folded, so their code points order them, far faster than a collator. */
function compareNames(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function searchCatalog(
  index: SearchIndex,
  filters: CatalogFilters,
  options?: { stagingIndex?: StagingIndex; limit?: number },
): SearchDocument[] {
  const limit = options?.limit ?? 500;
  const deploy = deployFor(options?.stagingIndex);
  const compile = (set: ClauseSet): CompiledSet => ({
    matches: filterPredicate(index, set, deploy),
    terms: searchTerms(set.query),
  });

  if (!filters.groups.length) {
    // A pasted UUID is that object, not the objects that mention it.
    const uuid = filters.query.trim().toLowerCase();
    if (UUID_RE.test(uuid)) {
      const entry = index.byId.get(uuid);
      const matches = filterPredicate(index, filters, deploy);
      return entry && matches(entry) ? [entry.doc] : [];
    }
  }

  // Any group may match; the best one decides how well.
  const groups = (filters.groups.length ? filters.groups : [[filters]]).map(
    (group) => group.map(compile),
  );
  const ranked = groups.some((group) =>
    group.some((part) => part.terms.length),
  );
  const scored: Array<{ entry: IndexedDocument; score: number }> = [];
  for (const entry of index.entries) {
    let score = 0;
    for (const group of groups)
      score = Math.max(score, groupScore(entry, group));
    if (score > 0) scored.push({ entry, score });
  }
  if (!ranked) return scored.slice(0, limit).map(({ entry }) => entry.doc);

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      TYPE_RANK[a.entry.doc.type] - TYPE_RANK[b.entry.doc.type] ||
      compareNames(a.entry.name, b.entry.name),
  );
  return scored.slice(0, limit).map(({ entry }) => entry.doc);
}

/** Distinct filterable values across the corpus, for autocomplete and facets. */
export function collectFilterOptions(
  bundle: Pick<ExplorerBundle, "summaries">,
) {
  const types = new Set<string>();
  const platforms = new Set<string>();
  const statuses = new Set<string>();
  const techniques = new Set<string>();
  const actors = new Set<string>();

  for (const summary of bundle.summaries) {
    types.add(summary.type);
    for (const platform of summary.platforms) {
      platforms.add(platformId(platform));
    }
    if (summary.status) statuses.add(summary.status);
    for (const technique of summary.techniques) techniques.add(technique);
    for (const actor of summary.actors) actors.add(actor);
  }

  return {
    types: [...types].toSorted() as ObjectType[],
    platforms: [...platforms].toSorted(),
    statuses: [...statuses].toSorted(),
    techniques: [...techniques].toSorted(),
    actors: [...actors].toSorted(),
  };
}
