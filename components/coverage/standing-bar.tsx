import { barParts, detectedOf } from "@/lib/explorer/coverage-breakdown";
import type {
  Standing,
  StandingCounts,
} from "@/lib/explorer/coverage-standing";

export const STANDING_LABELS: Record<Standing, string> = {
  production: "Rule in production",
  rule: "Rule, not in production",
  partial: "Partly covered",
  objective: "Objective, no rule",
  none: "No objective",
};

/**
 * How some threats stand, as one bar: what is detected first, then what is only described,
 * then nothing. `of` is the count a full bar would stand for. The numbers are beside it.
 */
export function StandingBar({
  counts,
  total,
  of = total,
}: {
  counts: StandingCounts;
  total: number;
  of?: number;
}) {
  const parts = barParts(counts);
  return (
    <span
      className="cvg-bar"
      aria-hidden="true"
      title={parts
        .map(({ standing, count }) => `${STANDING_LABELS[standing]}: ${count}`)
        .join("\n")}
    >
      <span style={{ width: `${of ? (100 * total) / of : 0}%` }}>
        {parts.map(({ standing, count }) => (
          <i
            key={standing}
            data-standing={standing}
            style={{ flexGrow: count }}
          />
        ))}
      </span>
    </span>
  );
}

export function percent(part: number, whole: number): string {
  if (!whole) return "–";
  const share = (100 * part) / whole;
  // Neither nothing nor everything is to be rounded away.
  if (share > 0 && share < 1) return "<1%";
  if (share > 99 && share < 100) return ">99%";
  return `${Math.round(share)}%`;
}

export function detectedShare(counts: StandingCounts, threats: number): string {
  return percent(detectedOf(counts), threats);
}

/** The colours of the bars, in their order. Only what the library has. */
export function StandingLegend({ counts }: { counts: StandingCounts }) {
  return (
    <ul className="cvg-legend" aria-label="Colours of the bars">
      {barParts(counts).map(({ standing }) => (
        <li key={standing}>
          <i data-standing={standing} />
          {STANDING_LABELS[standing]}
        </li>
      ))}
    </ul>
  );
}
