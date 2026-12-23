"use client";

import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DetectionMark } from "@/components/detection-mark";
import { Dialog } from "@/components/shell/dialog";
import {
  RouteLink,
  useCatalog,
  useCopy,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { FilterIcon, NextIcon, SearchIcon } from "@/components/shell/icons";
import { NARROW, useMedia } from "@/components/shell/use-media";
import {
  paletteSections,
  type PaletteCommand,
  type PaletteEntry,
} from "@/lib/explorer/palette";

function Lead({ lead }: Pick<PaletteEntry, "lead">) {
  if (typeof lead === "object") return <DetectionMark state={lead.mark} />;
  const Icon = { go: NextIcon, filter: FilterIcon, search: SearchIcon }[lead];
  return (
    <span className="pal-lead">
      <Icon />
    </span>
  );
}

/** One entry: a link where it leads somewhere, a button where it does something. */
function Option({
  entry: { to, label, note, lead },
  selected,
  onRun,
  ...props
}: {
  entry: PaletteEntry;
  selected: boolean;
  onRun: (command: PaletteCommand) => void;
  id: string;
  onPointerMove: () => void;
}) {
  const content: ReactNode = (
    <>
      <Lead lead={lead} />
      <span className="cut">{label}</span>
      <span className="note">{note}</span>
    </>
  );
  return typeof to === "string" ? (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={() => onRun(to)}
      {...props}
    >
      {content}
    </button>
  ) : (
    <RouteLink
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      {...to}
      {...props}
    >
      {content}
    </RouteLink>
  );
}

/** ⌘K: from anywhere to any object, technique, filter or view, by a few letters of its name. */
export function Palette() {
  const catalog = useCatalog();
  const recent = useExplorer((s) => s.recent);
  const opened = useExplorer(({ route: { open } }) =>
    open?.kind === "object" ? open.id : null,
  );
  const covers = useMedia(NARROW);
  const about = useMemo(
    () => (opened === null ? null : { id: opened, covers }),
    [opened, covers],
  );
  const { navigate, setOverlay } = useExplorerActions();
  const copy = useCopy();
  const [input, setInput] = useState("");
  const [active, setActive] = useState(0);
  const text = useDeferredValue(input);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const sections = useMemo(
    () => paletteSections(catalog, text, recent, about),
    [catalog, text, recent, about],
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
  const run = (command: PaletteCommand) => {
    if (command === "shortcuts") return setOverlay("shortcuts");
    setOverlay(null);
    copy(window.location.href, "Link copied");
  };
  const take = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    if (typeof entry.to === "string") run(entry.to);
    else navigate(entry.to);
  };

  return (
    <Dialog
      label="Go to anything"
      className="pal"
      onClose={() => setOverlay(null)}
    >
      <div className="pal-box">
        <SearchIcon />
        <input
          // The dialog was opened to type in.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          type="text"
          role="combobox"
          aria-label="Go to anything"
          aria-expanded={entries.length > 0}
          aria-controls={id}
          aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined}
          placeholder="A threat, a rule, a technique, an actor, a view"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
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
                  : paletteSections(catalog, input, recent, about).flatMap(
                      (s) => s.entries,
                    );
              take(fresh[text === input ? at : 0]);
            } else return;
            event.preventDefault();
          }}
        />
        <button
          type="button"
          className="btn ghost pal-close"
          onClick={() => setOverlay(null)}
        >
          Close
        </button>
      </div>
      <div className="pal-list" id={id} role="listbox" ref={list}>
        {sections.map(({ title, entries: own }) => {
          const before = entries.indexOf(own[0]!);
          return (
            <div key={title} role="group" aria-label={title}>
              <p className="menu-head" aria-hidden="true">
                {title}
              </p>
              {own.map((entry, i) => (
                <Option
                  key={entry.key}
                  entry={entry}
                  id={`${id}-${before + i}`}
                  selected={before + i === at}
                  onPointerMove={() => setActive(before + i)}
                  onRun={run}
                />
              ))}
            </div>
          );
        })}
        {entries.length ? null : (
          <p className="pal-none" role="status">
            Nothing in this library matches “{text.trim()}”.
          </p>
        )}
      </div>
      <p className="pal-foot" aria-hidden="true">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> move
        </span>
        <span>
          <kbd>Enter</kbd> open
        </span>
        <span>
          <kbd>Esc</kbd> close
        </span>
      </p>
    </Dialog>
  );
}
