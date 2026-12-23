import {
  DATA_STATES,
  type DataCounts,
  type DataState,
} from "@/lib/explorer/coverage-data";

export const DATA_LABELS: Record<DataState, string> = {
  ready: "Complete",
  partial: "Partial",
  missing: "Missing",
  unknown: "Not stated",
};

/** Whether some signals have their data: a square for each kind, with how many. */
export function DataBar({ counts }: { counts: DataCounts }) {
  return (
    <span className="cvg-data">
      {DATA_STATES.flatMap((state) =>
        counts[state] ? (
          <span key={state} data-state={state}>
            <i />
            {counts[state]} {DATA_LABELS[state].toLowerCase()}
          </span>
        ) : (
          []
        ),
      )}
    </span>
  );
}
