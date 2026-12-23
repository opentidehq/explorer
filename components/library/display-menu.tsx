"use client";

import { LEVEL_LABELS } from "@/components/library/columns";
import { useExplorerActions } from "@/components/shell/explorer-state";
import {
  CheckIcon,
  DisplayIcon,
  DownIcon,
  UpIcon,
} from "@/components/shell/icons";
import { Popover } from "@/components/shell/popover";
import { FIRST_DESCENDING } from "@/lib/explorer/library";
import {
  GROUPS,
  SORTS,
  type Group,
  type LibraryView,
  type SortKey,
} from "@/lib/explorer/route";
import {
  parseFilterTokens,
  withReach,
  type RelationMode,
} from "@/lib/search/filters";

const GROUP_LABELS: Record<Group, string> = {
  stage: "Kill chain",
  tactic: "ATT&CK tactic",
  objective: "Objective",
  detection: "Detection",
  criticality: "Criticality",
  surface: "Surface",
  changed: "Month changed",
  type: "Type",
  none: "No headings",
};

const REACHES: ReadonlyArray<[RelationMode, string]> = [
  ["match-only", "Matches only"],
  ["include-neighbors", "And what they link to"],
  ["include-chain", "And their detection chains"],
];

export function sortLabel(key: SortKey, show: LibraryView["show"]): string {
  switch (key) {
    case "best":
      return "Closest match";
    case "name":
      return "Name";
    case "detection":
      return "Detection";
    case "criticality":
      return LEVEL_LABELS[show];
    case "changed":
      return "Last change";
  }
}

function Choice({
  on,
  label,
  mark,
  onPick,
}: {
  on: boolean;
  label: string;
  mark?: React.ReactNode;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={on}
      data-autofocus={on ? "" : undefined}
      className="menu-item"
      onClick={onPick}
    >
      <span className="lib-check">{on ? <CheckIcon /> : null}</span>
      {label}
      {on && mark ? <span className="note">{mark}</span> : null}
    </button>
  );
}

/** How the list is grouped and ordered, and how far a search reaches. */
export function DisplayMenu({ view }: { view: LibraryView }) {
  const { navigate } = useExplorerActions();
  const { group, sort, show, query } = view;
  const filters = parseFilterTokens(query);
  const change = (next: Partial<LibraryView>) =>
    navigate({ view: { ...view, ...next } }, { replace: true });
  return (
    <Popover
      button={
        <>
          <DisplayIcon />
          <span className="lib-says">Display</span>
        </>
      }
      buttonLabel="Display"
      label="Display"
      className="lib-display"
    >
      {() => (
        <div role="menu" aria-label="Display">
          <div role="group" aria-label="Group by">
            <p className="menu-head">Group by</p>
            {GROUPS.filter((key) => key !== "type" || show === "all").map(
              (key) => (
                <Choice
                  key={key}
                  on={key === group}
                  label={
                    key === "criticality"
                      ? LEVEL_LABELS[show]
                      : GROUP_LABELS[key]
                  }
                  onPick={() =>
                    change({
                      group: key,
                      // The closest matches stand in one list: headings need another order.
                      ...(filters.query && sort.key === "best"
                        ? { sort: { key: "name", descending: false } }
                        : {}),
                    })
                  }
                />
              ),
            )}
          </div>
          <hr className="menu-line" />
          <div role="group" aria-label="Order by">
            <p className="menu-head">Order by</p>
            {SORTS.filter((key) => key !== "best" || filters.query).map(
              (key) => {
                const on =
                  key === sort.key ||
                  // Without words to match, `best` is the order by name.
                  (key === "name" && sort.key === "best" && !filters.query);
                return (
                  <Choice
                    key={key}
                    on={on}
                    label={sortLabel(key, show)}
                    mark={
                      key === "best" ? null : sort.descending ? (
                        <DownIcon />
                      ) : (
                        <UpIcon />
                      )
                    }
                    onPick={() =>
                      change({
                        sort: {
                          key,
                          descending:
                            on && key !== "best"
                              ? !sort.descending
                              : FIRST_DESCENDING[key],
                        },
                      })
                    }
                  />
                );
              },
            )}
          </div>
          <hr className="menu-line" />
          <div role="group" aria-label="Show for a search">
            <p className="menu-head">Show for a search</p>
            {REACHES.map(([mode, label]) => (
              <Choice
                key={mode}
                on={mode === filters.relationMode}
                label={label}
                onPick={() => change({ query: withReach(query, mode) })}
              />
            ))}
          </div>
        </div>
      )}
    </Popover>
  );
}
