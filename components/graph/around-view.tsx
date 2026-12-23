"use client";

import { useMemo, useState } from "react";
import {
  CardStage,
  roomFor,
  type Pointed,
  type Scene,
  type StageLink,
} from "@/components/graph/card-stage";
import { STROKES } from "@/components/graph/draw";
import {
  LinkWords,
  nameOf,
  ObjectNote,
  wordsFrom,
} from "@/components/graph/link-note";
import { cardHeight, ObjectCard } from "@/components/graph/object-card";
import { useMeasure, useRoom } from "@/components/graph/use-measure";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { plural } from "@/components/ui/plural";
import { graphView, shortId, type GraphView } from "@/lib/explorer/route";
import { resolveObjectTechniques } from "@/lib/graph/attack-mapping";
import { searchCatalog } from "@/lib/search/engine";
import { parseFilterTokens, toggleClause } from "@/lib/search/filters";
import { childs, getType } from "@/lib/opentide/graph";
import { objectiveRules } from "@/lib/opentide/coverage";
import {
  aroundLayout,
  aroundModel,
  drawnAs,
  type AroundGroup,
  type AroundLayout,
  type AroundModel,
  type AroundRole,
} from "@/lib/graph/around";
import { resolveShort } from "@/lib/graph/analysis";
import { curveBetween, treeCurve } from "@/lib/graph/geometry";
import {
  linksOf,
  otherEnd,
  relationGraph,
  type GraphLink,
  type Relation,
} from "@/lib/graph/relations";
import type { Catalog } from "@/lib/explorer/catalog";
import type { ObjectType } from "@/lib/opentide/types";

/** A long group is cut, so that what detects a threat stands beside what comes after it. */
const GROUP_LIMIT = 12;
const MORE = 40;

const ROLE_TITLES: Record<AroundRole, [one: string, many: string]> = {
  before: ["Before it", "Before it"],
  after: ["After it", "After it"],
  form: ["It is a form of", "It is a form of"],
  variant: ["Its form", "Its forms"],
  with: ["Goes with", "Goes with"],
  threat: ["Threat", "Threats"],
  objective: ["Objective", "Objectives"],
  signal: ["Signal", "Signals"],
  rule: ["Rule", "Rules"],
};

/** What a group is, and how many are in it. */
export function GroupTitle({
  group: { role, ids, more, both },
}: {
  group: AroundGroup;
}) {
  const count = ids.length + more;
  return (
    <>
      {ROLE_TITLES[role][count === 1 ? 0 : 1]}{" "}
      <span className="n">
        {count}
        {both
          ? `, ${both === count ? "" : `${both} `}also ${role === "after" ? "before" : "after"} it`
          : ""}
      </span>
    </>
  );
}

const MISSING: Partial<Record<AroundRole, string>> = {
  objective: "Nothing watches for it",
  rule: "No rule looks for it",
};

/** Whether detection stops at an object that should lead on to an objective or a rule. */
function stopsAt({ graph }: Catalog, id: string): boolean {
  switch (getType(graph, id)) {
    case "threat":
      return childs(graph, id).length === 0;
    case "objective":
      return objectiveRules(graph, id).direct.length === 0;
    default:
      return false;
  }
}

export interface Around {
  model: AroundModel;
  shows: (relation: Relation) => boolean;
  /** Show more of a group that is cut short. */
  more: (key: string) => void;
}

export function useAround(
  { hide, nodes }: Pick<GraphView, "hide" | "nodes">,
  centre: string,
  most = GROUP_LIMIT,
  near = false,
): Around {
  const catalog = useCatalog();
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  const around = useMemo(() => {
    const hidden = new Set<string>(hide);
    const shows = (relation: Relation) => !hidden.has(relation);
    const model = aroundModel(relationGraph(catalog), {
      centre,
      expanded: resolveShort(catalog.summaries.keys(), nodes),
      typeOf: (id) => getType(catalog.graph, id)!,
      shows,
      showsType: (type: ObjectType) => !hidden.has(type),
      compare: (a, b) => nameOf(catalog, a).localeCompare(nameOf(catalog, b)),
      limit: (key) => limits.get(key) ?? most,
      near,
      stops: (id) => stopsAt(catalog, id),
    });
    return { model, shows };
  }, [catalog, hide, nodes, centre, limits, most, near]);
  return {
    ...around,
    more: (key) =>
      setLimits(new Map(limits).set(key, (limits.get(key) ?? most) + MORE)),
  };
}

/** The headings of the groups, what was cut from them, and what is not there but should be. */
export function Extras({
  layout,
  onMore,
}: {
  layout: AroundLayout;
  onMore: (group: AroundGroup) => void;
}) {
  return (
    <>
      {layout.titles.map(({ group, box }) => (
        <p
          key={group.key}
          className="gr-title"
          style={{
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
          }}
        >
          <GroupTitle group={group} />
        </p>
      ))}
      {layout.mores.map(({ group, box }) => (
        <button
          key={group.key}
          type="button"
          className="gr-rest"
          style={{
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
          }}
          onClick={() => onMore(group)}
        >
          {group.more} more
        </button>
      ))}
      {layout.gaps.map(({ group, box }) => (
        <p
          key={group.key}
          className="gr-gap"
          style={{
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
          }}
        >
          {MISSING[group.role]}
        </p>
      ))}
    </>
  );
}

/** Nothing is linked to it: what is like it instead. */
function Alone({ id }: { id: string }) {
  const catalog = useCatalog();
  const { like, count } = useMemo(() => {
    const summary = catalog.summaries.get(id)!;
    const query = resolveObjectTechniques(catalog.graph, summary)
      .map((technique) => toggleClause("", "technique", technique))
      .join(" OR ");
    const found = query
      ? searchCatalog(catalog.search, parseFilterTokens(query), {
          limit: Number.POSITIVE_INFINITY,
        }).filter(({ uuid }) => uuid !== id).length
      : 0;
    return { like: query, count: found };
  }, [catalog, id]);
  return (
    <div className="gr-alone">
      <p>
        No other object is linked to it
        {getType(catalog.graph, id) === "threat"
          ? ", so it is on no attack path."
          : "."}
      </p>
      {count ? (
        <RouteLink view={graphView("overview", { query: like })} open={null}>
          {plural(count, "object")} share{count === 1 ? "s" : ""} a technique
          with it
        </RouteLink>
      ) : null}
    </div>
  );
}

/** The link that brought an object into the picture. */
export function ownLink(
  catalog: Catalog,
  model: AroundModel,
  id: string,
  shows: (relation: Relation) => boolean,
): GraphLink | undefined {
  const owner = model.nodes.get(id)?.owner;
  if (!owner) return undefined;
  return linksOf(relationGraph(catalog), id).find(
    (link) => otherEnd(link, id) === owner && drawnAs(link, shows),
  );
}

/**
 * One object among its neighbours: what comes before it on the left, what comes after it and
 * what detects it on the right. A click moves on to a neighbour; its handle opens the
 * neighbour's own links in place.
 */
export function AroundView({
  view,
  centre,
  around: { model, shows, more },
  matches,
  highlight,
  onPick,
}: {
  view: GraphView;
  centre: string;
  around: Around;
  /** What the search finds, when something is searched. */
  matches: ReadonlySet<string> | null;
  /** What the panel beside points at. */
  highlight: ReadonlySet<string> | null;
  onPick: (id: string) => void;
}) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const measure = useMeasure();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const room = useRoom(host);
  const [hold, setHold] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [pointed, setPointed] = useState<Pointed | null>(null);

  const layout = useMemo(() => {
    const columns = [...model.nodes.values()].map(({ column }) => column);
    const across = Math.max(...columns) - Math.min(...columns) + 1;
    // As wide as a name in one line needs, or narrower so that all columns are in sight.
    const widthWith = (gap: number) =>
      (roomFor(room.width) - (across - 1) * gap) / across;
    const gapX = widthWith(66) < 200 ? 48 : 66;
    const width = Math.min(
      room.width < 1000 ? 226 : 264,
      Math.max(168, widthWith(gapX)),
    );
    return aroundLayout(model, {
      width: Math.round(width),
      gapX,
      gapY: 8,
      indent: 18,
      heightOf: (id, wide) =>
        cardHeight(
          measure,
          nameOf(catalog, id),
          getType(catalog.graph, id)!,
          wide,
          id === centre,
        ),
    });
  }, [catalog, model, measure, room.width, centre]);

  const scene = useMemo<Scene>(
    () => ({
      key: centre,
      boxes: layout.boxes,
      bounds: layout.bounds,
      centre,
      hold,
      origin: (id) => model.nodes.get(id)?.owner ?? null,
    }),
    [layout, model, centre, hold],
  );

  const active = focused && layout.boxes.has(focused) ? focused : centre;
  const on = pointed && "node" in pointed ? pointed.node : null;
  const onLink = pointed && "link" in pointed ? pointed.link : null;

  const links = useMemo<StageLink[]>(
    () =>
      model.links.flatMap((link) => {
        const relation = drawnAs(link, shows)!;
        const { source, target } = link;
        const from = model.nodes.get(source)!;
        const to = model.nodes.get(target)!;
        const own = from.owner === target || to.owner === source;
        const near = source === centre || target === centre;
        const strength = onLink
          ? link.id === onLink
            ? 1
            : 0.22
          : on
            ? source === on || target === on
              ? 1
              : 0.14
            : own
              ? near
                ? 0.95
                : 0.75
              : 0.24;
        // A form under what it is a form of, or the two of them side by side in one column.
        const tree = own && from.column === to.column;
        return [
          {
            id: link.id,
            source,
            target,
            stroke: STROKES[relation],
            strength,
            route: tree ? treeCurve : curveBetween,
          },
        ];
      }),
    [model, shows, centre, on, onLink],
  );

  const lit = useMemo(() => {
    if (onLink) {
      const [source, target] = onLink.split("|") as [string, string];
      return new Set([source, target]);
    }
    if (on) {
      const near = new Set([on]);
      for (const { source, target } of model.links) {
        if (source === on) near.add(target);
        if (target === on) near.add(source);
      }
      return near;
    }
    return highlight ?? matches;
  }, [model, on, onLink, highlight, matches]);

  const toggle = (id: string) => {
    const short = shortId(id);
    setHold(id);
    const nodes = view.nodes.includes(short)
      ? view.nodes.filter((other) => other !== short)
      : [...view.nodes, short];
    navigate({ view: { ...view, nodes } }, { replace: true });
  };

  return (
    <div className="gr-place" ref={setHost}>
      {model.nodes.size === 1 ? <Alone id={centre} /> : null}
      {room.width ? (
        <CardStage
          view={view}
          label={`Around ${nameOf(catalog, centre)}`}
          scene={scene}
          links={links}
          lit={lit}
          active={active}
          onActive={setFocused}
          onPoint={setPointed}
          onKey={(key, id) => {
            const node = model.nodes.get(id);
            if (key !== " " || !node || id === centre) return false;
            if (!node.hidden && !node.expanded) return false;
            toggle(id);
            return true;
          }}
          renderNote={(target) => {
            if ("link" in target) {
              const link = model.links.find(({ id }) => id === target.link);
              return link ? <LinkWords link={link} shows={shows} /> : null;
            }
            return (
              <ObjectNote
                id={target.node}
                link={ownLink(catalog, model, target.node, shows)}
                shows={shows}
              />
            );
          }}
          renderCard={(id, attributes) => {
            const node = model.nodes.get(id)!;
            const link = ownLink(catalog, model, id, shows);
            return (
              <>
                <ObjectCard
                  id={id}
                  {...attributes}
                  centre={id === centre}
                  says={
                    link &&
                    `${wordsFrom(catalog, link, id, shows)} ${nameOf(catalog, node.owner!)}`
                  }
                  onPick={onPick}
                />
                {id !== centre && (node.hidden || node.expanded) ? (
                  <button
                    type="button"
                    className="gr-more"
                    data-side={node.column < 0 ? "left" : "right"}
                    tabIndex={-1}
                    aria-expanded={node.expanded}
                    aria-label={
                      node.expanded
                        ? `Fold the links of ${nameOf(catalog, id)}`
                        : `Show ${node.hidden} more linked to ${nameOf(catalog, id)}`
                    }
                    title={
                      node.expanded
                        ? "Fold its links (Space)"
                        : `${node.hidden} more linked to it (Space)`
                    }
                    onClick={() => toggle(id)}
                  >
                    {node.expanded ? "−" : `+${node.hidden}`}
                  </button>
                ) : null}
              </>
            );
          }}
          extras={
            <Extras
              layout={layout}
              onMore={(group) => {
                setHold(group.owner);
                more(group.key);
              }}
            />
          }
        />
      ) : null}
    </div>
  );
}
