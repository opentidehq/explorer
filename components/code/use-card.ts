import { useCallback, useEffect, useRef, useState } from "react";

/** How long the pointer rests on something before its card opens. */
export const HOVER_DELAY = 250;
/** Time to move the pointer from a token onto its card. */
const LEAVE_DELAY = 150;

/**
 * The state of one hover card. `open` asks for it after a delay, and its answer is dropped
 * when something newer was asked for or the card was closed meanwhile.
 */
export function useCard<T>() {
  const [card, setCard] = useState<T | null>(null);
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const request = useRef(0);

  const keep = useCallback(() => clearTimeout(closing.current), []);
  const close = useCallback(() => {
    clearTimeout(opening.current);
    clearTimeout(closing.current);
    request.current++;
    setCard(null);
  }, []);
  const closeSoon = useCallback(() => {
    clearTimeout(opening.current);
    clearTimeout(closing.current);
    closing.current = setTimeout(close, LEAVE_DELAY);
  }, [close]);
  const open = useCallback(
    (make: () => T | null | Promise<T | null>, delay: number) => {
      clearTimeout(opening.current);
      clearTimeout(closing.current);
      opening.current = setTimeout(async () => {
        const id = ++request.current;
        const made = await make();
        if (id === request.current) setCard(() => made);
      }, delay);
    },
    [],
  );

  useEffect(
    () => () => {
      clearTimeout(opening.current);
      clearTimeout(closing.current);
      request.current++;
    },
    [],
  );

  // The card sits where its anchor was: any scroll closes it, but its own.
  const shown = card !== null;
  useEffect(() => {
    if (!shown) return;
    const onScroll = ({ target }: Event) => {
      if (target instanceof Element && target.closest("[data-floating-card]")) {
        return;
      }
      close();
    };
    const options = { capture: true, passive: true };
    window.addEventListener("scroll", onScroll, options);
    return () => window.removeEventListener("scroll", onScroll, options);
  }, [shown, close]);

  return { card, open, keep, close, closeSoon };
}
