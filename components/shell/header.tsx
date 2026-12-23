"use client";

import {
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import {
  GitHubLogo,
  Mark,
  MenuIcon,
  OutIcon,
  SearchIcon,
} from "@/components/shell/icons";
import { librarySource, navItems, SITE } from "@/components/shell/nav";
import { useModKey } from "@/components/shell/use-mod-key";

export function Header() {
  const catalog = useCatalog();
  const { setOverlay } = useExplorerActions();
  const page = useExplorer((s) => s.route.view.page);
  const { name, repository } = librarySource(catalog);
  const mod = useModKey();
  return (
    <header className="bar">
      <div className="wrap">
        <a className="brand" href={SITE} aria-label="opentide.org">
          <Mark />
          opentide
        </a>
        <nav className="site-nav" aria-label="This library">
          {navItems(catalog).map((item) => (
            <RouteLink
              key={item.page}
              view={item.view}
              open={null}
              aria-current={item.page === page ? "page" : undefined}
            >
              {item.label}
            </RouteLink>
          ))}
        </nav>
        <div className="tools">
          <button
            type="button"
            className="find"
            aria-label="Search the library"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={() => setOverlay("palette")}
          >
            <SearchIcon />
            <span>Search the library</span>
            <kbd>{mod} K</kbd>
          </button>
          <nav className="site-nav" aria-label="opentide.org">
            <a
              className="out"
              href={`${SITE}/docs/`}
              target="_blank"
              rel="noopener"
            >
              Docs <OutIcon />
            </a>
          </nav>
          {repository ? (
            <a
              className="icon hide-s"
              href={repository}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${name || "The library"}'s repository`}
            >
              <GitHubLogo />
            </a>
          ) : null}
          <button
            type="button"
            className="icon menu"
            aria-label="Menu"
            onClick={() => setOverlay("menu")}
          >
            <MenuIcon />
          </button>
        </div>
      </div>
    </header>
  );
}
