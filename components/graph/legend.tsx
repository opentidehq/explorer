"use client";

import { TypeMark } from "@/components/graph/object-card";
import {
  CAUGHT,
  CIRCLE,
  OPEN_STROKE,
  PASSED,
  STROKES,
  type Stroke,
} from "@/components/graph/draw";
import { DETECTION_LABELS, DetectionMark } from "@/components/detection-mark";
import { useExplorerActions } from "@/components/shell/explorer-state";
import {
  GRAPH_KINDS,
  type GraphKind,
  type GraphView,
} from "@/lib/explorer/route";
import {
  ORDER_RELATIONS,
  RELATION_LABELS,
  RELATIONS,
  type Relation,
} from "@/lib/graph/relations";
import { DETECTIONS } from "@/lib/explorer/detection";
import { toggleClause } from "@/lib/search/filters";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import { OBJECT_TYPES, type ObjectType } from "@/lib/opentide/types";

const isRelation = (kind: GraphKind): kind is Relation =>
  (RELATIONS as readonly string[]).includes(kind);

const PATH_LINES: ReadonlyArray<[string, Stroke]> = [
  ["Not caught", OPEN_STROKE],
  ["To where it is caught", CAUGHT],
  ["Caught before or after", PASSED],
  ["Closes a circle", CIRCLE],
];

/** A type by its shape in the overview, where marks are too small for more (`drawMark`). */
function ShapeMark({ type }: { type: Exclude<ObjectType, "threat"> }) {
  const d = {
    objective: "M8 2l6 6-6 6-6-6Z",
    signal: "M8 3l6 10.500H2Z",
    rule: "M3 3h10v10H3Z",
  }[type];
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

/** A line as it is drawn. */
function LineMark({ stroke }: { stroke: Stroke }) {
  const { color, width, dash, head } = stroke;
  return (
    <svg
      className="gr-line"
      width="30"
      height="14"
      viewBox="0 0 30 14"
      aria-hidden="true"
    >
      <rect width="30" height="14" rx="2" />
      <path
        d={head === "none" ? "M4 7h22" : "M4 7h17"}
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dash.join(" ") || undefined}
      />
      {head === "none" ? null : (
        <path
          d="M26 7l-6-3.500v7Z"
          fill={head === "form" ? "none" : color}
          stroke={color}
        />
      )}
    </svg>
  );
}

function label(kind: GraphKind): string {
  if (isRelation(kind)) return RELATION_LABELS[kind];
  const plural = TYPE_PLURALS[kind];
  return plural.charAt(0).toUpperCase() + plural.slice(1);
}

/**
 * What the marks and lines mean, each a switch: the legend is the filter. `counts` are what
 * the library has of each, so a kind it has none of is not offered.
 */
export function Legend({
  view,
  counts,
}: {
  view: GraphView;
  counts: ReadonlyMap<GraphKind, number>;
}) {
  const { navigate } = useExplorerActions();
  const kinds = GRAPH_KINDS.filter(
    (kind) =>
      (counts.get(kind) ?? 0) > 0 &&
      // Paths are made of threats and of the links that give them a direction.
      (view.mode !== "paths" ||
        (isRelation(kind) && ORDER_RELATIONS.has(kind))),
  );
  const toggle = (kind: GraphKind) =>
    navigate(
      {
        view: {
          ...view,
          hide: view.hide.includes(kind)
            ? view.hide.filter((other) => other !== kind)
            : GRAPH_KINDS.filter(
                (other) => other === kind || view.hide.includes(other),
              ),
        },
      },
      { replace: true },
    );
  const switches = (list: readonly GraphKind[], name: string) =>
    list.length ? (
      <div className="gr-switches" role="group" aria-label={name}>
        {list.map((kind) => {
          const on = !view.hide.includes(kind);
          return (
            <button
              key={kind}
              type="button"
              className="gr-switch"
              aria-pressed={on}
              title={`${on ? "Hide" : "Show"}: ${label(kind).toLowerCase()}`}
              onClick={() => toggle(kind)}
            >
              {isRelation(kind) ? (
                <LineMark stroke={STROKES[kind]} />
              ) : kind === "threat" ? (
                <DetectionMark state="none" decorative />
              ) : view.mode === "overview" ? (
                <ShapeMark type={kind} />
              ) : (
                <TypeMark type={kind} />
              )}
              {label(kind)}
            </button>
          );
        })}
      </div>
    ) : null;
  return (
    <>
      {switches(
        kinds.filter((kind): kind is ObjectType =>
          (OBJECT_TYPES as readonly string[]).includes(kind),
        ),
        "Objects shown",
      )}
      {switches(kinds.filter(isRelation), "Links shown")}
      {view.mode === "paths" ? (
        <ul
          className="gr-lines"
          aria-label="What the colours of the lines mean"
        >
          {PATH_LINES.map(([text, stroke]) => (
            <li key={text}>
              <LineMark stroke={stroke} />
              {text}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/**
 * In the corner of the drawing: how far detection gets, each a filter that makes its threats
 * stand out.
 */
export function StageKey({ view }: { view: GraphView }) {
  const { navigate } = useExplorerActions();
  return (
    <div className="gr-key" role="group" aria-label="What the colours mean">
      {DETECTIONS.map((state) => {
        const query = toggleClause(view.query, "detection", state);
        return (
          <button
            key={state}
            type="button"
            aria-pressed={query.length < view.query.length}
            title={`Find: ${DETECTION_LABELS[state].toLowerCase()}`}
            onClick={() =>
              navigate({ view: { ...view, query } }, { replace: true })
            }
          >
            <DetectionMark state={state} decorative />
            {DETECTION_LABELS[state]}
          </button>
        );
      })}
    </div>
  );
}
