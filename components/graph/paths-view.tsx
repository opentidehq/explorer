"use client";

import { useMemo, useState } from "react";
import {
  CardStage,
  roomFor,
  type Pointed,
  type Scene,
  type StageLink,
} from "@/components/graph/card-stage";
import {
  CAUGHT,
  CIRCLE,
  OPEN_STROKE,
  PASSED,
  type Stroke,
} from "@/components/graph/draw";
import { LinkWords, nameOf, ObjectNote } from "@/components/graph/link-note";
import { cardHeight, ObjectCard } from "@/components/graph/object-card";
import { useMeasure, useRoom } from "@/components/graph/use-measure";
import { useCatalog } from "@/components/shell/explorer-state";
import { plural } from "@/components/ui/plural";
import type { Catalog } from "@/lib/explorer/catalog";
import { shortId, type GraphView } from "@/lib/explorer/route";
import {
  countLabel,
  resolveShort,
  type LibraryPaths,
} from "@/lib/graph/analysis";
import {
  countPaths,
  listPaths,
  pathsBetween,
  pathsThrough,
  type AttackOrder,
  type AttackPath,
  type PathCounts,
} from "@/lib/graph/attack-order";
import { curveBetween, type Box } from "@/lib/graph/geometry";
import { layeredLayout, levelWith } from "@/lib/graph/layered";
import { pathMap } from "@/lib/graph/path-map";
import {
  linksOf,
  ORDER_RELATIONS,
  relationGraph,
  type GraphLink,
} from "@/lib/graph/relations";

/** More threats than this is a wall, not a way through. */
const MOST_DRAWN = 90;
/** Paths written out one by one. */
export const MOST_LISTED = 200;

export interface Paths {
  at: string;
  to: string | null;
  order: AttackOrder;
  counts: PathCounts;
  list: readonly AttackPath[];
  /** The path that is followed. */
  followed: AttackPath | null;
  caught: (id: string) => boolean;
}

/** Whether two paths are the same, by the short ids in the address. */
export function isPath(path: AttackPath, nodes: readonly string[]): boolean {
  return (
    path.ids.length === nodes.length &&
    path.ids.every((id, i) => nodes[i] === shortId(id))
  );
}

/** The paths a view asks for; null when none leads from the one threat to the other. */
export function pathsOf(
  { order: whole, caught }: LibraryPaths,
  at: string,
  to: string | null,
): Omit<Paths, "followed"> | null {
  const order = to ? pathsBetween(whole, at, to) : pathsThrough(whole, at);
  return (
    order && {
      at,
      to,
      order,
      counts: countPaths(order, caught),
      list: listPaths(order, caught, MOST_LISTED),
      caught,
    }
  );
}

/** The path the address names: one of the list, or one further down it. */
export function followedPath(
  catalog: Catalog,
  { order, list, caught }: Omit<Paths, "followed">,
  nodes: readonly string[],
): AttackPath | null {
  if (!nodes.length) return null;
  const listed = list.find((path) => isPath(path, nodes));
  if (listed) return listed;
  const ids = resolveShort(order.ids, nodes);
  const isWhole =
    ids.length === nodes.length &&
    ids.every(
      (id, i) => i === 0 || (order.next.get(ids[i - 1]!) ?? []).includes(id),
    );
  if (!isWhole) return null;
  const caughtAt = ids.findIndex(caught);
  return { ids, caughtAt: caughtAt < 0 ? null : caughtAt };
}

function orderLink(
  catalog: Catalog,
  source: string,
  target: string,
  hide: GraphView["hide"],
): GraphLink | undefined {
  return linksOf(relationGraph(catalog), source).find(
    (link) =>
      link.source === source &&
      link.target === target &&
      link.relations.some(
        (relation) => ORDER_RELATIONS.has(relation) && !hide.includes(relation),
      ),
  );
}

const ENABLES = [6, 4];

/**
 * The attack paths through a threat, or from one to another, running to the right: red where
 * nothing on the way catches them, yellow where a rule first does.
 */
export function PathsView({
  view,
  paths,
  selected,
  matches,
  highlight,
  onPick,
}: {
  view: GraphView;
  paths: Paths;
  /** What is open, or picked on a narrow window. */
  selected: string | null;
  matches: ReadonlySet<string> | null;
  /** What the panel beside points at. */
  highlight: ReadonlySet<string> | null;
  onPick: (id: string) => void;
}) {
  const catalog = useCatalog();
  const measure = useMeasure();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const room = useRoom(host);
  const [focused, setFocused] = useState<string | null>(null);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const { at, to, order, counts, followed } = paths;

  const map = useMemo(
    () => pathMap(order, at, to, MOST_DRAWN, followed?.ids),
    [order, at, to, followed],
  );
  const layout = useMemo(() => {
    const across = new Set(map.columns.values()).size;
    const widthWith = (gap: number) =>
      (roomFor(room.width) - (across - 1) * gap) / across;
    const gapX = widthWith(56) < 176 ? 44 : 56;
    const width = Math.round(Math.min(250, Math.max(164, widthWith(gapX))));
    return levelWith(
      layeredLayout(
        [...map.columns].map(([id, column]) => ({
          id,
          column,
          height: cardHeight(
            measure,
            nameOf(catalog, id),
            "threat",
            width,
            id === at || id === to,
          ),
        })),
        map.steps.map(({ source, target }) => ({
          id: `${source}|${target}`,
          source,
          target,
        })),
        { width, gapX, gapY: 12 },
      ),
      at,
    );
  }, [map, catalog, measure, room.width, at, to]);

  const scene = useMemo<Scene>(
    () => ({
      key: `${at}|${to}`,
      boxes: layout.boxes,
      bounds: layout.bounds,
      centre: at,
      follow: followed?.ids ?? null,
      hold: null,
      origin: () => at,
    }),
    [layout, at, to, followed],
  );

  const active =
    focused && layout.boxes.has(focused)
      ? focused
      : selected && layout.boxes.has(selected)
        ? selected
        : at;
  const on = pointed && "node" in pointed ? pointed.node : null;
  const onLink = pointed && "link" in pointed ? pointed.link : null;
  const steps = useMemo(
    () =>
      followed &&
      new Set(followed.ids.slice(1).map((id, i) => `${followed.ids[i]}|${id}`)),
    [followed],
  );

  const links = useMemo<StageLink[]>(() => {
    const strengthOf = (id: string, source: string, target: string) => {
      if (onLink) return id === onLink ? 1 : 0.25;
      if (on) return source === on || target === on ? 1 : 0.2;
      if (highlight && highlight.size > 1) {
        return highlight.has(source) && highlight.has(target) ? 1 : 0.18;
      }
      if (steps) return steps.has(id) ? 1 : 0.18;
      return 0.8;
    };
    return [
      ...map.steps.map((step): StageLink => {
        const { source, target } = step;
        const id = `${source}|${target}`;
        const link = orderLink(catalog, source, target, view.hide);
        const look: Stroke = counts.isOpen(step)
          ? OPEN_STROKE
          : counts.isCatch(step)
            ? CAUGHT
            : PASSED;
        const via = layout.via.get(id);
        return {
          id,
          source,
          target,
          stroke: {
            ...look,
            width: steps?.has(id) ? 3 : look.width,
            dash:
              link && !link.relations.includes("precedes")
                ? ENABLES
                : look.dash,
          },
          strength: strengthOf(id, source, target),
          route: (from: Box, end: Box) => curveBetween(from, end, via),
        };
      }),
      ...map.loops.map(({ source, target }): StageLink => {
        const id = `${source}|${target}`;
        return {
          id,
          source,
          target,
          stroke: CIRCLE,
          strength: Math.min(0.55, strengthOf(id, source, target)),
          route: curveBetween,
        };
      }),
    ];
  }, [map, layout, counts, catalog, view.hide, on, onLink, highlight, steps]);

  const lit = useMemo(() => {
    if (onLink) return new Set(onLink.split("|"));
    if (on) {
      const near = new Set([on]);
      for (const { source, target } of [...map.steps, ...map.loops]) {
        if (source === on) near.add(target);
        if (target === on) near.add(source);
      }
      return near;
    }
    return highlight ?? (followed ? new Set(followed.ids) : matches);
  }, [map, on, onLink, highlight, followed, matches]);

  const circular = useMemo(
    () => new Set(map.loops.map(({ source, target }) => `${source}|${target}`)),
    [map],
  );

  return (
    <div className="gr-place" ref={setHost}>
      {map.left ? (
        <p className="gr-cap">
          {plural(map.left, "threat")} further along{" "}
          {map.left === 1 ? "is" : "are"} not drawn, but counted. A path that is
          followed is drawn whole.
        </p>
      ) : null}
      {room.width ? (
        <CardStage
          view={view}
          label={
            to
              ? `Attack paths from ${nameOf(catalog, at)} to ${nameOf(catalog, to)}`
              : `Attack paths through ${nameOf(catalog, at)}`
          }
          scene={scene}
          links={links}
          lit={lit}
          active={active}
          onActive={setFocused}
          onPoint={setPointed}
          renderNote={(target) => {
            if ("link" in target) {
              const [source, end] = target.link.split("|") as [string, string];
              const link = orderLink(catalog, source, end, view.hide);
              return link ? (
                <>
                  <LinkWords link={link} />
                  {circular.has(target.link) ? (
                    <p className="gr-says">
                      This closes a circle: the attack is already past{" "}
                      {nameOf(catalog, end)}. The paths do not follow it.
                    </p>
                  ) : null}
                </>
              ) : null;
            }
            const through = counts.through(target.node);
            const open = counts.openThrough(target.node);
            const first = counts.firstCaughtAt(target.node);
            return (
              <ObjectNote id={target.node}>
                <p className="gr-facts">
                  On {countLabel(through)} of these {countLabel(counts.total)}{" "}
                  paths
                  {open > 0 ? `, ${countLabel(open)} of them not caught` : ""}
                  {first > 0 ? `, ${countLabel(first)} first caught here` : ""}
                </p>
              </ObjectNote>
            );
          }}
          renderCard={(id, attributes) => (
            <ObjectCard
              id={id}
              {...attributes}
              view={view}
              centre={id === at || id === to}
              current={id === selected}
              caught={counts.firstCaughtAt(id) > 0}
              onPick={onPick}
            />
          )}
        />
      ) : null}
    </div>
  );
}
