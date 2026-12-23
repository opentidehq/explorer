import { useSyncExternalStore } from "react";

const never = () => () => {};

/** The key that goes with K here: ⌘ on Apple's systems, Ctrl elsewhere. */
export function useModKey(): "⌘" | "Ctrl" {
  return useSyncExternalStore(
    never,
    () => (/Mac|iP(hone|ad)/.test(navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "Ctrl",
  );
}
