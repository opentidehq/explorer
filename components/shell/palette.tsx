"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/shell/dialog";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { paletteSections } from "@/lib/explorer/palette";

/** ⌘K: open any object or technique by name, or search the whole library. */
export function Palette() {
  const catalog = useCatalog();
  const { navigate, setOverlay } = useExplorerActions();
  const [input, setInput] = useState("");
  const [active, setActive] = useState(0);
  const text = useDeferredValue(input);
  const list = useRef<HTMLDivElement>(null);

  const sections = useMemo(
    () => paletteSections(catalog, text),
    [catalog, text],
  );
  const entries = sections.flatMap((section) => section.entries);
  const at = Math.min(active, entries.length - 1);

  useEffect(() => {
    list.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const move = (by: number) => {
    if (entries.length) {
      setActive((Math.max(at, 0) + by + entries.length) % entries.length);
    }
  };

  let index = -1;
  return (
    <Dialog
      label="Search the library"
      className="pal"
      onClose={() => setOverlay(null)}
    >
      <input
        // The dialog was opened to type in.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        type="text"
        role="combobox"
        aria-label="Search the library"
        aria-expanded={entries.length > 0}
        aria-controls="palette-list"
        aria-activedescendant={at >= 0 ? `palette-${at}` : undefined}
        placeholder="A threat, a rule, a technique, an actor"
        autoComplete="off"
        spellCheck={false}
        value={input}
        onChange={(event) => {
          setInput(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") move(1);
          else if (event.key === "ArrowUp") move(-1);
          else if (event.key === "Enter") {
            // Typed and entered before the list caught up: ask again for what is typed.
            const fresh =
              text === input
                ? entries
                : paletteSections(catalog, input).flatMap((s) => s.entries);
            const entry = fresh[text === input ? at : 0];
            if (entry) navigate(entry.to);
          } else return;
          event.preventDefault();
        }}
      />
      <div className="pal-list" id="palette-list" role="listbox" ref={list}>
        {sections.map((section) => (
          <div key={section.title} role="group" aria-label={section.title}>
            <p className="pal-head" aria-hidden="true">
              {section.title}
            </p>
            {section.entries.map((entry) => {
              index += 1;
              const own = index;
              return (
                <RouteLink
                  key={entry.key}
                  id={`palette-${own}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={own === at}
                  {...entry.to}
                  onPointerMove={() => setActive(own)}
                >
                  <b>{entry.label}</b>
                  <span>{entry.note}</span>
                </RouteLink>
              );
            })}
          </div>
        ))}
        {entries.length ? null : (
          <p className="pal-none" role="status">
            Nothing in this library matches “{text.trim()}”.
          </p>
        )}
      </div>
      <p className="pal-foot" aria-hidden="true">
        <span>↑ ↓ to move</span>
        <span>Enter to open</span>
        <span>Esc to close</span>
      </p>
    </Dialog>
  );
}
