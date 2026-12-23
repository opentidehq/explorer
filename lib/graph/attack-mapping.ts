import {
  normalizeTechniques,
  techniquesResolver,
  type GraphContext,
} from "@/lib/opentide/graph";
import {
  lookupVocabTerm,
  formatVocabDisplayName,
  type VocabIndex,
  type VocabTerm,
} from "@/lib/opentide/vocab";
import type { BundleObjectSummary, ObjectType } from "@/lib/opentide/types";

/**
 * ATT&CK coverage, by one definition for every view:
 *
 * - a technique is *in the library* when an object resolves to it (`resolveObjectTechniques`);
 * - it is *detected* when one of those objects is an objective, a signal or a rule: a threat
 *   alone is a gap;
 * - each id counts on its own. Covering T1059 does not cover T1059.001, nor the reverse, as in
 *   opentide's own reports;
 * - Enterprise, ICS and Mobile are separate matrices, and a share is always of one of them.
 */

export type AttackMatrixKind = "Enterprise" | "ICS" | "Mobile";

export interface AttackTechniqueMapping {
  techniqueId: string;
  name: string;
  description?: string;
  tactic: string;
  matrix: AttackMatrixKind;
  objects: AttackObject[];
  /** How many of the objects detect it: objectives, signals and rules. */
  detections: number;
}

export interface AttackObject {
  id: string;
  name: string;
  role: ObjectType;
}

export interface AttackMatrixModel {
  matrix: AttackMatrixKind;
  /** The ATT&CK version the vocabulary names, or null. */
  versionLabel: string | null;
  tactics: string[];
  techniques: AttackTechniqueMapping[];
  techniqueById: Map<string, AttackTechniqueMapping>;
}

export const ATTACK_MATRIX_KINDS: AttackMatrixKind[] = [
  "Enterprise",
  "ICS",
  "Mobile",
];

const ENTERPRISE_TACTIC_ORDER = [
  "reconnaissance",
  "resource-development",
  "initial-access",
  "execution",
  "persistence",
  "privilege-escalation",
  // ATT&CK 19 split Defense Evasion into the two that follow it.
  "defense-evasion",
  "stealth",
  "defense-impairment",
  "credential-access",
  "discovery",
  "lateral-movement",
  "collection",
  "command-and-control",
  "exfiltration",
  "impact",
] as const;

const ICS_TACTIC_ORDER = [
  "initial-access",
  "execution",
  "persistence",
  "privilege-escalation",
  "evasion",
  "discovery",
  "lateral-movement",
  "collection",
  "command-and-control",
  "inhibit-response-function",
  "impair-process-control",
  "impact",
] as const;

const MOBILE_TACTIC_ORDER = [
  "initial-access",
  "execution",
  "persistence",
  "privilege-escalation",
  "defense-evasion",
  "credential-access",
  "discovery",
  "lateral-movement",
  "collection",
  "command-and-control",
  "exfiltration",
  "impact",
] as const;

const TACTIC_ORDER_BY_MATRIX: Record<AttackMatrixKind, readonly string[]> = {
  Enterprise: ENTERPRISE_TACTIC_ORDER,
  ICS: ICS_TACTIC_ORDER,
  Mobile: MOBILE_TACTIC_ORDER,
};

const TACTIC_LABELS: Record<string, string> = {
  reconnaissance: "Reconnaissance",
  "resource-development": "Resource Development",
  "initial-access": "Initial Access",
  execution: "Execution",
  persistence: "Persistence",
  "privilege-escalation": "Privilege Escalation",
  "defense-evasion": "Defense Evasion",
  stealth: "Stealth",
  "defense-impairment": "Defense Impairment",
  "credential-access": "Credential Access",
  discovery: "Discovery",
  "lateral-movement": "Lateral Movement",
  collection: "Collection",
  "command-and-control": "Command and Control",
  exfiltration: "Exfiltration",
  impact: "Impact",
  evasion: "Evasion",
  "inhibit-response-function": "Inhibit Response Function",
  "impair-process-control": "Impair Process Control",
};

const UNCATEGORIZED = "uncategorized";

function normalizeTactic(stage: string): string {
  return stage
    .trim()
    .toLowerCase()
    .replace(/priviledge/g, "privilege")
    .replace(/[_\s]+/g, "-");
}

function parseMatrixFromName(name: string): AttackMatrixKind | null {
  const bracketMatch = name.match(/^\[(Enterprise|ICS|Mobile)\]/i);
  if (bracketMatch?.[1]) {
    const value = bracketMatch[1].toLowerCase();
    if (value === "ics") return "ICS";
    if (value === "mobile") return "Mobile";
    return "Enterprise";
  }

  // opentide vocab prefixes from STIX merge: "Industrial : …", "Mobile : …"
  const colonMatch = name.match(/^(Industrial|Mobile|Enterprise)\s*:/i);
  if (colonMatch?.[1]) {
    const value = colonMatch[1].toLowerCase();
    if (value === "industrial") return "ICS";
    if (value === "mobile") return "Mobile";
    return "Enterprise";
  }

  return null;
}

function parseMatrixFromLink(
  link: string | undefined,
): AttackMatrixKind | null {
  if (!link) return null;
  if (link.includes("/techniques/ics/")) return "ICS";
  if (link.includes("/techniques/mobile/")) return "Mobile";
  if (link.includes("/techniques/enterprise/")) return "Enterprise";
  return null;
}

export function parseAttackMatrix(term: VocabTerm): AttackMatrixKind {
  return (
    parseMatrixFromName(term.name) ??
    parseMatrixFromLink(term.link) ??
    "Enterprise"
  );
}

interface TechniqueMeta {
  techniqueId: string;
  name: string;
  description?: string;
  matrix: AttackMatrixKind;
  tactics: string[];
}

interface AttackVocabulary {
  versionLabel: string | null;
  byId: Map<string, TechniqueMeta>;
}

const TECHNIQUE_KEY_RE = /^(?:(.*)::)?(T\d[\w.]*)$/i;

/** The vocabulary's techniques, read once: a vocabulary has thousands of keys, some compound. */
const vocabularies = new WeakMap<VocabIndex, AttackVocabulary>();

function attackVocabulary(index: VocabIndex): AttackVocabulary {
  let vocabulary = vocabularies.get(index);
  if (vocabulary) return vocabulary;

  const byId = new Map<string, TechniqueMeta>();
  /** Tactics named only by a compound key: `Initial Access::T1195`. */
  const keyed = new Map<string, Set<string>>();
  for (const [key, term] of Object.entries(index["att&ck"] ?? {})) {
    const [, tactic, id] = key.match(TECHNIQUE_KEY_RE) ?? [];
    const techniqueId = id?.toUpperCase();
    if (!techniqueId) continue;
    if (tactic) {
      const tactics = keyed.get(techniqueId) ?? new Set();
      keyed.set(techniqueId, tactics.add(normalizeTactic(tactic)));
    } else if (!byId.has(techniqueId)) {
      byId.set(techniqueId, {
        techniqueId,
        name: formatVocabDisplayName(term.name),
        description: term.description,
        matrix: parseAttackMatrix(term),
        tactics: termTactics(term),
      });
    }
  }
  for (const meta of byId.values()) {
    if (meta.tactics.length) continue;
    const tactics = keyed.get(meta.techniqueId);
    meta.tactics = tactics ? [...tactics] : [UNCATEGORIZED];
  }

  vocabulary = { byId, versionLabel: detectAttackVersionLabel(index) };
  vocabularies.set(index, vocabulary);
  return vocabulary;
}

function termTactics(term: VocabTerm): string[] {
  const stages = term.stages?.length ? term.stages : [term.stage];
  return [
    ...new Set(
      stages.flatMap((stage) => (stage ? normalizeTactic(stage) : [])),
    ),
  ];
}

/** A technique the corpus names, known to the vocabulary or not. */
function techniqueMeta(index: VocabIndex, techniqueId: string): TechniqueMeta {
  const known = attackVocabulary(index).byId.get(techniqueId);
  if (known) return known;
  const term = lookupVocabTerm(index, "att&ck", techniqueId);
  const tactics = term ? termTactics(term) : [];
  return {
    techniqueId,
    name: term ? formatVocabDisplayName(term.name) : techniqueId,
    description: term?.description,
    matrix: term ? parseAttackMatrix(term) : "Enterprise",
    tactics: tactics.length ? tactics : [UNCATEGORIZED],
  };
}

/** The tactics of a technique, as ATT&CK names them, in its matrix's order. */
export function techniqueTactics(
  index: VocabIndex,
  techniqueId: string,
): string[] {
  const { tactics, matrix } = techniqueMeta(index, techniqueId);
  return sortTactics(new Set(tactics), matrix).flatMap((tactic) =>
    tactic === UNCATEGORIZED ? [] : formatTacticLabel(tactic),
  );
}

/** Every tactic in the order an attack goes through them, Enterprise's first. */
export const TACTIC_NAMES: readonly string[] = [
  ...new Set(ATTACK_MATRIX_KINDS.flatMap((m) => TACTIC_ORDER_BY_MATRIX[m])),
].map((tactic) => formatTacticLabel(tactic));

/**
 * Resolved techniques per context and object. Contexts are snapshots of an immutable bundle,
 * so the search index, every matrix and the inspector share one resolution per object.
 */
const resolvedTechniques = new WeakMap<GraphContext, Map<string, string[]>>();

/**
 * An object's ATT&CK techniques, in upper case: its own, and those it takes from what it
 * detects. The generator resolves them into the summary; the graph supplies a rule's
 * detection model's, and everything for a bundle without them.
 */
export function resolveObjectTechniques(
  ctx: GraphContext,
  summary: BundleObjectSummary,
): string[] {
  let cache = resolvedTechniques.get(ctx);
  if (!cache) {
    cache = new Map();
    resolvedTechniques.set(ctx, cache);
  }
  let techniques = cache.get(summary.uuid);
  if (!techniques) {
    const stated = normalizeTechniques(summary.techniques);
    const partial = summary.type === "rule" || summary.type === "signal";
    techniques =
      stated.length && !partial
        ? stated
        : [...new Set([...stated, ...techniquesResolver(ctx, summary.uuid)])];
    cache.set(summary.uuid, techniques);
  }
  return techniques;
}

function sortTactics(
  tactics: ReadonlySet<string>,
  matrix: AttackMatrixKind,
): string[] {
  const order = TACTIC_ORDER_BY_MATRIX[matrix];
  const rest = [...tactics].filter((tactic) => !order.includes(tactic));
  return [
    ...order.filter((tactic) => tactics.has(tactic)),
    ...rest.toSorted((a, b) =>
      formatTacticLabel(a).localeCompare(formatTacticLabel(b)),
    ),
  ];
}

/** The ATT&CK version the vocabulary's links name (attack.mitre.org/versions/vX), if any does. */
export function detectAttackVersionLabel(index: VocabIndex): string | null {
  let best: string | null = null;
  for (const { link } of Object.values(index["att&ck"] ?? {})) {
    const version = link?.match(
      /attack\.mitre\.org\/versions\/v([\d.]+)/i,
    )?.[1];
    if (!version) continue;
    if (best === null || byNumber.compare(version, best) > 0) best = version;
  }
  return best && `v${best}`;
}

const byNumber = new Intl.Collator("en", { numeric: true });

/** The objects per technique. Threats name techniques; every other type detects them. */
function objectsByTechnique(
  ctx: GraphContext,
  summaries: readonly BundleObjectSummary[],
  visibleIds?: ReadonlySet<string>,
): Map<string, AttackObject[]> {
  const byTechnique = new Map<string, AttackObject[]>();
  for (const summary of summaries) {
    if (visibleIds && !visibleIds.has(summary.uuid)) continue;
    const { uuid: id, name, type: role } = summary;
    for (const techniqueId of resolveObjectTechniques(ctx, summary)) {
      const objects = byTechnique.get(techniqueId);
      if (objects) objects.push({ id, name, role });
      else byTechnique.set(techniqueId, [{ id, name, role }]);
    }
  }
  return byTechnique;
}

function detectionCount(objects: readonly AttackObject[]): number {
  return objects.filter((object) => object.role !== "threat").length;
}

/** Map visible corpus objects onto one matrix: every technique it has, and who names it. */
export function buildAttackMatrixModel(
  ctx: GraphContext,
  summaries: readonly BundleObjectSummary[],
  visibleIds: ReadonlySet<string>,
  vocabIndex: VocabIndex,
  matrix: AttackMatrixKind = "Enterprise",
): AttackMatrixModel {
  const objectsOf = objectsByTechnique(ctx, summaries, visibleIds);
  const { byId, versionLabel } = attackVocabulary(vocabIndex);
  const metas = [...byId.values()];
  for (const techniqueId of objectsOf.keys()) {
    if (!byId.has(techniqueId)) {
      metas.push(techniqueMeta(vocabIndex, techniqueId));
    }
  }

  const techniqueById = new Map<string, AttackTechniqueMapping>();
  const placements: AttackTechniqueMapping[] = [];
  const tactics = new Set<string>();
  for (const { tactics: placed, ...meta } of metas) {
    if (meta.matrix !== matrix) continue;
    const objects = objectsOf.get(meta.techniqueId) ?? [];
    const detections = detectionCount(objects);
    for (const tactic of placed) {
      const placement = { ...meta, tactic, objects, detections };
      if (!techniqueById.has(meta.techniqueId)) {
        techniqueById.set(meta.techniqueId, placement);
      }
      tactics.add(tactic);
      placements.push(placement);
    }
  }
  placements.sort((a, b) =>
    a.techniqueId < b.techniqueId ? -1 : a.techniqueId > b.techniqueId ? 1 : 0,
  );

  return {
    matrix,
    versionLabel,
    tactics: sortTactics(tactics, matrix),
    techniques: placements,
    techniqueById,
  };
}

export interface AttackCoverage {
  matrix: AttackMatrixKind;
  /** Techniques of the matrix an object resolves to. */
  inLibrary: number;
  /** Of those, the ones an objective, a signal or a rule detects. */
  detected: number;
}

/**
 * Coverage of the whole library per matrix it touches, the one it says most about first. The
 * matrix view shows the same numbers when nothing is filtered.
 */
export function attackCoverage(
  ctx: GraphContext,
  summaries: readonly BundleObjectSummary[],
  vocabIndex: VocabIndex,
): AttackCoverage[] {
  const rows = ATTACK_MATRIX_KINDS.map((matrix) => ({
    matrix,
    inLibrary: 0,
    detected: 0,
  }));
  for (const [techniqueId, objects] of objectsByTechnique(ctx, summaries)) {
    const { matrix } = techniqueMeta(vocabIndex, techniqueId);
    const row = rows.find((entry) => entry.matrix === matrix)!;
    row.inLibrary += 1;
    if (detectionCount(objects) > 0) row.detected += 1;
  }
  return rows
    .filter((row) => row.inLibrary > 0)
    .toSorted((a, b) => b.inLibrary - a.inLibrary);
}

export function formatTacticLabel(tactic: string): string {
  return TACTIC_LABELS[tactic] ?? tactic.replace(/-/g, " ");
}
