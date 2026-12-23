"use client";

import { LibraryMenu } from "@/components/shell/library-menu";
import {
  RouteLink,
  useCatalog,
  useExplorer,
} from "@/components/shell/explorer-state";
import { Mark } from "@/components/shell/icons";
import { navItems } from "@/components/shell/nav";
import { SearchBox } from "@/components/shell/search-box";
import { NARROW, useMedia } from "@/components/shell/use-media";
import { LIBRARY } from "@/lib/explorer/route";

/**
 * The views, as tabs that keep their place: another view opens as it was left, with what was
 * open in it. The one already shown starts over.
 */
export function ViewLinks({ className }: { className: string }) {
  const catalog = useCatalog();
  const { view, open } = useExplorer((s) => s.route);
  const { page } = view;
  const places = useExplorer((s) => s.places);
  // Where the pane covers the view, a tab leads to the view itself, as it is under the pane.
  const narrow = useMedia(NARROW);
  const covered = narrow && open !== null;
  return (
    <nav className={className} aria-label="Views">
      {navItems(catalog).map((item) => {
        const place = item.page === page ? undefined : places[item.page];
        return (
          <RouteLink
            key={item.page}
            view={
              place?.view ?? (covered && item.page === page ? view : item.view)
            }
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
      <SearchBox />
    </header>
  );
}
