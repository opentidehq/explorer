import { emptyIndex } from "@/lib/opentide/json";
import { safeHttpUrl } from "@/lib/opentide/safe-href";

export interface VocabTerm {
  name: string;
  description?: string;
  /** Primary tactic / compound vocab bucket (e.g. att&ck, misp). */
  stage?: string;
  /** ATT&CK tactic names when a technique spans multiple tactics. */
  stages?: string[];
  aliases?: string[];
  link?: string;
}

export type VocabIndex = Record<string, Record<string, VocabTerm>>;

/**
 * `explorer.vocab.json`: each term once, keys pointing at it by position.
 * Written by scripts/lib/slim-vocab.mjs.
 */
export interface SlimVocab {
  version: number;
  vocabs: Record<string, { terms: VocabTerm[]; keys: Record<string, number> }>;
}

export function isSlimVocab(value: unknown): value is SlimVocab {
  return (
    !!value &&
    typeof value === "object" &&
    "vocabs" in value &&
    typeof (value as { vocabs: unknown }).vocabs === "object"
  );
}

/** Expand a slim vocab into the keyed index; aliases share one term object. */
export function expandSlimVocab(slim: SlimVocab): VocabIndex {
  const index: VocabIndex = emptyIndex();
  for (const [bucket, { terms, keys }] of Object.entries(slim.vocabs)) {
    const entries = emptyIndex<VocabTerm>();
    for (const [key, position] of Object.entries(keys)) {
      const term = terms[position];
      if (term) entries[key] = term;
    }
    index[bucket] = entries;
  }
  return index;
}

/**
 * Case-insensitive handles per bucket — key, name, the name's last `::` segment, aliases —
 * in the order the original linear scan tried them, so the first match wins as before.
 */
const lookupCache = new WeakMap<
  Record<string, VocabTerm>,
  Map<string, VocabTerm>
>();

function bucketHandles(
  bucket: Record<string, VocabTerm>,
): Map<string, VocabTerm> {
  let handles = lookupCache.get(bucket);
  if (handles) return handles;
  handles = new Map();
  for (const [key, term] of Object.entries(bucket)) {
    const candidates = [
      key,
      term.name,
      term.name.split("::").pop() ?? "",
      ...(term.aliases ?? []),
    ];
    for (const candidate of candidates) {
      const handle = candidate.toLowerCase();
      if (handle && !handles.has(handle)) handles.set(handle, term);
    }
  }
  lookupCache.set(bucket, handles);
  return handles;
}

export function lookupVocabTerm(
  index: VocabIndex,
  vocab: string,
  value: string,
): VocabTerm | undefined {
  const bucket = index[vocab];
  if (!bucket) return undefined;
  const trimmed = value.trim();
  // An own key: the value is the corpus's, and may be `constructor`.
  if (Object.hasOwn(bucket, trimmed)) return bucket[trimmed];
  return bucketHandles(bucket).get(trimmed.toLowerCase());
}

/** Strip ATT&CK matrix prefixes for compact pill labels. */
export function formatVocabDisplayName(name: string): string {
  return name
    .replace(/^\[(Enterprise|ICS|Mobile)\]\s+/, "")
    .replace(/^(Industrial|Mobile|Enterprise)\s*:\s+/, "");
}

export function formatActorFallbackLabel(value: string): string {
  const trimmed = value.trim();
  const sep = trimmed.indexOf("::");
  if (sep === -1) return trimmed;
  const id = trimmed.slice(sep + 2);
  if (/^G\d{4}$/i.test(id)) return id.toUpperCase();
  if (/^[0-9a-f-]{36}$/i.test(id)) return `${id.slice(0, 8)}…`;
  return id;
}

/** Unwrap `{ name }` / `{ id }` refs before stringifying (ThreatActor objects). */
export function pillItemToString(item: unknown): string {
  if (typeof item === "string") return item.trim();
  if (typeof item === "number" || typeof item === "boolean") {
    return String(item);
  }
  if (!item || typeof item !== "object") return "";

  const record = item as Record<string, unknown>;
  for (const key of ["name", "id", "value", "label"] as const) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return "";
}

function collectPillItems(item: unknown): string[] {
  if (item == null) return [];
  if (Array.isArray(item)) return item.flatMap(collectPillItems);
  const text = pillItemToString(item);
  return text ? [text] : [];
}

export function splitPillValues(value: unknown): string[] {
  let raw: string[];
  if (typeof value === "string") {
    raw = value
      .split(value.includes(";") ? ";" : ",")
      .map((item) => item.trim())
      .filter(Boolean);
  } else {
    raw = collectPillItems(value);
  }

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of raw) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

export interface NormalizedReference {
  url: string;
  label: string;
}

/** Flatten ObjectReferences maps (`{ public: { 1: url } }`) into leaf values. */
export function flattenReferences(value: unknown): unknown[] {
  if (value == null) return [];
  if (Array.isArray(value)) {
    return value.flatMap((item) => flattenReferences(item));
  }
  if (typeof value === "string") return [value];
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap((item) =>
      flattenReferences(item),
    );
  }
  return [];
}

/** Normalize string URLs or `{ url, title, name, link, ... }` reference objects. */
export function normalizeReference(ref: unknown): NormalizedReference | null {
  if (typeof ref === "string") {
    const url = safeHttpUrl(ref);
    if (!url) return null;
    return { url, label: url };
  }

  if (!ref || typeof ref !== "object") return null;

  const record = ref as Record<string, unknown>;
  const urlCandidate = [record.url, record.link, record.href].find(
    (value) => typeof value === "string" && value.trim(),
  );
  if (typeof urlCandidate !== "string") return null;

  const url = safeHttpUrl(urlCandidate);
  if (!url) return null;
  const labelCandidate = [
    record.title,
    record.name,
    record.label,
    record.text,
  ].find((value) => typeof value === "string" && value.trim());
  const label =
    typeof labelCandidate === "string" ? labelCandidate.trim() : url;

  return { url, label };
}

export type TerrainScopeKind = "Domains" | "Targets" | "Platforms";

export interface ParsedTerrain {
  narrative: string;
  scopes: Array<{ kind: TerrainScopeKind; values: string[] }>;
  inlinePaths: string[];
}

const SCOPED_PATH_RE = /(?:[A-Za-z][A-Za-z0-9]*::)+[A-Za-z0-9][A-Za-z0-9_.-]*/g;
const SCOPE_LINE_RE = /^(Domains|Targets|Platforms):\s*(.+)$/i;

/** Split legacy terrain markdown into narrative prose and structured surface scopes. */
export function parseTerrainMarkdown(text: string): ParsedTerrain {
  const lines = text.split("\n");
  const scopes: ParsedTerrain["scopes"] = [];
  let cutIndex = lines.length;

  while (cutIndex > 0) {
    const line = lines[cutIndex - 1]?.trim() ?? "";
    if (!line) {
      cutIndex -= 1;
      continue;
    }
    const match = line.match(SCOPE_LINE_RE);
    if (!match?.[2]) break;
    const values = match[2].split(/[,;]/).flatMap((part) => {
      const trimmed = part.trim();
      return trimmed ? [trimmed] : [];
    });
    scopes.unshift({
      kind: match[1] as TerrainScopeKind,
      values,
    });
    cutIndex -= 1;
  }

  const narrative = lines.slice(0, cutIndex).join("\n").trim();
  const rawPaths = (text.match(SCOPED_PATH_RE) ?? []).map(normalizeScopedPath);
  const inlinePaths = preferLongestScopedPaths(rawPaths);

  return { narrative, scopes, inlinePaths };
}

/** One way a surface term may be written in prose. */
interface SurfaceSpelling {
  /** The term's key in the vocabulary. */
  key: string;
  text: string;
  lower: string;
  /** The text as a whole word; null for a `Scope::path`, which matches as it is written. */
  word: RegExp | null;
}

const surfaceSpellings = new WeakMap<
  Record<string, VocabTerm>,
  SurfaceSpelling[]
>();

function spellingsOf(bucket: Record<string, VocabTerm>): SurfaceSpelling[] {
  let spellings = surfaceSpellings.get(bucket);
  if (spellings) return spellings;
  spellings = Object.entries(bucket).flatMap(([key, term]) =>
    [...new Set([key, term.name, ...(term.aliases ?? [])])].flatMap((raw) => {
      const text = raw.trim();
      if (text.length < 2) return [];
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return {
        key,
        text,
        lower: text.toLowerCase(),
        word: text.includes("::") ? null : new RegExp(`\\b${escaped}\\b`, "i"),
      };
    }),
  );
  surfaceSpellings.set(bucket, spellings);
  return spellings;
}

/** Match surface vocabulary terms mentioned in free-form terrain prose. */
export function findSurfaceTermsInText(
  index: VocabIndex,
  text: string,
): string[] {
  const bucket = index.surface;
  if (!bucket || !text.trim()) return [];

  const lower = text.toLowerCase();
  const matches = new Map<string, number>();
  for (const spelling of spellingsOf(bucket)) {
    // Few terms are in any one text, and looking for a substring costs far less than a RegExp.
    if (!lower.includes(spelling.lower)) continue;
    const { key, word } = spelling;
    if (word ? !word.test(text) : !text.includes(spelling.text)) continue;
    matches.set(key, Math.max(matches.get(key) ?? 0, spelling.text.length));
  }

  const keys = [...matches.entries()]
    .toSorted((a, b) => b[1] - a[1])
    .map(([key]) => key);
  return keys.filter(
    (key) =>
      !keys.some(
        (other) => other.startsWith(`${key}::`) && text.includes(other),
      ),
  );
}

function normalizeScopedPath(path: string): string {
  return path.replace(/[.,;:!?)]+$/g, "");
}

function preferLongestScopedPaths(paths: string[]): string[] {
  const unique = [...new Set(paths.filter(Boolean))];
  return unique.filter(
    (path) =>
      !unique.some((other) => other !== path && other.startsWith(`${path}::`)),
  );
}
