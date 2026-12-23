"use client";

import { useMemo, useState } from "react";
import { LEVEL_LABELS } from "@/components/library/columns";
import { PlatformLogo } from "@/components/platform-logo";
import {
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import {
  CheckIcon,
  CloseIcon,
  DownIcon,
  FilterIcon,
  NextIcon,
  PreviousIcon,
} from "@/components/shell/icons";
import { Popover } from "@/components/shell/popover";
import {
  facetValues,
  type FacetField,
  type FacetValue,
} from "@/lib/explorer/library";
import type { LibraryView } from "@/lib/explorer/route";
import { platformLabel } from "@/lib/opentide/platforms";
import { clausesOf, toggleClause, withoutField } from "@/lib/search/filters";
import { foldText } from "@/lib/search/text";
import {
  valuesForField,
  type TokenVocabulary,
} from "@/lib/search/token-catalog";

/** Fewer values are read faster than they are searched. */
const TYPEAHEAD_FROM = 10;
/** More than anyone reads: past this, a letter or two finds the value. */
const SHOWN = 150;

/** The menus of each list, the ones that say most about its objects first. */
export const FILTERS: Record<LibraryView["show"], readonly FacetField[]> = {
  threat: ["stage", "technique", "actor", "surface", "platform", "criticality"],
  objective: [
    "stage",
    "technique",
    "actor",
    "surface",
    "platform",
    "criticality",
  ],
  signal: ["stage", "technique", "actor", "surface", "platform", "criticality"],
  rule: ["platform", "status", "stage", "technique", "actor", "criticality"],
  all: ["stage", "technique", "actor", "surface", "platform", "criticality"],
};

const LABELS: Record<FacetField, string> = {
  detection: "Detection",
  stage: "Kill chain",
  technique: "Technique",
  tactic: "Tactic",
  actor: "Actor",
  surface: "Surface",
  platform: "Platform",
  criticality: "Criticality",
  status: "Status",
};

function filterLabel(field: FacetField, show: LibraryView["show"]): string {
  return field === "criticality" ? LEVEL_LABELS[show] : LABELS[field];
}

/** Whether two spellings are one value: a clause may be typed in any case. */
function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** A clause's value as the library writes it, short enough for a button. */
function shortValue(
  field: FacetField,
  typed: string,
  vocab: TokenVocabulary,
): string {
  if (field === "platform") return platformLabel(typed);
  const known = valuesForField(field, vocab).find(({ value }) =>
    same(value, typed),
  );
  const value = known?.value ?? typed;
  return field === "surface" ? value.split("::").at(-1)! : value;
}

/**
 * The values of one field with how many objects each would leave. Several can be on: they
 * widen the filter. The menu writes the search's clauses, so the search box says the same.
 */
function ValueList({
  view,
  field,
  onQuery,
}: {
  view: LibraryView;
  field: FacetField;
  onQuery: (query: string) => void;
}) {
  const catalog = useCatalog();
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const { query, show } = view;
  const clauses = clausesOf(query, field);

  // The clauses of the field itself do not narrow its menu, so it stands still while it is used.
  const others = withoutField(query, field);
  const values = useMemo(
    () => facetValues(catalog, { query: others, show }, field),
    [catalog, others, show, field],
  );
  /** Values that are on and match nothing here, so that they can be turned off. */
  const stray = clauses
    .filter(({ value }) => !values.some((known) => same(known.value, value)))
    .map(({ value }) => ({
      value,
      label: value,
      title: value,
      count: 0,
      depth: 0,
    }));
  const word = foldText(text.trim());
  const matching = [...stray, ...values].filter(
    ({ label, value }) => !word || foldText(`${label} ${value}`).includes(word),
  );
  const shown = matching.slice(0, SHOWN);
  const at = Math.min(active, shown.length - 1);

  const toggle = ({ value }: FacetValue, exclude: boolean) => {
    const on = clauses.find((clause) => same(clause.value, value));
    onQuery(
      toggleClause(query, field, value, on?.op ?? (exclude ? "!=" : ":")),
    );
  };
  const id = (i: number) => `filter-${field}-${i}`;
  const move = (to: number) => {
    setActive(to);
    document.getElementById(id(to))?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div
      // The arrows and Enter work from the box and from the list alike.
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        const last = shown.length - 1;
        if (event.key === "ArrowDown") move(at >= last ? 0 : at + 1);
        else if (event.key === "ArrowUp") move(at <= 0 ? last : at - 1);
        else if (event.key === "Enter") {
          const value = shown[at];
          if (value) toggle(value, event.altKey);
        } else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {values.length + stray.length >= TYPEAHEAD_FROM ? (
        <input
          className="input lib-typeahead"
          data-autofocus=""
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`filter-${field}`}
          aria-activedescendant={at >= 0 ? id(at) : undefined}
          aria-label={`Find in ${filterLabel(field, show).toLowerCase()}`}
          placeholder="Type to find"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
          }}
        />
      ) : null}
      <div
        id={`filter-${field}`}
        role="listbox"
        aria-multiselectable="true"
        aria-label={filterLabel(field, show)}
        aria-activedescendant={at >= 0 ? id(at) : undefined}
        tabIndex={0}
        className="lib-values"
        data-autofocus=""
      >
        {shown.map((value, i) => {
          const clause = clauses.find((c) => same(c.value, value.value));
          return (
            // The list box above handles the keyboard for all of its options.
            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              key={value.value}
              id={id(i)}
              role="option"
              aria-selected={clause !== undefined}
              tabIndex={-1}
              title={value.title}
              className="menu-item lib-value"
              data-active={i === at ? "" : undefined}
              data-op={clause?.op}
              style={{ paddingLeft: 10 + (word ? 0 : value.depth * 16) }}
              onPointerMove={() => setActive(i)}
              onClick={(event) => toggle(value, event.altKey)}
            >
              <span className="lib-check">
                {clause ? (
                  clause.op === "!=" ? (
                    <CloseIcon size={14} />
                  ) : (
                    <CheckIcon />
                  )
                ) : null}
              </span>
              {field === "platform" ? (
                <PlatformLogo platform={value.value} size={16} decorative />
              ) : null}
              <span className="cut">
                {word && field === "surface" ? value.title : value.label}
              </span>
              {clause?.op === "!=" ? (
                <span className="vh">, left out</span>
              ) : null}{" "}
              <span className="n">{value.count}</span>
            </div>
          );
        })}
        {shown.length ? null : (
          <p className="menu-head">
            {word ? `Nothing here matches “${text.trim()}”.` : "Nothing here."}
          </p>
        )}
        {matching.length > SHOWN ? (
          <p className="menu-head">
            {matching.length - SHOWN} more. Type to find them.
          </p>
        ) : null}
      </div>
      <p className="menu-head lib-hint">Alt+click leaves a value out</p>
    </div>
  );
}

/** Writes the search: the first change of an open menu is a step Back can undo, the rest join it. */
function useQueryWriter(view: LibraryView) {
  const { navigate } = useExplorerActions();
  const [written, setWritten] = useState(false);
  return (query: string) => {
    navigate({ view: { ...view, query } }, { replace: written });
    setWritten(true);
  };
}

function Values(props: { view: LibraryView; field: FacetField }) {
  return <ValueList {...props} onQuery={useQueryWriter(props.view)} />;
}

/** One field: a menu, and once it filters, what it filters by and a way to drop it. */
export function FilterMenu({
  view,
  field,
}: {
  view: LibraryView;
  field: FacetField;
}) {
  const { tokens } = useCatalog();
  const { navigate } = useExplorerActions();
  const { query, show } = view;
  const clauses = clausesOf(query, field);
  const label = filterLabel(field, show);
  const [first] = clauses;
  const on = first !== undefined;
  const says = on
    ? `${first.op === "!=" ? "not " : ""}${shortValue(field, first.value, tokens)}${
        clauses.length > 1 ? ` +${clauses.length - 1}` : ""
      }`
    : null;
  return (
    <span className="lib-filter" data-on={on ? "" : undefined}>
      <Popover
        button={
          <>
            {label} {says ? <b className="cut">{says}</b> : <DownIcon />}
          </>
        }
        label={`Filter by ${label.toLowerCase()}`}
        className="lib-menu"
      >
        {() => <Values view={view} field={field} />}
      </Popover>
      {on ? (
        <button
          type="button"
          className="lib-drop"
          aria-label={`Remove the ${label.toLowerCase()} filter`}
          onClick={() =>
            navigate({ view: { ...view, query: withoutField(query, field) } })
          }
        >
          <CloseIcon size={14} />
        </button>
      ) : null}
    </span>
  );
}

function FieldThenValues({ view }: { view: LibraryView }) {
  const [field, setField] = useState<FacetField | null>(null);
  const fields = FILTERS[view.show];
  if (field) {
    return (
      <>
        <button
          type="button"
          className="menu-item lib-back"
          onClick={() => setField(null)}
        >
          <PreviousIcon />
          {filterLabel(field, view.show)}
        </button>
        <Values view={view} field={field} />
      </>
    );
  }
  return fields.map((name) => (
    <button
      key={name}
      type="button"
      className="menu-item"
      onClick={() => setField(name)}
    >
      {filterLabel(name, view.show)}
      <span className="note">
        <NextIcon />
      </span>
    </button>
  ));
}

/** Every field behind one button, where there is no room for a button each. */
export function AllFilters({ view }: { view: LibraryView }) {
  return (
    <Popover
      button={
        <>
          <FilterIcon />
          Filter
        </>
      }
      label="Filter the list"
      className="lib-menu"
    >
      {() => <FieldThenValues view={view} />}
    </Popover>
  );
}
