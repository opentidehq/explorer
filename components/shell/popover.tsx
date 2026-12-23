"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

const ITEMS =
  "a[href], button:not(:disabled), [role=option], [role^=menuitem], [tabindex='0']";

/** The space kept free between a menu and the edge of the window. */
const EDGE = 8;

/** Under the button, and inside the window. */
function place(box: HTMLElement, button: HTMLElement) {
  const anchor = button.getBoundingClientRect();
  const top = anchor.bottom + 4;
  const left = Math.min(
    anchor.left,
    window.innerWidth - box.offsetWidth - EDGE,
  );
  box.style.top = `${top}px`;
  box.style.left = `${Math.max(EDGE, left)}px`;
  box.style.maxHeight = `${window.innerHeight - top - EDGE}px`;
}

/** Arrows, Home and End move the focus along a menu's items. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.target instanceof HTMLInputElement) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEMS)];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const to = {
    ArrowDown: at + 1,
    ArrowUp: at < 0 ? -1 : at - 1,
    Home: 0,
    End: -1,
  }[event.key];
  if (to === undefined || !items.length) return;
  event.preventDefault();
  items.at(to % items.length)?.focus();
}

/**
 * A button and what floats under it. The panel is in the browser's top layer, so no scrolling
 * part cuts it off. It takes the focus when it opens (its `[data-autofocus]`, else its first
 * item), closes on Escape, on a click elsewhere and when the focus leaves, and gives the focus
 * back. On a phone it is a sheet at the bottom of the screen (`.menu` in shell.css).
 */
export function Popover({
  button,
  buttonLabel,
  buttonClass = "btn ghost",
  label,
  className = "",
  children,
}: {
  button: ReactNode;
  /** The button's name, where its content is not one. */
  buttonLabel?: string;
  buttonClass?: string;
  /** What the panel is, to a screen reader. */
  label: string;
  className?: string;
  /** The panel, mounted while it is open. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = () => setOpen(false);

  useLayoutEffect(() => {
    const box = panel.current;
    if (!open || !box || !trigger.current) return;
    box.showPopover?.();
    place(box, trigger.current);
    const first =
      box.querySelector<HTMLElement>("[data-autofocus]") ??
      box.querySelector<HTMLElement>(ITEMS) ??
      box;
    first.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !panel.current?.contains(target) &&
        !trigger.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onResize = () => {
      if (panel.current && trigger.current) {
        place(panel.current, trigger.current);
      }
    };
    const opener = trigger.current;
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("resize", onResize);
    return () => {
      // The panel has gone with the focus in it. A click elsewhere moves it on from here.
      if (document.activeElement === document.body) opener?.focus();
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={buttonClass}
        aria-label={buttonLabel}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || open) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {button}
      </button>
      {open ? (
        // Escape and the arrows, whichever item has the focus.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
        <div
          ref={panel}
          id={id}
          popover="manual"
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          className={`menu ${className}`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              close();
            } else moveFocus(event);
          }}
          onBlur={(event) => {
            const to = event.relatedTarget;
            if (
              to &&
              !event.currentTarget.contains(to) &&
              to !== trigger.current
            ) {
              setOpen(false);
            }
          }}
        >
          {children(close)}
        </div>
      ) : null}
    </>
  );
}
