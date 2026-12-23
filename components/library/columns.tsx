import type { ReactNode } from "react";
import { PlatformLogo } from "@/components/platform-logo";
import type { Catalog } from "@/lib/explorer/catalog";
import type { LibraryRow } from "@/lib/explorer/library";
import type { LibraryView, SortKey } from "@/lib/explorer/route";
import { resolveObjectTechniques } from "@/lib/graph/attack-mapping";
import {
  childs,
  getType,
  parents,
  signalObjective,
} from "@/lib/opentide/graph";
import { platformLabel } from "@/lib/opentide/platforms";
import { TYPE_LABELS } from "@/lib/opentide/type-names";
import type { ObjectType } from "@/lib/opentide/types";

/** What stands beside an object's name, for each type and as far as there is room for it. */
export interface Column {
  key: string;
  label: string;
  /** A grid track: `90px`, `minmax(0, 1.2fr)`. */
  track: string;
  /** The list's width from which the column is shown. */
  from: number;
  sort?: SortKey;
  cell: (row: LibraryRow, catalog: Catalog) => ReactNode;
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** `18 Jun 2026` for `2026-06-18`. */
function dayLabel(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const name = MONTHS[(month ?? 0) - 1];
  return name ? `${date} ${name} ${year}` : day;
}

/** Several values on one line, all of them on hover. */
function several(values: readonly string[], all = values): ReactNode {
  return <span title={all.join("\n")}>{values.join(", ")}</span>;
}

const changed: Column = {
  key: "changed",
  label: "Changed",
  track: "88px",
  from: 700,
  sort: "changed",
  cell: ({ facts }) =>
    facts.changed ? (
      <time className="num" dateTime={facts.changed}>
        {dayLabel(facts.changed)}
      </time>
    ) : null,
};

function level(label: string): Column {
  return {
    key: "criticality",
    label,
    track: "84px",
    from: 340,
    sort: "criticality",
    cell: ({ facts }) => (
      // The three most pressing levels stand out.
      <span className={facts.rank < 3 ? "lib-pressing" : undefined}>
        {facts.criticality}
      </span>
    ),
  };
}

const stage: Column = {
  key: "stage",
  label: "Kill chain",
  track: "144px",
  from: 860,
  cell: ({ facts }) => several(facts.stages),
};

const techniques: Column = {
  key: "techniques",
  label: "Techniques",
  track: "minmax(0, 200px)",
  from: 980,
  cell: ({ summary }, { graph }) => (
    <span className="lib-ids">
      {several(resolveObjectTechniques(graph, summary))}
    </span>
  ),
};

const surface: Column = {
  key: "surface",
  label: "Surface",
  track: "minmax(0, 220px)",
  from: 1160,
  cell: ({ facts }) =>
    several(
      [...new Set(facts.surfaces.map((path) => path.split("::").at(-1)!))],
      facts.surfaces,
    ),
};

/** By their logos: the names of two would take the room of the object's own. */
const platformLogos: Column = {
  key: "platforms",
  label: "Platforms",
  track: "76px",
  from: 480,
  cell: ({ facts }) => (
    <span className="lib-platforms">
      {facts.platforms.map((platform) => (
        <PlatformLogo key={platform} platform={platform} size={16} />
      ))}
    </span>
  ),
};

/** The names too, once the list is wide enough for them. */
const platformNames: Column = {
  ...platformLogos,
  track: "minmax(0, 320px)",
  from: 1160,
  cell: ({ facts }) => (
    <span className="lib-platforms">
      {facts.platforms.map((platform) => (
        <span key={platform} className="cut" title={platformLabel(platform)}>
          <PlatformLogo platform={platform} size={16} decorative />
          <span className="cut">{platformLabel(platform)}</span>
        </span>
      ))}
    </span>
  ),
};

const status: Column = {
  key: "status",
  label: "Status",
  track: "110px",
  from: 780,
  cell: ({ summary }) =>
    summary.status
      ? summary.status.charAt(0) + summary.status.slice(1).toLowerCase()
      : null,
};

/** How many objects of a type an objective is linked to. */
function linked(label: string, type: ObjectType, up = false): Column {
  return {
    key: `linked-${type}`,
    label,
    track: "64px",
    from: 860,
    cell: ({ summary }, { graph }) => (
      <span className="num">
        {
          (up ? parents : childs)(graph, summary.uuid).filter(
            (id) => getType(graph, id) === type,
          ).length
        }
      </span>
    ),
  };
}

const objective: Column = {
  key: "objective",
  label: "Objective",
  track: "minmax(0, 0.7fr)",
  from: 760,
  cell: ({ summary }, { graph, summaries }) => {
    const id = signalObjective(graph, summary.uuid);
    return id ? several([summaries.get(id)?.name ?? id]) : null;
  },
};

const type: Column = {
  key: "type",
  label: "Type",
  track: "68px",
  from: 420,
  cell: ({ summary }) => TYPE_LABELS[summary.type],
};

/** What a level is called where each type is written. */
export const LEVEL_LABELS: Record<LibraryView["show"], string> = {
  threat: "Criticality",
  objective: "Priority",
  signal: "Severity",
  rule: "Severity",
  all: "Criticality",
};

const COLUMNS: Record<LibraryView["show"], readonly Column[]> = {
  threat: [stage, techniques, surface, level(LEVEL_LABELS.threat), changed],
  objective: [
    linked("Threats", "threat", true),
    linked("Signals", "signal"),
    platformLogos,
    stage,
    level(LEVEL_LABELS.objective),
    changed,
  ],
  signal: [objective, stage, techniques, level(LEVEL_LABELS.signal), changed],
  rule: [
    platformLogos,
    status,
    techniques,
    stage,
    level(LEVEL_LABELS.rule),
    changed,
  ],
  all: [
    type,
    stage,
    techniques,
    platformLogos,
    level(LEVEL_LABELS.all),
    changed,
  ],
};

/** The columns that fit, without the one the headings already say. */
export function columnsFor(
  { show, group }: Pick<LibraryView, "show" | "group">,
  width: number,
): Column[] {
  return COLUMNS[show]
    .map((column) =>
      column === platformLogos && width >= platformNames.from
        ? platformNames
        : column,
    )
    .filter(
      ({ key, from }) =>
        width >= from && (key !== group || group === "criticality"),
    );
}
