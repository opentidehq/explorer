"use client";

import {
  useCatalog,
  useCopy,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { DownIcon, OutIcon } from "@/components/shell/icons";
import { librarySource, SITE_LINKS } from "@/components/shell/nav";
import { Popover } from "@/components/shell/popover";

/** The library's name in the bar, and under it where the library comes from and the way out. */
export function LibraryMenu() {
  const catalog = useCatalog();
  const { setOverlay } = useExplorerActions();
  const copy = useCopy();
  const { name, repository, commit, date } = librarySource(catalog);
  const shown = name ?? "opentide library";
  return (
    <Popover
      button={
        <>
          <span className="cut">{shown}</span>
          <DownIcon />
        </>
      }
      buttonLabel={`${shown}: about this library`}
      buttonClass="library-button"
      label="About this library"
    >
      {(close) => (
        <>
          {repository ? (
            <a
              className="menu-item"
              href={repository}
              target="_blank"
              rel="noopener noreferrer"
            >
              Repository
              <span className="note">
                <OutIcon />
              </span>
            </a>
          ) : null}
          {commit?.href ? (
            <a
              className="menu-item"
              href={commit.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              Commit
              <code className="note">{commit.short}</code>
            </a>
          ) : null}
          {date ? (
            <p className="menu-item" data-still="">
              Built
              <span className="note">{date}</span>
            </p>
          ) : null}
          <hr className="menu-line" />
          {SITE_LINKS.map(({ label, href }) => (
            <a
              key={label}
              className="menu-item"
              href={href}
              target="_blank"
              rel="noopener"
            >
              {label}
              <span className="note">
                <OutIcon />
              </span>
            </a>
          ))}
          <hr className="menu-line" />
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              close();
              copy(window.location.href, "Link copied");
            }}
          >
            Copy a link to this window
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              close();
              setOverlay("shortcuts");
            }}
          >
            Keyboard shortcuts
            <kbd>?</kbd>
          </button>
        </>
      )}
    </Popover>
  );
}
