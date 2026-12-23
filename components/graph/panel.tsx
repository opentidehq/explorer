"use client";

import { nameOf } from "@/lib/explorer/catalog";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DetectionMark } from "@/components/detection-mark";
import { GroupTitle } from "@/components/graph/around-view";
import { wordsFrom } from "@/components/graph/link-note";
import { isPath, MOST_LISTED, type Paths } from "@/components/graph/paths-view";
import {
  ObjectLink,
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { plural, percent } from "@/lib/explorer/numbers";
import { detectionOf } from "@/lib/explorer/detection";
import { graphView, shortId, type GraphView } from "@/lib/explorer/route";
import { countLabel, type LibraryPaths } from "@/lib/graph/analysis";
import type { AroundModel } from "@/lib/graph/around";
import {
  after,
  before,
  bestPlaces,
  circleOf,
  type AttackPath,
} from "@/lib/graph/attack-order";
import {
  clusterName,
  type OverviewCluster,
  type OverviewModel,
} from "@/lib/graph/overview";
import {
  linksOf,
  otherEnd,
  relationGraph,
  type Relation,
} from "@/lib/graph/relations";

/**
 * Beside the drawing, what it shows in words: the same clusters, neighbours and paths as
 * lists, for a screen reader and for anyone who reads faster than they look, with what the
 * numbers say about where detection would help most.
 */

const FIRST = 8;

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2>
        {title} {count ? <span className="n">{count}</span> : null}
      </h2>
      {children}
    </section>
  );
}

/** The first of a list, and a button for the rest. */
function Some<T>({
  items,
  first = FIRST,
  children,
}: {
  items: readonly T[];
  first?: number;
  children: (item: T, i: number) => ReactNode;
}) {
  const [shown, setShown] = useState(first);
  const whole = items.length <= shown + 1;
  return (
    <>
      <ul className="gr-list">
        {(whole ? items : items.slice(0, shown)).map(children)}
      </ul>
      {whole ? null : (
        <button
          type="button"
          className="gr-all"
          onClick={() => setShown(shown + 100)}
        >
          {(items.length - shown).toLocaleString("en")} more
        </button>
      )}
    </>
  );
}

function Name({ id }: { id: string }) {
  const catalog = useCatalog();
  return (
    <>
      <DetectionMark state={detectionOf(catalog.graph, id)} />
      <ObjectLink id={id}>{nameOf(catalog, id)}</ObjectLink>
    </>
  );
}

/** What stops an attack, as the numbers count it. */
function catcher(view: GraphView): string {
  return view.caught === "rule" ? "a rule" : "an objective";
}

const areCaught = (paths: number) =>
  `${countLabel(paths)} ${paths === 1 ? "is" : "are"}`;

/** Where rules would catch most of what nothing catches, one after the other. */
function BestPlaces({
  view,
  paths: { order, caught },
  open,
  from,
  to,
  onPoint,
}: {
  view: GraphView;
  paths: Pick<LibraryPaths, "order" | "caught">;
  /** Open paths now. */
  open: number;
  /** The threats the paths were asked for by: a rule there catches all of them anyway. */
  from?: string;
  to?: string | null;
  onPoint: (ids: readonly string[] | null) => void;
}) {
  const places = useMemo(
    () => bestPlaces(order, caught, 5, (id) => id !== from && id !== to),
    [order, caught, from, to],
  );
  if (!places.length) return null;
  return (
    <Section title={`Where ${catcher(view)} would catch most`}>
      <p className="gr-why">
        Of the {countLabel(open)} path{open === 1 ? "" : "s"} that nothing
        catches now. Each line counts on the ones above it.
      </p>
      <ol className="gr-list">
        {places.map(({ id, adds, leaves }) => (
          <li
            key={id}
            onPointerEnter={() => onPoint([id])}
            onPointerLeave={() => onPoint(null)}
          >
            <Name id={id} />
            <span
              className="n"
              title={`${countLabel(adds)} more paths. With all lines up to this one, ${countLabel(open - leaves)} of ${countLabel(open)} are caught.`}
            >
              {percent(open - leaves, open)}
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

export function OverviewPanel({
  view,
  model,
  paths,
  matches,
  onCluster,
  onPoint,
}: {
  view: GraphView;
  model: OverviewModel;
  paths: LibraryPaths;
  matches: ReadonlySet<string> | null;
  onCluster: (cluster: OverviewCluster) => void;
  onPoint: (ids: readonly string[] | null) => void;
}) {
  const catalog = useCatalog();
  const { counts } = paths;
  const alone = matches
    ? model.alone.filter((id) => matches.has(id))
    : model.alone;
  const found = matches
    ? model.clusters.flatMap(({ ids }) => ids.filter((id) => matches.has(id)))
    : [];
  return (
    <>
      {matches ? (
        <Section title="Found here" count={found.length.toLocaleString("en")}>
          {matches.size > found.length + alone.length ? (
            <p className="gr-why">
              {(matches.size - found.length - alone.length).toLocaleString(
                "en",
              )}{" "}
              more are of a kind that is turned off above.
            </p>
          ) : null}
          {found.length ? (
            <Some items={found}>
              {(id) => (
                <li
                  key={id}
                  onPointerEnter={() => onPoint([id])}
                  onPointerLeave={() => onPoint(null)}
                >
                  <Name id={id} />
                </li>
              )}
            </Some>
          ) : (
            <p className="gr-why">Nothing that is linked matches.</p>
          )}
        </Section>
      ) : null}
      {counts.total ? (
        <Section title="Attack paths" count={countLabel(counts.total)}>
          <p className="gr-why">
            Every way from a threat that nothing leads to, to one that leads
            nowhere.{" "}
            {counts.open === counts.total
              ? `Not one meets a threat with ${catcher(view)}.`
              : `${countLabel(counts.total - counts.open)} meet a threat with ${catcher(view)}, ${countLabel(counts.open)} do not.`}
            {paths.order.loops.length
              ? ` ${plural(paths.order.loops.length, "link")} that would lead back to where an attack has been ${paths.order.loops.length === 1 ? "is" : "are"} not followed.`
              : ""}
          </p>
        </Section>
      ) : null}
      {counts.open ? (
        <BestPlaces
          view={view}
          paths={paths}
          open={counts.open}
          onPoint={onPoint}
        />
      ) : null}
      <Section
        title="Clusters"
        count={model.clusters.length.toLocaleString("en")}
      >
        {model.clusters.some(
          ({ ids, having }) => having.length > ids.length,
        ) ? (
          <p className="gr-why">
            {view.by === "tactic"
              ? "Each stands once, under the tactic most of its techniques have. Point at one to see all that have it."
              : "Each stands once, under the surface its file names most. Point at one to see all that have it."}
          </p>
        ) : null}
        <Some items={model.clusters} first={16}>
          {(cluster) => (
            <li
              key={cluster.value?.key ?? cluster.ids[0]}
              onPointerEnter={() => onPoint(cluster.having)}
              onPointerLeave={() => onPoint(null)}
            >
              <button type="button" onClick={() => onCluster(cluster)}>
                {clusterName(cluster, (id) => nameOf(catalog, id))}
              </button>
              <span className="n">{cluster.ids.length}</span>
            </li>
          )}
        </Some>
      </Section>
      {alone.length ? (
        <Section title="Not linked" count={alone.length.toLocaleString("en")}>
          <p className="gr-why">
            {matches ? "Found, and without" : "Without"} a link of a kind that
            is shown.
          </p>
          <Some items={alone} first={6}>
            {(id) => (
              <li key={id}>
                <Name id={id} />
              </li>
            )}
          </Some>
        </Section>
      ) : null}
    </>
  );
}

/** What was opened around an object, as an outline: each neighbour under what it hangs on. */
export function AroundPanel({
  model,
  paths,
  shows,
  onPoint,
}: {
  model: AroundModel;
  paths: LibraryPaths;
  shows: (relation: Relation) => boolean;
  onPoint: (ids: readonly string[] | null) => void;
}) {
  const catalog = useCatalog();
  const { centre } = model;
  const { order, counts } = paths;
  const early = useMemo(() => before(order, centre), [order, centre]);
  const late = useMemo(() => after(order, centre), [order, centre]);
  const through = counts.through(centre);
  const listOf = (owner: string): ReactNode =>
    model.groups
      .filter((group) => group.owner === owner && group.ids.length)
      .map((group) => (
        <li key={group.key}>
          <h3>
            <GroupTitle group={group} />
          </h3>
          <ul>
            {group.ids.map((id) => {
              const link = linksOf(relationGraph(catalog), id).find(
                (l) => otherEnd(l, id) === owner,
              );
              return (
                <li key={id}>
                  <span
                    className="gr-line-of"
                    onPointerEnter={() => onPoint([id])}
                    onPointerLeave={() => onPoint(null)}
                  >
                    <Name id={id} />
                    {link ? (
                      <span className="vh">
                        , {wordsFrom(catalog, link, id, shows)}{" "}
                        {nameOf(catalog, owner)}
                      </span>
                    ) : null}
                  </span>
                  {hasOwn(id) ? (
                    <ul className="gr-tree">{listOf(id)}</ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </li>
      ));
  const hasOwn = (id: string) =>
    model.groups.some((group) => group.owner === id && group.ids.length);
  return (
    <>
      {through ? (
        <Section title="Attack paths" count={countLabel(through)}>
          <p className="gr-why">
            {early.size
              ? `${plural(early.size, "threat")} can lead here`
              : "Nothing leads here"}
            {late.size
              ? `, ${plural(late.size, "threat")} can follow`
              : ", and nothing follows"}
            . {countLabel(through)} of the library’s {countLabel(counts.total)}{" "}
            attack paths go through it,{" "}
            {counts.openThrough(centre) === through
              ? "and nothing catches them."
              : `${countLabel(counts.openThrough(centre))} of them not caught.`}
          </p>
          <p>
            <RouteLink
              className="btn"
              view={graphView("paths", { at: centre })}
            >
              Show them
            </RouteLink>
          </p>
        </Section>
      ) : null}
      <Section title={nameOf(catalog, centre)}>
        <ul className="gr-tree">{listOf(centre)}</ul>
      </Section>
    </>
  );
}

/** One path of the list: where it starts and ends, and all its steps once it is followed. */
function PathRow({
  path: { ids, caughtAt },
  on,
  onToggle,
  onPoint,
}: {
  path: AttackPath;
  on: boolean;
  onToggle: () => void;
  onPoint: (ids: readonly string[] | null) => void;
}) {
  const catalog = useCatalog();
  const row = useRef<HTMLLIElement>(null);
  // Previous and Next go on to one that may be far down the list.
  useEffect(() => {
    if (on) row.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  return (
    <li ref={row} data-on={on ? "" : undefined}>
      <button
        type="button"
        aria-expanded={on}
        onClick={onToggle}
        onPointerEnter={() => onPoint(ids)}
        onPointerLeave={() => onPoint(null)}
      >
        <span className="gr-ends">
          <span>{nameOf(catalog, ids[0]!)}</span>
          <span>{nameOf(catalog, ids.at(-1)!)}</span>
        </span>
        <span
          className="gr-state"
          data-caught={caughtAt === null ? undefined : ""}
        >
          {plural(ids.length - 1, "step")}
          <span>{caughtAt === null ? "Not caught" : "Caught"}</span>
        </span>
      </button>
      {on ? (
        <ol>
          {ids.map((id, i) => {
            const from = ids[i - 1];
            const link =
              from === undefined
                ? undefined
                : linksOf(relationGraph(catalog), id).find(
                    (l) => l.source === from && l.target === id,
                  );
            return (
              <li key={id}>
                {link ? (
                  <span className="gr-word">
                    {wordsFrom(catalog, link, link.source)}
                  </span>
                ) : null}
                <Name id={id} />
                {i === caughtAt ? <b className="gr-tag">Caught here</b> : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </li>
  );
}

export function PathsPanel({
  view,
  paths,
  onPoint,
}: {
  view: GraphView;
  paths: Paths;
  onPoint: (ids: readonly string[] | null) => void;
}) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const { at, to, counts, list, order, followed } = paths;
  const caught = counts.total - counts.open;
  const follow = (path: AttackPath | null) =>
    navigate(
      { view: { ...view, nodes: path ? path.ids.map(shortId) : [] } },
      { replace: view.nodes.length > 0 },
    );
  const step = (by: 1 | -1) => {
    const index = list.findIndex((path) => isPath(path, view.nodes));
    // With none followed, the first is next and the last is previous.
    const next =
      index < 0
        ? list.at(by > 0 ? 0 : -1)
        : list.at((index + by) % list.length);
    if (next) follow(next);
  };
  return (
    <>
      <Section title="Paths" count={countLabel(counts.total)}>
        <p className="gr-why">
          {counts.open === 0
            ? `All of them are caught by ${catcher(view)}.`
            : caught === 0
              ? `Nothing catches them: no threat on them has ${catcher(view)}.`
              : `${areCaught(caught)} caught by ${catcher(view)}, ${areCaught(counts.open)} not.`}{" "}
          {to || !counts.openThrough(at)
            ? null
            : `One for ${nameOf(catalog, at)} itself would catch all of these.`}
        </p>
      </Section>
      {counts.open ? (
        <BestPlaces
          view={view}
          paths={paths}
          open={counts.open}
          from={at}
          to={to}
          onPoint={onPoint}
        />
      ) : null}
      {order.loops.length ? (
        <Section title="Circles" count={String(order.loops.length)}>
          <p className="gr-why">
            These lead back to a threat the attack is already past. Drawn as
            dots, and not followed by the paths.
          </p>
          <Some items={order.loops} first={3}>
            {(loop) => {
              const circle = circleOf(order, loop);
              return (
                <li
                  key={`${loop.source}|${loop.target}`}
                  className="gr-circle"
                  onPointerEnter={() => onPoint(circle)}
                  onPointerLeave={() => onPoint(null)}
                >
                  <span>
                    {[...circle, loop.target]
                      .map((id) => nameOf(catalog, id))
                      .join(" › ")}
                  </span>
                </li>
              );
            }}
          </Some>
        </Section>
      ) : null}
      <section>
        <h2 className="gr-steps">
          One by one
          {list.length > 1 ? (
            <span>
              <button type="button" className="btn" onClick={() => step(-1)}>
                Previous
              </button>
              <button type="button" className="btn" onClick={() => step(1)}>
                Next
              </button>
            </span>
          ) : null}
        </h2>
        <p className="gr-why">
          {list.length < counts.total ? `The first ${MOST_LISTED}. ` : ""}
          {counts.open && caught
            ? "Those that nothing catches come first, short before long."
            : "Short before long."}
        </p>
        <ol className="gr-paths">
          {(followed && !list.includes(followed)
            ? [followed, ...list]
            : list
          ).map((path) => (
            <PathRow
              key={path.ids.join()}
              path={path}
              on={path === followed}
              onToggle={() => follow(path === followed ? null : path)}
              onPoint={onPoint}
            />
          ))}
        </ol>
      </section>
    </>
  );
}
