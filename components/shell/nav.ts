import type { Catalog } from "@/lib/explorer/catalog";
import { hasVisibility } from "@/lib/explorer/coverage-data";
import {
  viewNamed,
  VIEWS,
  type View,
  type ViewName,
} from "@/lib/explorer/route";
import { libraryName } from "@/lib/explorer/title";
import { safeHttpUrl } from "@/lib/opentide/safe-href";

export const VIEW_LABELS: Record<ViewName, string> = {
  library: "Library",
  graph: "Graph",
  attack: "ATT&CK",
  coverage: "Coverage",
  visibility: "Visibility",
  checks: "Checks",
};

/** The views this corpus has: no Visibility when nothing says a word about logs. */
export function navItems(
  catalog: Catalog,
): Array<{ page: ViewName; label: string; view: View }> {
  return VIEWS.filter(
    (page) => page !== "visibility" || hasVisibility(catalog),
  ).map((page) => ({ page, label: VIEW_LABELS[page], view: viewNamed(page) }));
}

export const SITE = "https://opentide.org";
export const SITE_LINKS = [
  { label: "Docs", href: `${SITE}/docs/` },
  { label: "Specifications", href: `${SITE}/docs/specifications/` },
  { label: "Blog", href: `${SITE}/blog/` },
  { label: "Changelog", href: `${SITE}/changelog/` },
] as const;

export interface LibrarySource {
  /** `opentidehq/library`, or null for a library built without a repository. */
  name: string | null;
  repository: string | null;
  commit: { short: string; href: string | null } | null;
  /** `23 December 2026`, in UTC so every reader sees one date; null when unknown. */
  date: string | null;
}

export function librarySource({ bundle }: Catalog): LibrarySource {
  const repository = safeHttpUrl(bundle.source?.repository);
  const ref = bundle.source?.ref;
  const made = new Date(bundle.generatedAt);
  return {
    name: repository ? libraryName(bundle.source) : null,
    repository,
    commit: ref
      ? {
          short: ref.slice(0, 7),
          href: repository
            ? `${repository}/tree/${encodeURIComponent(ref)}`
            : null,
        }
      : null,
    date: Number.isNaN(made.getTime())
      ? null
      : new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(made),
  };
}
