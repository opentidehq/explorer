import { loadBundleSync } from "@/lib/data/server";
import { libraryName } from "@/lib/explorer/title";

/** What this site's library is called, in titles and link previews. */
export function siteName(): string {
  return libraryName(loadBundleSync().source);
}

/** What every page's link preview says; a page that sets `openGraph` replaces it whole. */
export function openGraph() {
  return { type: "website", siteName: siteName() } as const;
}
