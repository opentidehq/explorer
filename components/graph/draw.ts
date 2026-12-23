import type { Detection } from "@/lib/explorer/detection";
import { pointsOn, type Curve, type Point } from "@/lib/graph/geometry";
import type { Relation } from "@/lib/graph/relations";
import type { ObjectType } from "@/lib/opentide/types";

/** How the graph's links are drawn, on its canvas and in its legend. */

export interface Stroke {
  color: string;
  width: number;
  dash: readonly number[];
  /** At the target: where the attack goes, or what it is a form of. */
  head: "arrow" | "form" | "none";
}

const WHITE = "#ffffff";
const SKY = "#aebcff";
const SUN = "#ffcc00";
/** Nothing on this way catches it. */
const OPEN = "#ff6b5e";
const GROUND = "#001489";

/** On the blue ground: an attack in white, what detects it in yellow, the rest standing back. */
export const STROKES: Record<Relation, Stroke> = {
  precedes: { color: WHITE, width: 1.5, dash: [], head: "arrow" },
  enables: { color: WHITE, width: 1.5, dash: [6, 4], head: "arrow" },
  form: { color: SKY, width: 1.25, dash: [], head: "form" },
  with: { color: SKY, width: 1.5, dash: [1.5, 4], head: "none" },
  detected: { color: SUN, width: 1.5, dash: [], head: "none" },
  partial: { color: SUN, width: 1.5, dash: [6, 4], head: "none" },
};

/** A step of an attack that nothing on its way catches, */
export const OPEN_STROKE: Stroke = {
  color: OPEN,
  width: 1.5,
  dash: [],
  head: "arrow",
};
/** one that arrives where it is caught, */
export const CAUGHT: Stroke = { ...OPEN_STROKE, color: SUN, width: 2 };
/** and one that is only on paths that are caught before or after it. */
export const PASSED: Stroke = { ...OPEN_STROKE, color: SKY };
/** Back to a threat the attack is already past. */
export const CIRCLE: Stroke = { ...PASSED, dash: [2, 5] };

export interface DrawnLink {
  curve: Curve;
  stroke: Stroke;
  /** 0 to 1: how much it stands out. */
  strength: number;
}

const HEAD = 7;
/** Curves in one path. One path of thousands takes a browser twice as long to fill in. */
const TOGETHER = 40;

function trace(pen: CanvasRenderingContext2D, curve: Curve): void {
  pen.moveTo(curve[0]!, curve[1]!);
  for (let at = 2; at + 5 < curve.length; at += 6) {
    pen.bezierCurveTo(
      curve[at]!,
      curve[at + 1]!,
      curve[at + 2]!,
      curve[at + 3]!,
      curve[at + 4]!,
      curve[at + 5]!,
    );
  }
}

function drawHead(
  pen: CanvasRenderingContext2D,
  curve: Curve,
  { color, head }: Stroke,
  scale: number,
): void {
  const points = pointsOn(curve.slice(-8), 8);
  const tip = points.at(-1)!;
  const size = HEAD * scale;
  const from =
    points.findLast(({ x, y }) => Math.hypot(tip.x - x, tip.y - y) > size) ??
    points[0]!;
  const turn = Math.atan2(tip.y - from.y, tip.x - from.x);
  pen.save();
  pen.translate(tip.x, tip.y);
  pen.rotate(turn);
  pen.setLineDash([]);
  pen.beginPath();
  pen.moveTo(0, 0);
  pen.lineTo(-size, -size * 0.55);
  pen.lineTo(-size, size * 0.55);
  pen.closePath();
  pen.fillStyle = head === "form" ? GROUND : color;
  pen.fill();
  if (head === "form") pen.stroke();
  pen.restore();
}

/**
 * Lines of one look are drawn together. `scale` undoes the zoom the pen is under, so that
 * lines keep their width. Without `detail` there are no heads and no dashes: from far away,
 * among thousands, they are not seen but cost as much as the lines.
 */
export function drawLinks(
  pen: CanvasRenderingContext2D,
  links: readonly DrawnLink[],
  scale: number,
  detail: boolean,
): void {
  const looks = new Map<string, DrawnLink[]>();
  for (const link of links) {
    const { color, width, dash } = link.stroke;
    const key = `${color}|${width}|${dash.join()}|${link.strength}`;
    const alike = looks.get(key);
    if (alike) alike.push(link);
    else looks.set(key, [link]);
  }
  // The faint ones first: what matters is on top.
  const ordered = [...looks.values()].toSorted(
    (a, b) => a[0]!.strength - b[0]!.strength,
  );
  for (const alike of ordered) {
    const { stroke, strength } = alike[0]!;
    pen.globalAlpha = strength;
    pen.strokeStyle = stroke.color;
    pen.lineWidth = stroke.width * scale;
    pen.lineCap = stroke.dash.length ? "butt" : "round";
    pen.setLineDash(detail ? stroke.dash.map((n) => n * scale) : []);
    for (let from = 0; from < alike.length; from += TOGETHER) {
      pen.beginPath();
      for (const { curve } of alike.slice(from, from + TOGETHER)) {
        trace(pen, curve);
      }
      pen.stroke();
    }
    if (!detail) continue;
    for (const { curve, stroke: own } of alike) {
      if (own.head !== "none") drawHead(pen, curve, own, scale);
    }
  }
  pen.globalAlpha = 1;
  pen.setLineDash([]);
}

/** An object of the overview: a threat as its detection mark, the others by shape too. */
export function drawMark(
  pen: CanvasRenderingContext2D,
  { x, y }: Point,
  radius: number,
  type: ObjectType,
  state: Detection,
): void {
  pen.lineWidth = Math.max(2, radius * 0.3);
  pen.setLineDash([]);
  pen.beginPath();
  if (type === "threat") pen.arc(x, y, radius, 0, 2 * Math.PI);
  else if (type === "objective") {
    pen.moveTo(x, y - radius * 1.2);
    pen.lineTo(x + radius * 1.2, y);
    pen.lineTo(x, y + radius * 1.2);
    pen.lineTo(x - radius * 1.2, y);
    pen.closePath();
  } else if (type === "signal") {
    pen.moveTo(x, y - radius);
    pen.lineTo(x + radius, y + radius * 0.8);
    pen.lineTo(x - radius, y + radius * 0.8);
    pen.closePath();
  } else pen.rect(x - radius, y - radius, 2 * radius, 2 * radius);
  pen.fillStyle = state === "rule" ? SUN : GROUND;
  pen.fill();
  if (state === "objective" && type === "threat") {
    pen.save();
    pen.fillStyle = SUN;
    pen.beginPath();
    pen.arc(x, y, radius, Math.PI / 2, -Math.PI / 2);
    pen.fill();
    pen.restore();
    pen.beginPath();
    pen.arc(x, y, radius, 0, 2 * Math.PI);
  }
  pen.strokeStyle = state === "none" ? OPEN : type === "threat" ? WHITE : SUN;
  pen.stroke();
}
