"use client";

import { nameOf } from "@/lib/explorer/catalog";
import { Legend } from "@/components/graph/legend";
import { ThreatPicker } from "@/components/graph/threat-picker";
import {
  ObjectLink,
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import {
  CloseIcon,
  DownIcon,
  ListIcon,
  SwapIcon,
} from "@/components/shell/icons";
import { Tabs } from "@/components/ui/tabs";
import { FilterBox, Segments } from "@/components/ui/segments";
import {
  graphView,
  GRAPH_GROUPS,
  type GraphGroup,
  type GraphKind,
  type GraphMode,
  type GraphView,
} from "@/lib/explorer/route";
import type { AttackOrder } from "@/lib/graph/attack-order";

const MODES: ReadonlyArray<{ value: GraphMode; label: string }> = [
  { value: "overview", label: "Overview" },
  { value: "around", label: "Neighbours" },
  { value: "paths", label: "Paths" },
];

const GROUP_LABELS: Record<GraphGroup, string> = {
  tactic: "Tactic",
  surface: "Surface",
  stage: "Kill chain",
  criticality: "Criticality",
  links: "Links",
};

const STEPS = 4;

/** The way walked so far, the last steps of it: any of them leads back there. */
function Trail({ trail }: { trail: readonly string[] }) {
  const catalog = useCatalog();
  if (trail.length < 2) return null;
  const shown = trail.slice(-STEPS);
  return (
    <nav className="gr-trail" aria-label="Where you came from">
      <ol>
        {trail.length > STEPS ? <li aria-hidden="true">…</li> : null}
        {shown.map((id, i) => (
          <li key={id}>
            {i === shown.length - 1 ? (
              <b aria-current="true" className="cut">
                {nameOf(catalog, id)}
              </b>
            ) : (
              <ObjectLink id={id} className="cut" title={nameOf(catalog, id)}>
                {nameOf(catalog, id)}
              </ObjectLink>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Through which threat, or from which to which. */
function Ends({
  view,
  at,
  to,
  order,
}: {
  view: GraphView;
  at: string | null;
  to: string | null;
  order: AttackOrder;
}) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const go = (change: Partial<GraphView>) =>
    navigate({ view: { ...view, nodes: [], ...change } });
  const button = (id: string | null, none: string) => (
    <>
      <span className="cut">{id ? nameOf(catalog, id) : none}</span>
      <DownIcon />
    </>
  );
  return (
    <div className="gr-ends-of" role="group" aria-label="Which paths">
      <span className="mut">{to ? "From" : "Through"}</span>
      <ThreatPicker
        label={`Paths ${to ? "from" : "through"}: ${at ? nameOf(catalog, at) : "choose a threat"}`}
        button={button(at, "Choose a threat")}
        ids={order.ids}
        chosen={at}
        onPick={(id) => go({ at: id, ...(id === to ? { to: null } : {}) })}
      />
      {at ? (
        <>
          {to ? (
            <button
              type="button"
              className="icon"
              aria-label="Swap the two"
              title="Swap the two"
              onClick={() => go({ at: to, to: at })}
            >
              <SwapIcon />
            </button>
          ) : null}
          <span className="mut">to</span>
          <ThreatPicker
            label={`Paths to: ${to ? nameOf(catalog, to) : "any end"}`}
            button={button(to, "any end")}
            ids={order.ids.filter((id) => id !== at)}
            chosen={to}
            onPick={(id) => go({ to: id })}
          />
          {to ? (
            <button
              type="button"
              className="icon"
              aria-label="Paths to any end"
              title="Paths to any end"
              onClick={() => go({ to: null })}
            >
              <CloseIcon size={16} />
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function GraphToolbar({
  view,
  at,
  to,
  trail,
  order,
  counts,
  found,
  panel,
  onPanel,
}: {
  view: GraphView;
  /** The object the graph is about, or would be. */
  at: string | null;
  to: string | null;
  trail: readonly string[];
  order: AttackOrder;
  counts: ReadonlyMap<GraphKind, number>;
  /** How many objects the search finds. */
  found: number | null;
  /** Null while there is nothing to list. */
  panel: boolean | null;
  onPanel: () => void;
}) {
  const { navigate } = useExplorerActions();
  return (
    <div className="toolbar" role="group" aria-label="What the graph shows">
      <div className="toolbar-row gr-tools">
        <Tabs label="Graph of">
          {MODES.map(({ value, label }) => (
            <RouteLink
              key={value}
              view={
                value === view.mode
                  ? view
                  : graphView(value, { at, query: view.query })
              }
              aria-current={value === view.mode ? "page" : undefined}
            >
              {label}
            </RouteLink>
          ))}
        </Tabs>
        {view.mode === "overview" ? (
          <label className="gr-group">
            Group by
            <select
              className="input wv-select"
              value={view.by}
              onChange={(event) =>
                navigate({
                  view: { ...view, by: event.target.value as GraphGroup },
                })
              }
            >
              {GRAPH_GROUPS.map((by) => (
                <option key={by} value={by}>
                  {GROUP_LABELS[by]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {view.mode === "around" ? <Trail trail={trail} /> : null}
        {view.mode === "paths" ? (
          <Ends view={view} at={at} to={to} order={order} />
        ) : null}
        <span className="spacer" />
        {found === null ? null : (
          <span className="mut num" role="status">
            {found.toLocaleString("en")} found
          </span>
        )}
        <FilterBox
          label="Find in the graph"
          placeholder="Find"
          value={view.query}
          onChange={(query) =>
            navigate({ view: { ...view, query } }, { replace: true })
          }
        />
      </div>
      <div className="toolbar-row gr-legend">
        {panel === null ? null : (
          <button
            type="button"
            className="btn ghost gr-panel-button"
            aria-pressed={panel}
            title="The same in words, and where detection helps most (L)"
            onClick={onPanel}
          >
            <ListIcon />
            <span>List</span>
          </button>
        )}
        <Legend view={view} counts={counts} />
        <span className="spacer" />
        {view.mode === "around" ? null : (
          <div className="gr-by">
            <span className="mut">Caught by</span>
            <Segments
              label="What catches an attack"
              value={view.caught}
              options={[
                { value: "rule", label: "Rule" },
                { value: "objective", label: "Objective" },
              ]}
              onChange={(caught) =>
                navigate({ view: { ...view, caught } }, { replace: true })
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
