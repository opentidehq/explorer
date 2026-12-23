"use client";

import { useMemo, useState, type ReactNode } from "react";
import { DetectionMark } from "@/components/detection-mark";
import { nameOf } from "@/components/graph/link-note";
import { useCatalog } from "@/components/shell/explorer-state";
import { Popover } from "@/components/shell/popover";
import { detectionOf } from "@/lib/explorer/detection";
import { foldText } from "@/lib/search/text";

/** More than anyone reads: past this, a letter or two finds the threat. */
const SHOWN = 80;

function List({
  ids,
  chosen,
  onPick,
}: {
  ids: readonly string[];
  chosen: string | null;
  onPick: (id: string) => void;
}) {
  const catalog = useCatalog();
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const found = useMemo(() => {
    const words = foldText(text.trim()).split(/\s+/);
    return ids
      .map((id) => ({ id, name: nameOf(catalog, id) }))
      .filter(({ name }) => {
        const hay = foldText(name);
        return words.every((word) => hay.includes(word));
      })
      .toSorted((a, b) => a.name.localeCompare(b.name));
  }, [catalog, ids, text]);
  const shown = found.slice(0, SHOWN);
  const at = Math.min(active, shown.length - 1);
  const move = (to: number) => {
    setActive(to);
    document.getElementById(`pick-${to}`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <>
      <input
        className="input lib-typeahead"
        data-autofocus=""
        type="text"
        role="combobox"
        aria-label="Find a threat"
        aria-expanded="true"
        aria-controls="pick"
        aria-activedescendant={at >= 0 ? `pick-${at}` : undefined}
        placeholder="Type to find a threat"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const last = shown.length - 1;
          if (event.key === "ArrowDown") move(at >= last ? 0 : at + 1);
          else if (event.key === "ArrowUp") move(at <= 0 ? last : at - 1);
          else if (event.key === "Enter") {
            const row = shown[at];
            if (row) onPick(row.id);
          } else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
      <div id="pick" role="listbox" aria-label="Threats" className="lib-values">
        {shown.map(({ id, name }, i) => (
          // The box above holds the focus and takes the keys.
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
          <div
            key={id}
            id={`pick-${i}`}
            role="option"
            aria-selected={id === chosen}
            tabIndex={-1}
            className="menu-item"
            data-active={i === at ? "" : undefined}
            onPointerMove={() => setActive(i)}
            onClick={() => onPick(id)}
          >
            <DetectionMark state={detectionOf(catalog.graph, id)} decorative />
            <span className="cut">{name}</span>
          </div>
        ))}
        {shown.length ? null : (
          <p className="menu-head">No threat on a path is called that.</p>
        )}
        {found.length > SHOWN ? (
          <p className="menu-head">
            {found.length - SHOWN} more. Type to find them.
          </p>
        ) : null}
      </div>
    </>
  );
}

/** A threat to choose among those that an attack leads to or from. */
export function ThreatPicker({
  label,
  button,
  ids,
  chosen,
  onPick,
}: {
  /** What it is chosen for: `Paths through`. */
  label: string;
  button: ReactNode;
  ids: readonly string[];
  chosen: string | null;
  onPick: (id: string) => void;
}) {
  return (
    <Popover
      button={button}
      buttonClass="btn gr-pick"
      buttonLabel={label}
      label={label}
      className="lib-menu gr-picker"
    >
      {(close) => (
        <List
          ids={ids}
          chosen={chosen}
          onPick={(id) => {
            onPick(id);
            close();
          }}
        />
      )}
    </Popover>
  );
}
