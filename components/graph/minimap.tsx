"use client";

import { type PointerEvent, type RefObject } from "react";
import type { Box, Point } from "@/lib/graph/geometry";

const WIDTH = 168;
const HEIGHT = 104;
const MARGIN = 6;

/** The whole drawing in its corner: how much smaller it is, and where it starts there. */
function fit(bounds: Box): { scale: number; x: number; y: number } {
  const scale = Math.min(
    (WIDTH - 2 * MARGIN) / Math.max(bounds.width, 1),
    (HEIGHT - 2 * MARGIN) / Math.max(bounds.height, 1),
  );
  return {
    scale,
    x: (WIDTH - bounds.width * scale) / 2 - bounds.x * scale,
    y: (HEIGHT - bounds.height * scale) / 2 - bounds.y * scale,
  };
}

type Marks = { values(): Iterable<Box & { color?: string }> };

/** The marks on their own: they stand still while the frame around what is in sight moves. */
const pictures = new WeakMap<
  Marks,
  { picture: HTMLCanvasElement; ratio: number }
>();

function pictureOf(
  marks: Marks,
  bounds: Box,
  ratio: number,
): HTMLCanvasElement {
  const known = pictures.get(marks);
  if (known?.ratio === ratio) return known.picture;
  const picture = document.createElement("canvas");
  picture.width = WIDTH * ratio;
  picture.height = HEIGHT * ratio;
  const pen = picture.getContext("2d");
  if (pen) {
    pen.scale(ratio, ratio);
    const { scale, x, y } = fit(bounds);
    for (const mark of marks.values()) {
      pen.fillStyle = mark.color ?? "#aebcff";
      pen.fillRect(
        x + mark.x * scale,
        y + mark.y * scale,
        Math.max(1.5, mark.width * scale),
        Math.max(1.5, mark.height * scale),
      );
    }
  }
  pictures.set(marks, { picture, ratio });
  return picture;
}

/** Drawn with the stage, not by React. It hides while everything is in sight anyway. */
export function drawMinimap(
  canvas: HTMLCanvasElement | null,
  marks: Marks,
  {
    bounds,
    sight,
    centre,
  }: {
    bounds: Box;
    /** The part of the drawing on the screen. */
    sight: Box;
    centre: Box | null;
  },
): void {
  if (!canvas) return;
  const whole =
    sight.x <= bounds.x + 1 &&
    sight.y <= bounds.y + 1 &&
    sight.x + sight.width >= bounds.x + bounds.width - 1 &&
    sight.y + sight.height >= bounds.y + bounds.height - 1;
  canvas.hidden = whole;
  if (whole) return;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== WIDTH * ratio) {
    canvas.width = WIDTH * ratio;
    canvas.height = HEIGHT * ratio;
  }
  const pen = canvas.getContext("2d");
  if (!pen) return;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.clearRect(0, 0, WIDTH, HEIGHT);
  const { scale, x, y } = fit(bounds);
  const rect = (box: Box) =>
    [
      x + box.x * scale,
      y + box.y * scale,
      Math.max(4, box.width * scale),
      Math.max(4, box.height * scale),
    ] as const;
  pen.drawImage(pictureOf(marks, bounds, ratio), 0, 0, WIDTH, HEIGHT);
  if (centre) {
    pen.fillStyle = "#ffffff";
    pen.fillRect(...rect(centre));
  }
  pen.strokeStyle = "#ffffff";
  pen.lineWidth = 1.5;
  pen.strokeRect(...rect(sight));
}

export function Minimap({
  canvas,
  bounds,
  onGo,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  bounds: Box;
  /** `still`: the pointer is held down, and the drawing follows it. */
  onGo: (place: Point, still: boolean) => void;
}) {
  const go = (event: PointerEvent<HTMLCanvasElement>, still: boolean) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    const { scale, x, y } = fit(bounds);
    onGo(
      {
        x: (event.clientX - left - x) / scale,
        y: (event.clientY - top - y) / scale,
      },
      still,
    );
  };
  return (
    <canvas
      ref={canvas}
      className="gr-minimap"
      // The arrows, the zoom and the list do the same from the keyboard.
      aria-hidden="true"
      style={{ width: WIDTH, height: HEIGHT }}
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        go(event, false);
      }}
      onPointerMove={(event) => {
        if (event.buttons) go(event, true);
      }}
    />
  );
}
