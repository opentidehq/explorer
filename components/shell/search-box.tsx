"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PlatformLogo } from "@/components/platform-logo";
import {
  useCatalog,
  useExplorer,
  useExplorerActions,
  useExplorerStore,
} from "@/components/shell/explorer-state";
import { CloseIcon, SearchIcon } from "@/components/shell/icons";
import { useModKey } from "@/components/shell/use-mod-key";
import { libraryResult } from "@/lib/explorer/library";
import type { LibraryView } from "@/lib/explorer/route";
import {
  applySuggestion,
  enterTakes,
  getTokenSuggestions,
  type TokenSuggestion,
} from "@/lib/search/token-autocomplete";
import { searchField } from "@/lib/search/tokens";

const SUGGESTIONS = 10;

/** The list of the library's objects, which arrows walk. */
function focusList() {
  document.querySelector<HTMLElement>("[data-walk]")?.focus();
}

function SuggestionRow({
  suggestion: { kind, label, description, field, insert },
  context,
}: {
  suggestion: TokenSuggestion;
  /** The field whose value is being typed. */
  context: string | null;
}) {
  const of =
    field ?? (kind === "value" && context ? searchField(context) : null);
  const value = insert.slice(insert.indexOf(":") + 1).replaceAll('"', "");
  return (
    <>
      {kind === "field" ? <code>{label}:</code> : null}
      {kind === "clause" ? <code>{field}:</code> : null}
      {of === "platform" ? (
        <PlatformLogo platform={value} size={16} decorative />
      ) : null}
      {kind === "field" ? null : (
        <b className="cut">{of === "surface" ? value : label}</b>
      )}
      {description ? (
        <span className="find-says cut">{description}</span>
      ) : null}
    </>
  );
}

/**
 * The library's search: words and `field:value` clauses, the same ones its menus write. The
 * list follows every key; a word that names a value (`azure`, `cozy bear`) is offered as the
 * filter it could be.
 */
function LibrarySearch({ view }: { view: LibraryView }) {
  const catalog = useCatalog();
  const store = useExplorerStore();
  const { navigate, openObject } = useExplorerActions();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(view.query);
  const [seen, setSeen] = useState(view.query);
  const [caret, setCaret] = useState(view.query.length);
  /** The suggestions are looked at: by typing, or by asking for them with an arrow. */
  const [asking, setAsking] = useState(false);
  const [picked, setPicked] = useState(-1);

  // A menu, a link or Back changed the search.
  if (seen !== view.query) {
    setSeen(view.query);
    if (text.trim() !== view.query.trim()) {
      setText(view.query);
      setCaret(view.query.length);
      setAsking(false);
    }
  }

  // A suggestion leaves the caret after what it wrote.
  const caretTo = useRef<number | null>(null);
  useEffect(() => {
    if (caretTo.current === null) return;
    input.current?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  });

  const { context, suggestions } = useMemo(
    () => getTokenSuggestions(text, caret, catalog.tokens, SUGGESTIONS),
    [text, caret, catalog],
  );
  // Between two words nothing is being typed that could be finished.
  const useful =
    text === "" || context.partial !== "" || context.phase === "after_operator";
  const open = asking && useful && suggestions.length > 0;
  const at = Math.min(picked, suggestions.length - 1);

  // The first change of a visit to the box is a step that Back undoes; the rest join it.
  const written = useRef(false);
  const write = (next: string, to: number) => {
    setText(next);
    setSeen(next);
    setCaret(to);
    setAsking(true);
    setPicked(-1);
    const { route } = store.get();
    if (route.view.page !== "library") return;
    navigate(
      { view: { ...route.view, query: next } },
      { replace: written.current },
    );
    written.current = true;
  };
  const take = (suggestion: TokenSuggestion) => {
    const { next, cursor } = applySuggestion(
      text,
      context,
      // A field is only the start of a clause: its values come next.
      suggestion.kind === "field"
        ? { ...suggestion, insert: `${suggestion.insert}:` }
        : suggestion,
    );
    caretTo.current = cursor;
    write(next, cursor);
    input.current?.focus();
  };
  /** Into the list, on its first row: the closest match for words. */
  const goToResults = () => {
    const { route } = store.get();
    if (route.view.page !== "library") return;
    setAsking(false);
    const first = libraryResult(catalog, route.view).groups[0]?.rows[0];
    focusList();
    if (first) openObject(first.summary.uuid);
  };

  return (
    // Leaving the box and its list closes the list; neither is a control of its own.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      className="find"
      role="search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setAsking(false);
          written.current = false;
        }
      }}
    >
      <SearchIcon />
      <input
        ref={input}
        data-search=""
        type="text"
        role="combobox"
        aria-label="Search and filter the library"
        aria-keyshortcuts="/"
        aria-expanded={open}
        aria-controls="search-suggestions"
        aria-autocomplete="list"
        aria-activedescendant={open && at >= 0 ? `suggestion-${at}` : undefined}
        placeholder="Search, or filter with stage: actor: technique:"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        value={text}
        onChange={(event) => {
          const { value, selectionStart } = event.target;
          write(value, selectionStart ?? value.length);
        }}
        onSelect={(event) => {
          setCaret(event.currentTarget.selectionStart ?? text.length);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const { key } = event;
          if (key === "ArrowDown") {
            if (open) setPicked(at + 1 >= suggestions.length ? 0 : at + 1);
            else if (text.trim()) goToResults();
            else setAsking(true);
          } else if (key === "ArrowUp" && open) {
            setPicked(at <= 0 ? suggestions.length - 1 : at - 1);
          } else if (key === "Enter") {
            const best = suggestions[Math.max(at, 0)];
            if (open && best && enterTakes(best, at >= 0)) take(best);
            else goToResults();
          } else if (key === "Tab" && open && !event.shiftKey) {
            take(suggestions[Math.max(at, 0)]!);
          } else if (key === "Escape") {
            if (open) setAsking(false);
            else focusList();
          } else return;
          event.preventDefault();
        }}
      />
      {text ? (
        <button
          type="button"
          className="find-clear"
          aria-label="Clear the search"
          onClick={() => {
            write("", 0);
            setAsking(false);
            input.current?.focus();
          }}
        >
          <CloseIcon size={16} />
        </button>
      ) : (
        <kbd aria-hidden="true">/</kbd>
      )}
      {open ? (
        <div
          className="menu find-menu"
          id="search-suggestions"
          role="listbox"
          aria-label="Suggestions"
        >
          {suggestions.map((suggestion, i) => (
            // The box above holds the focus and takes the keys.
            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              key={`${suggestion.kind}:${suggestion.insert}`}
              id={`suggestion-${i}`}
              role="option"
              aria-selected={i === at}
              tabIndex={-1}
              className="menu-item"
              data-active={i === at ? "" : undefined}
              // Keeps the focus in the box.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => take(suggestion)}
            >
              <SuggestionRow suggestion={suggestion} context={context.field} />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Beside the other views the box jumps: the palette opens where it stands. */
function Jump() {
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

export function SearchBox() {
  const view = useExplorer((s) => s.route.view);
  return view.page === "library" ? <LibrarySearch view={view} /> : <Jump />;
}
