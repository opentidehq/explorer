"use client";

import { DetectionMark, DETECTION_LABELS } from "@/components/detection-mark";
import { useCatalog } from "@/components/shell/explorer-state";
import type { Catalog } from "@/lib/explorer/catalog";
import { detectionOf } from "@/lib/explorer/detection";
import {
  linkNotes,
  relationWords,
  type GraphLink,
  type Relation,
} from "@/lib/graph/relations";
import { getType } from "@/lib/opentide/graph";
import { TYPE_LABELS } from "@/lib/opentide/type-names";

export function nameOf({ summaries }: Catalog, id: string): string {
  return summaries.get(id)?.name || id;
}

/** `precedes`, `is a form of and precedes`: the link read from one of its ends. */
export function wordsFrom(
  { graph }: Catalog,
  link: GraphLink,
  from: string,
  shows: (relation: Relation) => boolean = () => true,
): string {
  const types = {
    source: getType(graph, link.source)!,
    target: getType(graph, link.target)!,
  };
  return link.relations
    .filter(shows)
    .map((relation) =>
      relationWords(relation, link.source === from ? "out" : "in", types),
    )
    .join(" and ");
}

/** What is said of one link: the sentence, then its authors' own words. */
export function LinkWords({
  link,
  from = link.source,
  shows,
}: {
  link: GraphLink;
  /** The end it is read from. */
  from?: string;
  shows?: (relation: Relation) => boolean;
}) {
  const catalog = useCatalog();
  const to = link.source === from ? link.target : link.source;
  const notes = linkNotes(catalog, link);
  return (
    <>
      <p>
        <b>{nameOf(catalog, from)}</b> {wordsFrom(catalog, link, from, shows)}{" "}
        <b>{nameOf(catalog, to)}</b>
      </p>
      {notes.map(({ description, written }, i) =>
        description ? (
          <p key={i} className="gr-says">
            {description}
          </p>
        ) : (
          <p key={i} className="gr-says">
            <code>{written}</code>, without a description
          </p>
        ),
      )}
    </>
  );
}

/** What an object is: its type, how far detection gets, and how it is linked. */
export function ObjectNote({
  id,
  link,
  shows,
  children,
}: {
  id: string;
  /** The link that brought it into the picture. */
  link?: GraphLink;
  shows?: (relation: Relation) => boolean;
  children?: React.ReactNode;
}) {
  const catalog = useCatalog();
  const type = getType(catalog.graph, id);
  if (!type) return null;
  const state = detectionOf(catalog.graph, id);
  const facts = catalog.facts.get(id);
  return (
    <>
      {link ? (
        <LinkWords link={link} from={id} shows={shows} />
      ) : (
        <p>
          <b>{nameOf(catalog, id)}</b>
        </p>
      )}
      <p className="gr-facts">
        {type === "rule" ? null : <DetectionMark state={state} decorative />}
        {[
          TYPE_LABELS[type],
          type === "rule" ? null : DETECTION_LABELS[state],
          facts?.stages[0],
          facts?.criticality,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {children}
    </>
  );
}
