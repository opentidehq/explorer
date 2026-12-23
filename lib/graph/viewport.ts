import { type Box, type Point } from "@/lib/graph/geometry";

/** What part of a drawing is in sight: a place in it is at `place * zoom + (x, y)` on screen. */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface ZoomRange {
  min: number;
  max: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function toScreen({ x, y, zoom }: Viewport, point: Point): Point {
  return { x: point.x * zoom + x, y: point.y * zoom + y };
}

export function toDrawing({ x, y, zoom }: Viewport, point: Point): Point {
  return { x: (point.x - x) / zoom, y: (point.y - y) / zoom };
}

/** The part of the drawing in sight. */
export function inSight(view: Viewport, size: Size): Box {
  const { x, y } = toDrawing(view, { x: 0, y: 0 });
  return {
    x,
    y,
    width: size.width / view.zoom,
    height: size.height / view.zoom,
  };
}

/** Zoomed by a factor, with what is under `at` staying there. */
export function zoomed(
  view: Viewport,
  factor: number,
  at: Point,
  { min, max }: ZoomRange,
): Viewport {
  const zoom = clamp(view.zoom * factor, min, max);
  const by = zoom / view.zoom;
  return {
    x: at.x - (at.x - view.x) * by,
    y: at.y - (at.y - view.y) * by,
    zoom,
  };
}

/** Room at the edges; at the sides also for the handles beside the outermost boxes. */
export const MARGIN: Point = { x: 32, y: 24 };

/** All of a box in the middle of the screen, no larger than `max`. */
export function fitted(
  box: Box,
  size: Size,
  { min, max }: ZoomRange,
  margin: Point = MARGIN,
): Viewport {
  const zoom = clamp(
    Math.min(
      (size.width - 2 * margin.x) / Math.max(box.width, 1),
      (size.height - 2 * margin.y) / Math.max(box.height, 1),
    ),
    min,
    max,
  );
  return centred(
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    size,
    zoom,
  );
}

export function centred(point: Point, size: Size, zoom: number): Viewport {
  return {
    x: size.width / 2 - point.x * zoom,
    y: size.height / 2 - point.y * zoom,
    zoom,
  };
}

/** `on` is well in sight, not at the far edge, up to this part of the screen. */
const WELL_IN = 0.75;

/**
 * The view on something that may be larger than the screen: all of it when it stays legible.
 * Else it is read from its start, as long as `on` is well in sight there, or `on` stands in
 * the middle.
 */
export function legible(
  bounds: Box,
  on: Box,
  size: Size,
  least: number,
): Viewport {
  const all = fitted(bounds, size, { min: 0.01, max: 1 });
  const zoom = Math.max(least, all.zoom);
  /** One axis of it, without an empty edge. */
  const along = (
    start: number,
    length: number,
    own: number,
    ownLength: number,
    room: number,
    margin: number,
  ) => {
    if (length * zoom <= room - 2 * margin) {
      return room / 2 - (start + length / 2) * zoom;
    }
    const middle = (own + ownLength / 2) * zoom;
    const first = margin - start * zoom;
    if (first + middle <= room * WELL_IN) return first;
    return clamp(
      room / 2 - middle,
      room - margin - (start + length) * zoom,
      first,
    );
  };
  return {
    x: along(bounds.x, bounds.width, on.x, on.width, size.width, MARGIN.x),
    y: along(bounds.y, bounds.height, on.y, on.height, size.height, MARGIN.y),
    zoom,
  };
}

/** Moved as little as brings a box into sight, or not at all. */
export function revealing(
  view: Viewport,
  box: Box,
  size: Size,
  margin = 40,
): Viewport {
  const { x, y } = toScreen(view, box);
  const width = box.width * view.zoom;
  const height = box.height * view.zoom;
  const by = (from: number, length: number, room: number) => {
    if (from < margin) return margin - from;
    if (from + length > room - margin) {
      return Math.max(room - margin - from - length, margin - from);
    }
    return 0;
  };
  return {
    x: view.x + by(x, width, size.width),
    y: view.y + by(y, height, size.height),
    zoom: view.zoom,
  };
}

/** Some of the drawing stays in sight, however far it is dragged. */
export function kept(
  view: Viewport,
  bounds: Box,
  size: Size,
  margin = 80,
): Viewport {
  const { zoom } = view;
  return {
    x: clamp(
      view.x,
      margin - (bounds.x + bounds.width) * zoom,
      size.width - margin - bounds.x * zoom,
    ),
    y: clamp(
      view.y,
      margin - (bounds.y + bounds.height) * zoom,
      size.height - margin - bounds.y * zoom,
    ),
    zoom,
  };
}

export function between(from: Viewport, to: Viewport, at: number): Viewport {
  const mix = (a: number, b: number) => a + (b - a) * at;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    zoom: mix(from.zoom, to.zoom),
  };
}
