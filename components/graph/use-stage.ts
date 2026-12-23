"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { contains, grown, type Box, type Point } from "@/lib/graph/geometry";
import {
  between,
  inSight,
  kept,
  zoomed,
  type Size,
  type Viewport,
  type ZoomRange,
} from "@/lib/graph/viewport";

/** How far a finger or a mouse may tremble before a press is a drag. */
const TREMBLE = 4;
const MOVING = 190;
/** Wheel events this close together are one gesture. */
const GESTURE = 180;
/**
 * More lines than this take a browser longer to draw than one frame lasts. While the reader
 * moves such a drawing its picture is moved; it is drawn anew when it rests, or has come far.
 */
const HEAVY = 1200;
const REST = 90;
const FAR = 160;

export function prefersStill(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export const easeOut = (t: number) => 1 - (1 - t) ** 3;

export interface Stage {
  host: RefObject<HTMLDivElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  /** What is in sight now. Read it in handlers and while drawing, not while rendering. */
  view: RefObject<Viewport>;
  size: Size;
  /** A part of the drawing around what is in sight, and the zoom: what to put on the page. */
  sight: { box: Box; zoom: number };
  /** The reader has moved the drawing: it is not put in the middle for them again. */
  moved: RefObject<boolean>;
  show: (view: Viewport) => void;
  /** The same, on the way there for a moment. */
  glide: (view: Viewport) => void;
  /** Where the reader asked to go: from now on the drawing is theirs to move. */
  goTo: (view: Viewport, still?: boolean) => void;
  /** Another drawing, that nobody has moved yet. */
  settle: () => void;
  zoomBy: (factor: number, at?: Point) => void;
  /** Draw again: something other than the view changed. */
  repaint: () => void;
}

export interface StageOptions {
  bounds: Box;
  zoom: ZoomRange;
  /**
   * Draw the part in sight, and say how many lines that took. The canvas is as large as the
   * view, and empty. Without a pen only what is on top of the canvas moves along.
   */
  paint: (
    pen: CanvasRenderingContext2D | null,
    view: Viewport,
    size: Size,
  ) => number;
  /** Zooms at which other things are on the page: names come and go with every step. */
  everyZoom?: boolean;
}

/** The wheel of a mouse turns in steps; a trackpad slides. */
function isWheel(event: WheelEvent): boolean {
  const steps = Math.abs(
    (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0,
  );
  return (
    event.deltaX === 0 &&
    (event.deltaMode !== 0 || (steps >= 120 && steps % 120 === 0))
  );
}

/**
 * A drawing larger than the window: moved with a drag, a finger, a trackpad or the arrows of
 * its owner, zoomed with a wheel, two fingers, or ctrl and either. The view is not React
 * state, so moving renders nothing; only `sight` is, and it changes when the reader nears its
 * edge.
 */
export function useStage({
  bounds,
  zoom: range,
  paint,
  everyZoom = false,
}: StageOptions): Stage {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<Viewport>({ x: 0, y: 0, zoom: 1 });
  const moved = useRef(false);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [sight, setSight] = useState<Stage["sight"]>({
    box: { x: 0, y: 0, width: 0, height: 0 },
    zoom: 1,
  });
  const latest = useRef({ bounds, range, paint, everyZoom, size, sight });
  useLayoutEffect(() => {
    latest.current = { bounds, range, paint, everyZoom, size, sight };
  });

  const [stage] = useState(() => {
    let frame = 0;
    let gliding = 0;
    let resting = 0;
    /** What the picture on the canvas shows; null when it has to be drawn anew. */
    let picture: { view: Viewport; lines: number } | null = null;
    /** Moves the picture of a heavy drawing, as long as it still fills the view. */
    const slid = (): boolean => {
      const element = canvas.current;
      if (!element || !picture || picture.lines < HEAVY) return false;
      const { x, y, zoom } = view.current;
      const by = zoom / picture.view.zoom;
      const right = x - picture.view.x * by;
      const down = y - picture.view.y * by;
      if (
        by < 0.6 ||
        by > 1.7 ||
        (by === 1 && Math.max(Math.abs(right), Math.abs(down)) > FAR)
      ) {
        return false;
      }
      element.style.transform = `translate(${right}px, ${down}px) scale(${by})`;
      clearTimeout(resting);
      resting = window.setTimeout(repaint, REST);
      return true;
    };
    const draw = () => {
      frame = 0;
      const { size: room, paint: draws, everyZoom: every } = latest.current;
      if (slid()) {
        draws(null, view.current, room);
        return;
      }
      const element = canvas.current;
      let pen: CanvasRenderingContext2D | null = null;
      if (element && room.width) {
        const ratio = window.devicePixelRatio || 1;
        const width = Math.round(room.width * ratio);
        const height = Math.round(room.height * ratio);
        if (element.width !== width || element.height !== height) {
          element.width = width;
          element.height = height;
        }
        pen = element.getContext("2d");
        pen?.setTransform(ratio, 0, 0, ratio, 0, 0);
        pen?.clearRect(0, 0, room.width, room.height);
        element.style.transform = "";
      }
      clearTimeout(resting);
      picture = {
        view: view.current,
        lines: draws(pen, view.current, room),
      };

      const box = inSight(view.current, room);
      const known = latest.current.sight;
      const { zoom } = view.current;
      if (
        !contains(known.box, box) ||
        (every ? zoom !== known.zoom : box.width * 4 < known.box.width)
      ) {
        const next = {
          box: grown(box, Math.max(box.width, box.height) / 3),
          zoom,
        };
        // Known at once: the next frame may come before the page has rendered this one.
        latest.current.sight = next;
        setSight(next);
      }
    };
    const move = () => {
      frame ||= requestAnimationFrame(draw);
    };
    const repaint = () => {
      picture = null;
      move();
    };
    const put = (next: Viewport) => {
      const { bounds: all, size: room } = latest.current;
      view.current = room.width ? kept(next, all, room) : next;
      move();
    };
    const show = (next: Viewport) => {
      cancelAnimationFrame(gliding);
      put(next);
    };
    const glide = (to: Viewport) => {
      cancelAnimationFrame(gliding);
      if (prefersStill()) return put(to);
      const from = view.current;
      const start = performance.now();
      const step = () => {
        const at = Math.min(1, (performance.now() - start) / MOVING);
        put(between(from, to, easeOut(at)));
        if (at < 1) gliding = requestAnimationFrame(step);
      };
      step();
    };
    return {
      repaint,
      show,
      glide,
      goTo(to: Viewport, still = false) {
        moved.current = true;
        if (still) show(to);
        else glide(to);
      },
      settle() {
        moved.current = false;
      },
      zoomBy(factor: number, at?: Point) {
        const { size: room, range: limits } = latest.current;
        moved.current = true;
        show(
          zoomed(
            view.current,
            factor,
            at ?? { x: room.width / 2, y: room.height / 2 },
            limits,
          ),
        );
      },
      stop() {
        cancelAnimationFrame(gliding);
        cancelAnimationFrame(frame);
        clearTimeout(resting);
        frame = 0;
      },
    };
  });

  // The drawing is as large as its place, and drawn again when anything it is made of changes.
  useLayoutEffect(() => {
    const element = host.current!;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setSize((known) =>
        known.width === width && known.height === height
          ? known
          : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      stage.stop();
    };
  }, [stage]);
  useLayoutEffect(() => stage.repaint());

  useEffect(() => {
    const element = host.current!;
    const place = ({ clientX, clientY }: MouseEvent): Point => {
      const { left, top } = element.getBoundingClientRect();
      return { x: clientX - left, y: clientY - top };
    };

    let last = 0;
    let turning = false;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.timeStamp - last > GESTURE) turning = isWheel(event);
      last = event.timeStamp;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      if (event.ctrlKey || event.metaKey || turning) {
        const by = Math.max(-60, Math.min(60, event.deltaY * unit));
        stage.zoomBy(Math.exp(-by * (turning ? 0.0035 : 0.01)), place(event));
        return;
      }
      moved.current = true;
      const { x, y, zoom } = view.current;
      stage.show({
        x: x - event.deltaX * unit,
        y: y - event.deltaY * unit,
        zoom,
      });
    };

    const pressed = new Map<number, Point>();
    let dragging = false;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.target instanceof HTMLButtonElement) {
        return;
      }
      if (!pressed.size) dragging = false;
      pressed.set(event.pointerId, place(event));
    };
    const onMove = (event: PointerEvent) => {
      const from = pressed.get(event.pointerId);
      if (!from) return;
      // Let go outside, before it was a drag that is followed there.
      if (event.pointerType === "mouse" && !event.buttons) return onUp(event);
      const to = place(event);
      if (!dragging) {
        if (Math.hypot(to.x - from.x, to.y - from.y) < TREMBLE) return;
        dragging = true;
        moved.current = true;
        element.setAttribute("data-dragging", "");
        for (const id of pressed.keys()) element.setPointerCapture?.(id);
      }
      const { x, y, zoom } = view.current;
      const other = [...pressed].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const middle = (p: Point) => ({
          x: (p.x + other.x) / 2,
          y: (p.y + other.y) / 2,
        });
        const apart = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y);
        const was = middle(from);
        const is = middle(to);
        stage.show(
          zoomed(
            { x: x + is.x - was.x, y: y + is.y - was.y, zoom },
            apart(to) / Math.max(apart(from), 1),
            is,
            latest.current.range,
          ),
        );
      } else {
        stage.show({ x: x + to.x - from.x, y: y + to.y - from.y, zoom });
      }
      pressed.set(event.pointerId, to);
    };
    const onUp = (event: PointerEvent) => {
      pressed.delete(event.pointerId);
      if (!pressed.size) element.removeAttribute("data-dragging");
    };
    // The click at the end of a drag is not a click on what is under it.
    const onClick = (event: MouseEvent) => {
      if (!dragging) return;
      dragging = false;
      // A finger's drag ends without a click: the next may be the Enter key's.
      if (event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    };

    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", onUp);
    element.addEventListener("pointercancel", onUp);
    element.addEventListener("click", onClick, true);
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", onUp);
      element.removeEventListener("pointercancel", onUp);
      element.removeEventListener("click", onClick, true);
    };
  }, [stage]);

  return { host, canvas, view, moved, size, sight, ...stage };
}
