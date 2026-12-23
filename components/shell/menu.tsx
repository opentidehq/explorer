"use client";

import { Dialog } from "@/components/shell/dialog";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { librarySource, navItems, SITE_LINKS } from "@/components/shell/nav";

/** Small screens: the header's links as a page of their own. */
export function Menu() {
  const catalog = useCatalog();
  const { setOverlay } = useExplorerActions();
  const { name, repository } = librarySource(catalog);
  return (
    <Dialog label="Menu" className="sheet" onClose={() => setOverlay(null)}>
      <div className="sheet-top">
        <b>Menu</b>
        <button
          type="button"
          className="btn ghost"
          onClick={() => setOverlay(null)}
        >
          Close
        </button>
      </div>
      <h2>{name ?? "This library"}</h2>
      {navItems(catalog).map((item) => (
        <RouteLink key={item.page} view={item.view} open={null}>
          {item.label}
        </RouteLink>
      ))}
      {repository ? (
        <a href={repository} target="_blank" rel="noopener noreferrer">
          Repository
        </a>
      ) : null}
      <h2>opentide.org</h2>
      {SITE_LINKS.map(({ label, href }) => (
        <a key={label} href={href} target="_blank" rel="noopener">
          {label}
        </a>
      ))}
    </Dialog>
  );
}
