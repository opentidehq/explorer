export function focusPane() {
  document.getElementById("pane")?.focus();
}

/** The focus is in the pane, or was: closing it leaves the reader nowhere. */
export function leftWithPane(): boolean {
  const { activeElement, body } = document;
  return (
    !activeElement ||
    activeElement === body ||
    activeElement.closest("#pane") !== null
  );
}
