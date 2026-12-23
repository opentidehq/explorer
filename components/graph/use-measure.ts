"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { linesOf } from "@/lib/graph/text";

let pen: CanvasRenderingContext2D | null = null;
/** What was measured before the page's fonts had loaded, and after. */
const early = new Map<string, number>();
const loaded = new Map<string, number>();

function measure(
  text: string,
  font: string,
  widths: Map<string, number>,
): number {
  const key = `${font}|${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    pen ??= document.createElement("canvas").getContext("2d");
    if (pen) {
      pen.font = font;
      width = pen.measureText(text).width;
    } else width = text.length * 7;
    widths.set(key, width);
  }
  return width;
}

/** Widths known so far; when the page's fonts have loaded, all are measured again. */
function useWidths(): Map<string, number> {
  const [widths, setWidths] = useState(early);
  useEffect(() => {
    let gone = false;
    void document.fonts?.ready.then(() => {
      if (!gone) setWidths(loaded);
    });
    return () => {
      gone = true;
    };
  }, []);
  return widths;
}

export interface Measure {
  /** The lines a text takes, in a style such as `500 13px`. */
  lines: (text: string, width: number, style: string) => number;
  width: (text: string, style: string) => number;
}

/** Sizes of text in the page's own font, before it is on the page. */
export function useMeasure(): Measure {
  const widths = useWidths();
  return useMemo(() => {
    const family = getComputedStyle(document.body).fontFamily;
    const width = (text: string, style: string) =>
      measure(text, `${style} ${family}`, widths);
    return {
      width,
      lines: (text, room, style) =>
        linesOf(text, room, (part) => width(part, style)),
    };
  }, [widths]);
}

/** The width of an element in steps, so that dragging the pane's edge does not redraw each pixel. */
export function useRoom(
  element: HTMLElement | null,
  step = 16,
): { width: number; height: number } {
  const value = useSyncExternalStore(
    (changed) => {
      if (!element) return () => {};
      const observer = new ResizeObserver(changed);
      observer.observe(element);
      return () => observer.disconnect();
    },
    () =>
      element
        ? `${Math.floor(element.clientWidth / step) * step},${Math.floor(element.clientHeight / step) * step}`
        : "0,0",
    () => "0,0",
  );
  const [width, height] = value.split(",").map(Number) as [number, number];
  return { width, height };
}
