import type { Detection } from "@/lib/explorer/detection";

/** What each mark says, short enough for a button and whole enough for a screen reader. */
export const DETECTION_LABELS: Record<Detection, string> = {
  none: "Not detected",
  objective: "Objective, no rule",
  rule: "Has a rule",
};

/**
 * How far detection gets, told by shape as well as colour: an empty red ring, a half-filled
 * one where an objective says what to look for, a full one where a rule looks for it.
 * `decorative` where the words are beside it.
 */
export function DetectionMark({
  state,
  size = 15,
  decorative = false,
}: {
  state: Detection;
  size?: number;
  decorative?: boolean;
}) {
  return (
    <svg
      className="dmark"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": DETECTION_LABELS[state] })}
    >
      {state === "none" ? (
        <circle className="none" cx="8" cy="8" r="5.6" />
      ) : (
        <>
          {state === "rule" ? (
            <circle className="fill" cx="8" cy="8" r="6" />
          ) : (
            <path className="fill" d="M8 2a6 6 0 0 0 0 12Z" />
          )}
          <circle className="ring" cx="8" cy="8" r="6" />
        </>
      )}
    </svg>
  );
}
