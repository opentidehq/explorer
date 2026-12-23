import fs from "node:fs";
import path from "node:path";
import { normalizeExplorerBundle } from "@/lib/data/catalog";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import { enrichBundle } from "@/lib/opentide/enrich-bundle";
import { extractObjectDescription } from "@/lib/opentide/object-description";
import { VISIBILITY_FILE } from "@/lib/opentide/visibility";
import type {
  BundleObjectSummary,
  ExplorerBundle,
  RawExplorerBundle,
} from "@/lib/opentide/types";

const DATA_DIR = path.join(process.cwd(), "public", "data");

/** Whether the corpus exported its visibility, so pages can say so (app/layout.tsx). */
export function hasVisibilitySync(dir: string = DATA_DIR): boolean {
  return fs.existsSync(path.join(dir, VISIBILITY_FILE));
}

let cached: ExplorerBundle | null = null;
let summariesById: Map<string, BundleObjectSummary> | null = null;

/**
 * The bundle as the client reads it, embedded signals promoted to objects: build-time pages
 * must exist for every object the client can link to.
 */
export function readBundle(raw: RawExplorerBundle): ExplorerBundle {
  return enrichBundle(normalizeExplorerBundle(raw));
}

/**
 * Build-time only: route params and per-object metadata. Never pass this into client
 * components — the client fetches the catalogue from `/data`.
 */
export function loadBundleSync(): ExplorerBundle {
  if (!cached) {
    const file = path.join(DATA_DIR, "explorer.bundle.json");
    cached = readBundle(
      JSON.parse(fs.readFileSync(file, "utf8")) as RawExplorerBundle,
    );
  }
  return cached;
}

/**
 * One permalink per object: `/threats/<uuid>/`, `/signals/<uuid>/`, … An object of a type
 * the explorer does not know, or whose id cannot be a folder's name, has no page.
 *
 * A static export needs one page per route, so a corpus with no objects yet gets one that
 * opens the empty explorer.
 */
export function objectRouteParams(
  bundle: ExplorerBundle,
): Array<{ type: string; uuid: string }> {
  const params = bundle.summaries
    .filter(
      ({ type, uuid }) =>
        Object.hasOwn(TYPE_PLURALS, type) && /^[\w-]+$/.test(uuid),
    )
    .map(({ type, uuid }) => ({ type: TYPE_PLURALS[type], uuid }));
  return params.length ? params : [{ type: "threats", uuid: "none" }];
}

/** Prose for a link preview: markdown marks dropped, cut at a word. */
export function plainDescription(text: string, limit = 200): string {
  const plain = text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= limit) return plain;
  const cut = plain.slice(0, limit - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A summary and a one-paragraph plain-text description, for page metadata. */
export function objectMetadataSync(
  uuid: string,
): { summary: BundleObjectSummary; description: string | null } | null {
  const bundle = loadBundleSync();
  summariesById ??= new Map(bundle.summaries.map((s) => [s.uuid, s]));
  const summary = summariesById.get(uuid);
  if (!summary) return null;
  const raw = extractObjectDescription(bundle.flatIndex[uuid]);
  return { summary, description: raw ? plainDescription(raw) : null };
}
