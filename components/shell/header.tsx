"use client";

import { LibraryMenu } from "@/components/shell/library-menu";
import {
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { Mark, SearchIcon } from "@/components/shell/icons";
import { navItems } from "@/components/shell/nav";
import { NARROW, useMedia } from "@/components/shell/use-media";
import { useModKey } from "@/components/shell/use-mod-key";
import { LIBRARY } from "@/lib/explorer/route";

/**
 * The views, as tabs that keep their place: another view opens as it was left, with what was
 * open in it. The one already shown starts over.
 */
export function ViewLinks({ className }: { className: string }) {
  const catalog = useCatalog();
  const page = useExplorer((s) => s.route.view.page);
  const places = useExplorer((s) => s.places);
  // Where the pane covers the view, a tab leads to the view itself.
  const narrow = useMedia(NARROW);
  return (
    <nav className={className} aria-label="Views">
      {navItems(catalog).map((item) => {
        const place = item.page === page ? undefined : places[item.page];
        return (
          <RouteLink
            key={item.page}
            view={place?.view ?? item.view}
            open={narrow ? null : (place?.open ?? null)}
            aria-current={item.page === page ? "page" : undefined}
          >
            {item.label}
          </RouteLink>
        );
      })}
    </nav>
  );
}

function Find() {
  const { setOverlay } = useExplorerActions();
  const mod = useModKey();
  return (
    <button
      type="button"
      className="find"
      aria-keyshortcuts="Control+K Meta+K"
      onClick={() => setOverlay("palette")}
    >
      <SearchIcon />
      <span className="cut">Search the library</span>
      <kbd aria-hidden="true">{mod} K</kbd>
    </button>
  );
}

export function Header() {
  return (
    <header className="bar">
      <RouteLink
        className="brand"
        view={LIBRARY}
        open={null}
        aria-label="opentide, to the whole library"
      >
        <Mark />
      </RouteLink>
      <LibraryMenu />
      <ViewLinks className="views" />
      <Find />
    </header>
  );
}
