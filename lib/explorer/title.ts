import type { Catalog } from "@/lib/explorer/catalog";
import type { Route } from "@/lib/explorer/route";
import { safeHttpUrl } from "@/lib/opentide/safe-href";
import type { BundleSource } from "@/lib/opentide/types";

export const DEFAULT_LIBRARY = "opentide library";

/** `opentidehq/library`: what a library is called, from the repository it was built from. */
export function libraryName(source: BundleSource | undefined): string {
  const repository = safeHttpUrl(source?.repository);
  if (!repository) return DEFAULT_LIBRARY;
  const path = new URL(repository).pathname
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/, "");
  return path || DEFAULT_LIBRARY;
}

function titleOf(catalog: Catalog, { view, open }: Route): string | null {
  if (open?.kind === "object") {
    return catalog.summaries.get(open.id)?.name ?? null;
  }
  if (open?.kind === "technique") return open.id;
  if (open?.kind === "source") return open.key.replace(/^[^:]*:/, "");
  switch (view.page) {
    case "library":
      return view.query.trim() || null;
    case "graph":
      return "Graph";
    case "attack":
      return "ATT&CK";
    case "coverage":
      return "Coverage";
    case "visibility":
      return "Visibility";
    case "checks":
      return "Checks";
    case "missing":
      return "Not found";
  }
}

/** The tab's title: the page, then the library. The static pages' metadata says the same. */
export function pageTitle(catalog: Catalog, route: Route): string {
  const library = libraryName(catalog.bundle.source);
  const page = titleOf(catalog, route);
  return page ? `${page} · ${library}` : library;
}
