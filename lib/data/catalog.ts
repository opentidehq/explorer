import { asArray, asRecord, asStrings, emptyIndex } from "@/lib/opentide/json";
import {
  OBJECT_TYPES,
  type BundleObjectSummary,
  type ExplorerBundle,
  type ModelsIndex,
  type ObjectBody,
  type RawExplorerBundle,
} from "@/lib/opentide/types";
import {
  VISIBILITY_FILE,
  normalizeVisibility,
  type VisibilityExport,
} from "@/lib/opentide/visibility";
import {
  expandSlimVocab,
  isSlimVocab,
  type VocabIndex,
} from "@/lib/opentide/vocab";

export function catalogDataUrl(filename: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const prefix = base.endsWith("/") ? base.slice(0, -1) : base;
  return `${prefix}/data/${filename}`;
}

/** Rebuild the per-type model index from `flatIndex` and the summaries' types. */
function modelsFromSummaries(
  flatIndex: Record<string, ObjectBody>,
  summaries: BundleObjectSummary[],
): ModelsIndex {
  const models: ModelsIndex = {
    threat: emptyIndex(),
    objective: emptyIndex(),
    signal: emptyIndex(),
    rule: emptyIndex(),
  };
  for (const summary of summaries) {
    const body = flatIndex[summary.uuid];
    if (body && OBJECT_TYPES.includes(summary.type)) {
      models[summary.type][summary.uuid] = body;
    }
  }
  return models;
}

/**
 * Accept both bundle layouts: 0.1 ships `models` and `signals` beside `flatIndex`, 0.2 ships
 * `flatIndex` alone. Older bundles also omit `actors` / `platforms` on summaries.
 */
export function normalizeExplorerBundle(
  bundle: RawExplorerBundle | ExplorerBundle,
): ExplorerBundle {
  const flatIndex = (asRecord(bundle.flatIndex) ?? {}) as Record<
    string,
    ObjectBody
  >;
  const summaries = asArray(bundle.summaries).flatMap((value) => {
    const summary = asRecord(value);
    if (!summary) return [];
    // `enrichBundle` reads every field again: here only the lists are made whole.
    return {
      ...(summary as unknown as BundleObjectSummary),
      techniques: asStrings(summary["techniques"]),
      actors: asStrings(summary["actors"]),
      platforms: asStrings(summary["platforms"]),
    };
  });

  const raw = asRecord(bundle.models);
  const models: ModelsIndex =
    raw && OBJECT_TYPES.every((type) => asRecord(raw[type]))
      ? (raw as unknown as ModelsIndex)
      : modelsFromSummaries(flatIndex, summaries);

  return {
    ...bundle,
    flatIndex,
    chaining: (asRecord(bundle.chaining) ?? {}) as ExplorerBundle["chaining"],
    summaries,
    models,
    signals: bundle.signals ?? { ...models.signal },
  };
}

export interface CatalogPayload {
  bundle: ExplorerBundle;
  vocabIndex: VocabIndex;
  /** `explorer.visibility.json`, when the corpus exported it (opt-in); else null. */
  visibility: VisibilityExport | null;
}

export type CatalogStage = "fetching" | "indexing";

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** The corpus's vocabulary; a site always ships one, so a missing file means ids for names. */
async function loadVocab(): Promise<VocabIndex> {
  const slim = await fetchJson<unknown>(catalogDataUrl("explorer.vocab.json"));
  return isSlimVocab(slim) ? expandSlimVocab(slim) : {};
}

/**
 * On `<html>`: `data-visibility` when the site has a visibility export. The export is
 * opt-in, and asking for a file that is not there logs an error on every page.
 */
export const VISIBILITY_ATTRIBUTE = "data-visibility";

function siteHasVisibility(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.hasAttribute(VISIBILITY_ATTRIBUTE)
  );
}

/** Load catalogue JSON once from `/data`. Pages must not inline these files. */
export async function loadCatalog(
  onStage?: (stage: CatalogStage) => void,
  hasVisibility: boolean = siteHasVisibility(),
): Promise<CatalogPayload> {
  onStage?.("fetching");
  const [bundle, vocabIndex, visibility] = await Promise.all([
    fetchJson<RawExplorerBundle>(catalogDataUrl("explorer.bundle.json")),
    loadVocab(),
    hasVisibility
      ? fetchJson<unknown>(catalogDataUrl(VISIBILITY_FILE))
      : Promise.resolve(null),
  ]);

  if (!bundle) {
    throw new Error("Catalogue bundle is unavailable");
  }

  onStage?.("indexing");
  return {
    bundle: normalizeExplorerBundle(bundle),
    vocabIndex,
    visibility: normalizeVisibility(visibility),
  };
}
