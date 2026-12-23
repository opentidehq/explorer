"use client";

import { DetectionMark } from "@/components/detection-mark";
import { DisplayMenu } from "@/components/library/display-menu";
import {
  AllFilters,
  FilterMenu,
  FILTERS,
} from "@/components/library/filter-menu";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { GraphIcon, ListIcon, MapIcon } from "@/components/shell/icons";
import { Tabs } from "@/components/ui/tabs";
import { DETECTIONS, type Detection } from "@/lib/explorer/detection";
import {
  DETECTION_HEADINGS,
  facetValues,
  type LibraryResult,
} from "@/lib/explorer/library";
import {
  foundInGraph,
  type Layout,
  type LibraryView,
} from "@/lib/explorer/route";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import { OBJECT_TYPES } from "@/lib/opentide/types";
import { clausesOf, toggleClause } from "@/lib/search/filters";

const TABS = [...OBJECT_TYPES, "all"] as const;

export function tabLabel(show: LibraryView["show"]): string {
  if (show === "all") return "All";
  const plural = TYPE_PLURALS[show];
  return plural.charAt(0).toUpperCase() + plural.slice(1);
}

const HINTS: Record<Detection, string> = {
  none: "No objective covers these",
  objective: "An objective covers these, no rule yet",
  rule: "A rule looks for these",
};

/**
 * What is detected and what is not: the marks of the list with their meaning and their
 * counts, and the filter most used, one click each.
 */
function DetectionFilter({ view }: { view: LibraryView }) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const counts = new Map(
    facetValues(catalog, view, "detection").map(({ value, count }) => [
      value,
      count,
    ]),
  );
  const on = clausesOf(view.query, "detection");
  // An objective or a signal is at least an objective: a count of nothing says nothing there.
  const shown = DETECTIONS.filter(
    (state) =>
      counts.has(state) ||
      on.some(({ value }) => value.toLowerCase() === state) ||
      view.show === "threat",
  );
  return (
    <div className="lib-detection" role="group" aria-label="Detection">
      {shown.map((state) => {
        const pressed = on.some(
          ({ value, op }) => op === ":" && value.toLowerCase() === state,
        );
        const count = counts.get(state) ?? 0;
        return (
          <button
            key={state}
            type="button"
            className="btn ghost"
            aria-pressed={pressed}
            title={HINTS[state]}
            onClick={() =>
              navigate({
                view: {
                  ...view,
                  query: toggleClause(view.query, "detection", state),
                },
              })
            }
          >
            <DetectionMark state={state} decorative />
            <span className="lib-says">{DETECTION_HEADINGS[state]}</span>{" "}
            <span className="n">{count.toLocaleString("en")}</span>
          </button>
        );
      })}
    </div>
  );
}

const LAYOUTS: ReadonlyArray<[Layout, string, () => React.ReactNode]> = [
  ["list", "List", ListIcon],
  ["map", "Map", MapIcon],
];

export function LibraryToolbar({
  view,
  counts,
}: {
  view: LibraryView;
  counts: LibraryResult["counts"];
}) {
  const { navigate } = useExplorerActions();
  return (
    <div className="toolbar" role="group" aria-label="What the list shows">
      <div className="toolbar-row">
        <Tabs label="Types">
          {TABS.map((show) => (
            <RouteLink
              key={show}
              view={{ ...view, show }}
              aria-current={show === view.show ? "true" : undefined}
            >
              {tabLabel(show)}
              <span className="n">{counts[show].toLocaleString("en")}</span>
            </RouteLink>
          ))}
        </Tabs>
        <span className="spacer" />
        <div className="seg" role="group" aria-label="Layout">
          {LAYOUTS.map(([layout, label, Icon]) => (
            <button
              key={layout}
              type="button"
              aria-pressed={layout === view.layout}
              title={`${label} (M switches)`}
              onClick={() => navigate({ view: { ...view, layout } })}
            >
              <Icon />
              <span className="lib-says">{label}</span>
            </button>
          ))}
        </div>
        <DisplayMenu view={view} />
      </div>
      <div className="toolbar-row lib-filters">
        {view.show === "rule" ? null : <DetectionFilter view={view} />}
        <span className="lib-one">
          <AllFilters view={view} />
        </span>
        {FILTERS[view.show].map((field) => (
          <FilterMenu key={field} view={view} field={field} />
        ))}
        <span className="spacer" />
        {view.query.trim() ? (
          <>
            <RouteLink
              className="btn ghost"
              view={foundInGraph(view)}
              title="Show what is found in the graph (G)"
            >
              <GraphIcon />
              <span className="lib-says">In the graph</span>
            </RouteLink>
            <button
              type="button"
              className="btn ghost"
              onClick={() => navigate({ view: { ...view, query: "" } })}
            >
              Clear
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
