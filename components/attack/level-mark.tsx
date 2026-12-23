import { DetectionMark } from "@/components/detection-mark";
import type { CoverageLevel } from "@/lib/graph/attack-columns";

const STATES = { gap: "none", described: "objective", rule: "rule" } as const;

/** A technique's standing, with the library's own marks; an empty one where it has none. */
export function LevelMark({ level }: { level: CoverageLevel }) {
  return level === "none" ? (
    <span className="cov-unused" title="Not in the library" />
  ) : (
    <DetectionMark state={STATES[level]} />
  );
}
