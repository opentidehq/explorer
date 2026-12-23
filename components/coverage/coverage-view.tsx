"use client";

import { CoverageNext } from "@/components/coverage/coverage-next";
import { CoverageQuality } from "@/components/coverage/coverage-quality";
import { CoverageStanding } from "@/components/coverage/coverage-standing";
import { RouteLink, useCatalog } from "@/components/shell/explorer-state";
import { Tabs } from "@/components/ui/tabs";
import { usePaneSequence } from "@/components/ui/use-pane-sequence";
import { objectList } from "@/lib/explorer/coverage-lists";
import {
  COVERAGE_PARTS,
  type CoveragePart,
  type CoverageView as Coverage,
} from "@/lib/explorer/route";

const PARTS: Record<CoveragePart, string> = {
  standing: "Where we stand",
  next: "What next",
  quality: "What we have",
};

/**
 * Coverage of the library's threats: how far detection gets and by what, what to build next,
 * and how sound the detections are that there are. Every number opens the list it counts.
 */
export function CoverageView({ view }: { view: Coverage }) {
  const tabs = (
    <Tabs label="Coverage">
      {COVERAGE_PARTS.map((part) => (
        <RouteLink
          key={part}
          // A part keeps nothing of another's order.
          view={{ ...view, part, sort: null }}
          aria-current={part === view.part ? "page" : undefined}
        >
          {PARTS[part]}
        </RouteLink>
      ))}
    </Tabs>
  );
  switch (view.part) {
    case "standing":
      return (
        <WithLists>
          <CoverageStanding view={view} tabs={tabs} />
        </WithLists>
      );
    case "quality":
      return (
        <WithLists>
          <CoverageQuality view={view} tabs={tabs} />
        </WithLists>
      );
    case "next":
      return <CoverageNext view={view} tabs={tabs} />;
  }
}

/** Previous and next go through the list that is open, or was when an object was opened. */
function WithLists({ children }: { children: React.ReactNode }) {
  const catalog = useCatalog();
  usePaneSequence("coverage", (open) => {
    const list = open.kind === "list" ? objectList(catalog, open.key) : null;
    return list && list.of !== "technique" ? list.ids : [];
  });
  return children;
}
