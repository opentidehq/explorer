"use client";

import { DetectionMark, DETECTION_LABELS } from "@/components/detection-mark";
import { PlatformLogo } from "@/components/platform-logo";
import { RouteLink, useCatalog } from "@/components/shell/explorer-state";
import { useMedia, NARROW } from "@/components/shell/use-media";
import type { Measure } from "@/components/graph/use-measure";
import { detectionOf } from "@/lib/explorer/detection";
import { openObject, type GraphView } from "@/lib/explorer/route";
import { TYPE_LABELS } from "@/lib/opentide/type-names";
import type { ObjectType } from "@/lib/opentide/types";

/* The sizes of `.gr-card` in styles/graph.css: a layout needs them before the page has them. */
const NAME = "500 13px";
const CENTRE = "620 14px";
const LINE = 17;
const KIND = 15;
const PADDING = 6;
/** Left of the name its mark, and the space on both sides. */
const BESIDE = 38;
/** What a browser and a canvas may disagree by. */
const SAFE = 2;

export function cardHeight(
  { lines }: Measure,
  name: string,
  type: ObjectType,
  width: number,
  centre = false,
): number {
  const rows = lines(name, width - BESIDE - SAFE, centre ? CENTRE : NAME);
  return (
    rows * LINE +
    2 * PADDING +
    (type === "threat" ? 0 : KIND) +
    (centre ? 6 : 0)
  );
}

/** The marks of the types that are not threats: an aim, what gives it away, and code. */
export function TypeMark({ type }: { type: ObjectType }) {
  const d = {
    threat: "M8 3v6M8 12v.500",
    objective:
      "M8 1.500v3M8 11.500v3M1.500 8h3M11.500 8h3M12 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
    signal: "M1.500 8.500h3l2-5.500 3 10 2-4.500h3",
    rule: "M5.500 4 2 8l3.500 4M10.500 4 14 8l-3.500 4",
  }[type];
  return (
    <svg
      className="gr-type"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

/**
 * An object in the graph. On a wide window it opens beside the graph; on a narrow one, where
 * that would cover the graph, a tap picks it (`onPick`) and its page is one more tap away.
 */
export function ObjectCard({
  id,
  view,
  tabIndex,
  centre = false,
  current = centre,
  caught = false,
  says,
  onPick,
}: {
  id: string;
  /** The view it leaves the graph in. */
  view?: GraphView;
  tabIndex: number;
  /** What the drawing is about. */
  centre?: boolean;
  /** Open beside the graph. */
  current?: boolean;
  /** A path that nothing has caught before is caught here. */
  caught?: boolean;
  /** How it is linked, for a screen reader: `precedes Valid Credentials`. */
  says?: string;
  onPick?: (id: string) => void;
}) {
  const { graph, summaries } = useCatalog();
  const narrow = useMedia(NARROW);
  const summary = summaries.get(id);
  if (!summary) return null;
  const { type, name, platforms } = summary;
  const state = detectionOf(graph, id);
  return (
    <RouteLink
      view={view}
      open={openObject(type, id)}
      className="gr-card"
      data-type={type}
      data-state={state}
      data-centre={centre ? "" : undefined}
      data-caught={caught ? "" : undefined}
      aria-current={current ? "true" : undefined}
      tabIndex={tabIndex}
      draggable={false}
      onClick={(event) => {
        if (!narrow || !onPick || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        onPick(id);
      }}
    >
      {type === "threat" ? (
        <DetectionMark state={state} decorative />
      ) : (
        <TypeMark type={type} />
      )}
      <span className="gr-name">
        {type === "threat" ? null : (
          <span className="gr-kind">
            {TYPE_LABELS[type]}
            {type === "rule"
              ? platforms.map((platform) => (
                  <PlatformLogo
                    key={platform}
                    platform={platform}
                    size={13}
                    decorative
                  />
                ))
              : null}
          </span>
        )}
        {name || id}
        <span className="vh">
          {type === "threat" ? `, threat, ${DETECTION_LABELS[state]}` : ""}
          {says ? `, ${says}` : ""}
        </span>
      </span>
      {caught ? <span className="gr-tag">Caught here</span> : null}
    </RouteLink>
  );
}
