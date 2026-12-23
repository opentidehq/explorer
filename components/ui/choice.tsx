import type { ReactNode } from "react";
import { CheckIcon } from "@/components/shell/icons";

/** One of several in a menu: only it is on, or, as a `check`, on or off by itself. */
export function Choice({
  on,
  label,
  mark,
  check = false,
  onPick,
}: {
  on: boolean;
  label: string;
  /** What more is said of the one that is on. */
  mark?: ReactNode;
  check?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role={check ? "menuitemcheckbox" : "menuitemradio"}
      aria-checked={on}
      data-autofocus={on && !check ? "" : undefined}
      className="menu-item"
      onClick={onPick}
    >
      <span className="lib-check">{on ? <CheckIcon /> : null}</span>
      {label}
      {on && mark ? <span className="note">{mark}</span> : null}
    </button>
  );
}
