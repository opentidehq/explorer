/** Waits for the browser to be idle (or a tick, where there is no idle callback). */
export function idle(): Promise<void> {
  return new Promise((resolve) => {
    // Safari has no requestIdleCallback, whatever the DOM types say.
    if (typeof globalThis.requestIdleCallback === "function") {
      requestIdleCallback(() => resolve(), { timeout: 500 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}
