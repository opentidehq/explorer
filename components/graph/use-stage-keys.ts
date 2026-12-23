"use client";

import { useEffect, useEffectEvent, type RefObject } from "react";
import { ZOOM_STEP } from "@/components/graph/stage-controls";
import { useExplorerStore } from "@/components/shell/explorer-state";
import { ARROWS, type Direction } from "@/lib/graph/walk";

/** One key of the whole view, wherever its focus is, but not where something is typed. */
export function useViewKey(key: string, onPress: () => void): void {
  const store = useExplorerStore();
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const { target } = event;
    if (
      event.key !== key ||
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      store.get().overlay ||
      (target instanceof Element && target.matches("input, textarea, select"))
    ) {
      return;
    }
    event.preventDefault();
    onPress();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}

/**
 * The graph's keys. They work while the focus is on the graph, and also while nothing has it:
 * after a click on the ground, or on arriving in the view.
 */
export function useStageKeys(
  host: RefObject<HTMLElement | null>,
  keys: {
    onArrow: (direction: Direction) => void;
    onZoom: (factor: number) => void;
    onFit: () => void;
    onKey?: (key: string) => boolean;
  },
): void {
  const store = useExplorerStore();
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const { activeElement } = document;
    const here =
      !activeElement ||
      activeElement === document.body ||
      activeElement.id === "view" ||
      host.current?.contains(activeElement);
    if (
      !here ||
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      store.get().overlay
    ) {
      return;
    }
    const { key } = event;
    const direction = ARROWS[key];
    if (direction) keys.onArrow(direction);
    else if (key === "+" || key === "=") keys.onZoom(ZOOM_STEP);
    else if (key === "-" || key === "_") keys.onZoom(1 / ZOOM_STEP);
    else if (key === "0") keys.onFit();
    else if (!keys.onKey?.(key)) return;
    event.preventDefault();
  });
  useEffect(() => {
    // Before the shell's own keys (use-shortcuts.ts), which leave alone what is taken here.
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, []);
}
