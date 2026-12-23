"use client";

import { nameOf } from "@/lib/explorer/catalog";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { DetectionMark } from "@/components/detection-mark";
import { AroundView, useAround } from "@/components/graph/around-view";
import { OverviewView } from "@/components/graph/overview-view";
import {
  AroundPanel,
  OverviewPanel,
  PathsPanel,
} from "@/components/graph/panel";
import {
  followedPath,
  pathsOf,
  PathsView,
} from "@/components/graph/paths-view";
import { GraphToolbar } from "@/components/graph/toolbar";
import { useRoom } from "@/components/graph/use-measure";
import { useViewKey } from "@/components/graph/use-stage-keys";
import {
  RouteLink,
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { useMedia } from "@/components/shell/use-media";
import { CloseIcon } from "@/components/shell/icons";
import { detectionOf } from "@/lib/explorer/detection";
import { threatsOf } from "@/lib/explorer/facts";
import {
  graphView,
  openObject,
  type GraphKind,
  type GraphMode,
  type GraphView as View,
} from "@/lib/explorer/route";
import { useViewMemory } from "@/lib/explorer/view-memory";
import { countLabel, libraryPaths } from "@/lib/graph/analysis";
import { walkedTo } from "@/lib/graph/around";
import {
  groupedOverview,
  overviewModel,
  type OverviewCluster,
} from "@/lib/graph/overview";
import { relationGraph, type Relation } from "@/lib/graph/relations";
import { getType } from "@/lib/opentide/graph";
import { OBJECT_TYPES } from "@/lib/opentide/types";
import { searchCatalog } from "@/lib/search/engine";
import { parseFilterTokens } from "@/lib/search/filters";

/** The panel stands beside the drawing from this width of the view on; under it, over it. */
const BESIDE = 700;
/** On such a window it is there from the start. Not by the view: opening a pane closes nothing. */
const LARGE = "(min-width: 1100px)";

/** What the search finds; null while nothing is searched. */
function useMatches(asked: string): ReadonlySet<string> | null {
  const catalog = useCatalog();
  // Typing is never held up by the drawing it changes.
  const query = useDeferredValue(asked).trim();
  return useMemo(
    () =>
      query
        ? new Set(
            searchCatalog(catalog.search, parseFilterTokens(query), {
              stagingIndex: catalog.bundle.stagingIndex,
              limit: Number.POSITIVE_INFINITY,
            }).map(({ uuid }) => uuid),
          )
        : null,
    [catalog, query],
  );
}

/** How many the library has of each kind the legend can turn off. */
function useKinds(): ReadonlyMap<GraphKind, number> {
  const catalog = useCatalog();
  return useMemo(() => {
    const kinds = new Map<GraphKind, number>(
      OBJECT_TYPES.map((type) => [type, catalog.byType[type].length]),
    );
    for (const { relations } of relationGraph(catalog).links) {
      for (const relation of relations) {
        kinds.set(relation, (kinds.get(relation) ?? 0) + 1);
      }
    }
    return kinds;
  }, [catalog]);
}

function useOverview(view: View) {
  const catalog = useCatalog();
  const { hide, by } = view;
  return useMemo(() => {
    const hidden = new Set<string>(hide);
    const graph = relationGraph(catalog);
    const ids = OBJECT_TYPES.filter((type) => !hidden.has(type)).flatMap(
      (type) => catalog.byType[type].map(({ uuid }) => uuid),
    );
    const shows = (relation: Relation) => !hidden.has(relation);
    return by === "links"
      ? overviewModel(graph, ids, shows)
      : groupedOverview(catalog, graph, ids, shows, by);
  }, [catalog, hide, by]);
}

/** Where the reader came from, kept while they look at another view. */
function useTrail(centre: string | null): readonly string[] {
  const catalog = useCatalog();
  const [trail, setTrail] = useViewMemory<readonly string[]>(
    catalog,
    "graph.trail",
    [],
  );
  const next = centre === null ? trail : walkedTo(trail, centre);
  useEffect(() => {
    if (next !== trail) setTrail(next);
  });
  return next;
}

/** An object picked on a narrow window, where opening it would cover the graph. */
function Picked({ id, onClose }: { id: string; onClose: () => void }) {
  const catalog = useCatalog();
  const type = getType(catalog.graph, id)!;
  return (
    <div className="gr-picked" role="group" aria-label="Picked">
      <p>
        <DetectionMark state={detectionOf(catalog.graph, id)} />
        <b>{nameOf(catalog, id)}</b>
        <button
          type="button"
          className="icon"
          aria-label="Put it back"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </p>
      <p>
        <RouteLink className="btn sun" open={openObject(type, id)}>
          Read
        </RouteLink>
        <RouteLink className="btn" view={graphView("around", { at: id })}>
          Neighbours
        </RouteLink>
        {type === "threat" ? (
          <RouteLink className="btn" view={graphView("paths", { at: id })}>
            Paths
          </RouteLink>
        ) : null}
      </p>
    </div>
  );
}

/** What the drawing shows as text: to read beside it, or instead of it. */
function panelOf(children: ReactNode, name: string) {
  return (
    <aside className="gr-panel" aria-label={name}>
      {children}
    </aside>
  );
}

/** Nothing to draw yet, or nothing there is: say so, and lead on. */
function Start({ children }: { children: ReactNode }) {
  return <div className="empty scroll">{children}</div>;
}

export function GraphView({ view }: { view: View }) {
  const catalog = useCatalog();
  const { navigate, setSequence } = useExplorerActions();
  const open = useExplorer((s) =>
    s.route.open?.kind === "object" ? s.route.open.id : null,
  );
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const room = useRoom(body);
  const beside = room.width >= BESIDE;
  const [asked, setAsked] = useViewMemory<Partial<Record<GraphMode, boolean>>>(
    catalog,
    "graph.panel",
    {},
  );
  const large = useMedia(LARGE);
  // Paths are read as much as they are looked at; around one object the pane says it all.
  const panel = asked[view.mode] ?? (large && view.mode !== "around");
  const setPanel = (on: boolean) => setAsked({ ...asked, [view.mode]: on });

  const [picked, setPicked] = useState<string | null>(null);
  const [cluster, setCluster] = useState<{ cluster: OverviewCluster } | null>(
    null,
  );

  const matches = useMatches(view.query);
  const kinds = useKinds();
  const overview = useOverview(view);
  const { hide, caught } = view;
  const paths = useMemo(
    () => libraryPaths(catalog, { hide, caught }),
    [catalog, hide, caught],
  );

  const resolve = (id: string | null) =>
    id === null ? null : catalog.graph.resolve(id);
  const at =
    view.mode === "paths" ? resolve(view.at) : (open ?? resolve(view.at));
  const to = resolve(view.to);
  // A row of the panel lights what it names, for as long as that panel is there: one that
  // goes from under the pointer never says that the pointer left.
  const place = panel ? `${view.mode} ${at} ${to}` : null;
  const [shownBy, setShownBy] = useState<{
    ids: readonly string[] | null;
    place: string | null;
  } | null>(null);
  const highlight = useMemo(
    () =>
      shownBy?.ids && shownBy.place === place ? new Set(shownBy.ids) : null,
    [shownBy, place],
  );
  const onPoint = (ids: readonly string[] | null) => setShownBy({ ids, place });
  const trail = useTrail(view.mode === "around" ? at : null);

  // The paths of what is not a threat are those of the threats it is there for.
  const threats = at === null ? [] : threatsOf(catalog.graph, at);
  const through =
    at !== null && getType(catalog.graph, at) === "threat" ? at : null;
  const asPaths = view.mode === "paths" ? through : null;
  const known = useMemo(
    () => (asPaths === null ? null : pathsOf(paths, asPaths, to)),
    [paths, asPaths, to],
  );
  const followed = useMemo(
    () => known && followedPath(catalog, known, view.nodes),
    [catalog, known, view.nodes],
  );
  const shown = useMemo(
    () => known && { ...known, followed },
    [known, followed],
  );

  // J and K step through the path that is followed, or all threats on the paths; elsewhere the arrows walk the drawing.
  useEffect(
    () =>
      setSequence(
        view.mode === "paths" ? (followed?.ids ?? known?.order.ids ?? []) : [],
      ),
    [setSequence, view.mode, followed, known],
  );

  useViewKey("l", () => setPanel(!panel));

  const selected = open ?? picked;
  const drawn =
    view.mode === "overview" ||
    (view.mode === "around" ? at !== null : (shown?.order.ids.length ?? 0) > 1);
  const pick = (id: string) => setPicked(id);

  const drawing = () => {
    if (view.mode === "overview") {
      return (
        <>
          {panel
            ? panelOf(
                <OverviewPanel
                  view={view}
                  model={overview}
                  paths={paths}
                  matches={matches}
                  onCluster={(next) => setCluster({ cluster: next })}
                  onPoint={onPoint}
                />,
                "The graph in words",
              )
            : null}
          {overview.clusters.length ? (
            <OverviewView
              view={view}
              model={overview}
              modelKey={`${view.by} ${hide.join(".")}`}
              paths={paths}
              matches={matches}
              highlight={highlight}
              selected={selected}
              cluster={cluster}
              onPick={pick}
            />
          ) : (
            <Start>
              <p>Nothing is linked by the kinds of links that are shown.</p>
              <p className="empty-actions">
                <RouteLink
                  className="btn"
                  view={graphView("overview", { query: view.query })}
                >
                  Show all of them
                </RouteLink>
              </p>
            </Start>
          )}
        </>
      );
    }
    if (at === null) {
      return (
        <Start>
          <p>
            {view.mode === "paths"
              ? "Attack paths go through a threat. Choose one above, or one that many go through:"
              : "Choose where to start, for example one of the most linked:"}
          </p>
          <ul className="gr-start">
            {(view.mode === "paths"
              ? paths.order.ids
                  .toSorted(
                    (a, b) => paths.counts.through(b) - paths.counts.through(a),
                  )
                  .slice(0, 10)
              : [...overview.degree]
                  .toSorted((a, b) => b[1] - a[1])
                  .slice(0, 10)
                  .map(([id]) => id)
            ).map((id) => (
              <li key={id}>
                <DetectionMark state={detectionOf(catalog.graph, id)} />
                <RouteLink view={{ ...view, at: id }}>
                  {nameOf(catalog, id)}
                </RouteLink>
                {view.mode === "paths" ? (
                  <span className="n">
                    {countLabel(paths.counts.through(id))} paths
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Start>
      );
    }
    if (view.mode === "around") {
      return (
        <Around
          view={view}
          centre={at}
          panel={panel}
          matches={matches}
          highlight={highlight}
          onPoint={onPoint}
          onPick={(id) =>
            navigate({ view: { ...view, at: id, nodes: [] }, open: null })
          }
        />
      );
    }
    if (through === null) {
      return (
        <Start>
          <p>
            Attack paths go through threats. {nameOf(catalog, at)}{" "}
            {threats.length ? "is there for:" : "names none."}
          </p>
          <ul className="gr-start">
            {threats.map((id) => (
              <li key={id}>
                <DetectionMark state={detectionOf(catalog.graph, id)} />
                <RouteLink view={{ ...view, at: id }}>
                  {nameOf(catalog, id)}
                </RouteLink>
              </li>
            ))}
          </ul>
        </Start>
      );
    }
    if (!shown || !drawn) {
      const back = to !== null && pathsOf(paths, to, through) !== null;
      return (
        <Start>
          <p>
            {to
              ? `No attack path leads from ${nameOf(catalog, through)} to ${nameOf(catalog, to)}.`
              : `${nameOf(catalog, through)} is on no attack path: nothing it is linked to comes before or after it.`}
          </p>
          <p className="empty-actions">
            {to && back ? (
              <RouteLink
                className="btn"
                view={{ ...view, at: to, to: through }}
              >
                The other way round
              </RouteLink>
            ) : null}
            <RouteLink
              className="btn"
              view={graphView("around", { at: through })}
            >
              Its neighbours
            </RouteLink>
            {to ? (
              <RouteLink className="btn" view={{ ...view, to: null }}>
                All paths through {nameOf(catalog, through)}
              </RouteLink>
            ) : null}
          </p>
        </Start>
      );
    }
    return (
      <>
        {panel
          ? panelOf(
              <PathsPanel view={view} paths={shown} onPoint={onPoint} />,
              "The paths in words",
            )
          : null}
        <PathsView
          view={view}
          paths={shown}
          selected={selected}
          matches={matches}
          highlight={highlight}
          onPick={pick}
        />
      </>
    );
  };

  return (
    <div className="fill gr">
      <GraphToolbar
        view={view}
        at={at}
        to={to}
        trail={trail}
        order={paths.order}
        counts={kinds}
        found={matches ? matches.size : null}
        panel={drawn ? panel : null}
        onPanel={() => setPanel(!panel)}
      />
      <div
        className="gr-body"
        ref={setBody}
        data-beside={beside ? "" : undefined}
      >
        {drawing()}
        {selected !== null && open === null && view.mode !== "around" ? (
          <Picked id={selected} onClose={() => setPicked(null)} />
        ) : null}
      </div>
    </div>
  );
}

/** The neighbours and, beside them, the same as an outline: one model for both. */
function Around({
  panel,
  onPoint,
  ...props
}: Omit<Parameters<typeof AroundView>[0], "around" | "limitOf" | "onMore"> & {
  panel: boolean;
  onPoint: (ids: readonly string[] | null) => void;
}) {
  const catalog = useCatalog();
  const { view, centre } = props;
  const around = useAround(view, centre);
  const { hide, caught } = view;
  const paths = useMemo(
    () => libraryPaths(catalog, { hide, caught }),
    [catalog, hide, caught],
  );
  return (
    <>
      {panel
        ? panelOf(
            <AroundPanel
              model={around.model}
              shows={around.shows}
              paths={paths}
              onPoint={onPoint}
            />,
            "The neighbours in words",
          )
        : null}
      <AroundView {...props} around={around} />
    </>
  );
}
