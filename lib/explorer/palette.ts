import type { Catalog } from "@/lib/explorer/catalog";
import { hasVisibility } from "@/lib/explorer/coverage-data";
import { detectionOf, type Detection } from "@/lib/explorer/detection";
import {
  graphView,
  inGraph,
  LIBRARY,
  openObject,
  searchView,
  viewNamed,
  type LibraryView,
  type Route,
} from "@/lib/explorer/route";
import { resolveObjectTechniques } from "@/lib/graph/attack-mapping";
import { formatVocabDisplayName } from "@/lib/opentide/vocab";
import { TYPE_LABELS } from "@/lib/opentide/type-names";
import type { BundleObjectSummary } from "@/lib/opentide/types";
import { searchCatalog } from "@/lib/search/engine";
import { parseFilterTokens } from "@/lib/search/filters";
import { foldText } from "@/lib/search/text";
import { getTokenSuggestions } from "@/lib/search/token-autocomplete";

/** What an entry does that is not a change of the window. */
export type PaletteCommand = "copy-link" | "shortcuts";

export interface PaletteEntry {
  key: string;
  label: string;
  note: string;
  /** What stands before it: an object's mark, or the kind of thing it leads to. */
  lead: { mark: Detection } | "go" | "filter" | "search";
  /** What opening it changes in the window, or what it does. */
  to: Partial<Route> | PaletteCommand;
}

export interface PaletteSection {
  title: string;
  entries: PaletteEntry[];
}

const OBJECT_LIMIT = 8;
const TECHNIQUE_LIMIT = 4;
const FILTER_LIMIT = 4;

interface Technique {
  id: string;
  name: string;
  hay: string;
  objects: number;
}

const techniques = new WeakMap<Catalog, Technique[]>();

/** The techniques the library's objects name, the most used first. */
function usedTechniques(catalog: Catalog): Technique[] {
  let list = techniques.get(catalog);
  if (!list) {
    const counts = new Map<string, number>();
    for (const summary of catalog.bundle.summaries) {
      for (const id of new Set(
        resolveObjectTechniques(catalog.graph, summary),
      )) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    list = [...counts]
      .map(([id, objects]) => {
        const term = catalog.vocab["att&ck"]?.[id];
        const name = term ? formatVocabDisplayName(term.name) : "";
        return { id, name, objects, hay: foldText(`${id} ${name}`) };
      })
      .toSorted((a, b) => b.objects - a.objects || a.id.localeCompare(b.id));
    techniques.set(catalog, list);
  }
  return list;
}

export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
}

/** Where to work next: the threats nothing detects, the most critical on top. */
const UNDETECTED: LibraryView = {
  ...LIBRARY,
  query: "detection:none",
  group: "none",
  sort: { key: "criticality", descending: true },
};

function objectEntry(
  catalog: Catalog,
  { uuid, name, type }: Pick<BundleObjectSummary, "uuid" | "name" | "type">,
): PaletteEntry {
  return {
    key: uuid,
    label: name,
    note: TYPE_LABELS[type],
    lead: { mark: detectionOf(catalog.graph, uuid) },
    to: { open: openObject(type, uuid) },
  };
}

/** The object that is open now, and whether its pane covers the view. */
export interface Opened {
  id: string;
  covers: boolean;
}

/** The views, and what else is done from anywhere. */
function commands(catalog: Catalog, about: Opened | null): PaletteEntry[] {
  const nameOf = (id: string) => catalog.summaries.get(id)?.name ?? id;
  const go = (
    key: string,
    label: string,
    to: PaletteEntry["to"],
    note = "",
  ): PaletteEntry => ({ key, label, note, lead: "go", to });
  const undetected = catalog.byType.threat.filter(
    ({ uuid }) => detectionOf(catalog.graph, uuid) === "none",
  ).length;
  return [
    go("library", "Library", { view: LIBRARY, open: null }),
    ...(undetected
      ? [
          go(
            "undetected",
            "Threats without an objective, most critical first",
            { view: UNDETECTED, open: null },
            countOf(undetected, "threat"),
          ),
        ]
      : []),
    go("map", "Library as a map", { view: { ...LIBRARY, layout: "map" } }),
    go("graph", "Graph", { view: viewNamed("graph"), open: null }),
    ...(about
      ? [
          go(
            "in-graph",
            "What is open, in the graph",
            inGraph("around", about.id, about.covers),
            nameOf(about.id),
          ),
          go(
            "paths-through",
            "Attack paths through what is open",
            inGraph("paths", about.id, about.covers),
            nameOf(about.id),
          ),
        ]
      : [
          go("paths", "Attack paths", { view: graphView("paths"), open: null }),
        ]),
    go("attack", "ATT&CK", { view: viewNamed("attack"), open: null }),
    go("coverage", "Coverage", { view: viewNamed("coverage"), open: null }),
    ...(hasVisibility(catalog)
      ? [
          go("visibility", "Visibility", {
            view: viewNamed("visibility"),
            open: null,
          }),
        ]
      : []),
    go("checks", "Checks", { view: viewNamed("checks"), open: null }),
    go("copy-link", "Copy a link to this window", "copy-link"),
    go("shortcuts", "Keyboard shortcuts", "shortcuts"),
  ];
}

/** Filters a text could stand for: an actor by any of its names, a step, a surface. */
function filters(catalog: Catalog, text: string): PaletteEntry[] {
  return getTokenSuggestions(text, text.length, catalog.tokens)
    .suggestions.filter(({ kind }) => kind === "clause")
    .slice(0, FILTER_LIMIT)
    .map(({ insert }) => ({
      key: insert,
      label: insert,
      note: countOf(
        searchCatalog(catalog.search, parseFilterTokens(insert), {
          limit: Number.POSITIVE_INFINITY,
        }).length,
        "object",
      ),
      lead: "filter",
      to: { view: searchView(insert), open: null },
    }));
}

/**
 * What the palette offers for a text: objects, techniques and filters by name, the commands
 * that say it, then a search of everything. Without one, what was open lately and the commands.
 */
export function paletteSections(
  catalog: Catalog,
  input: string,
  recent: readonly string[] = [],
  about: Opened | null = null,
): PaletteSection[] {
  const text = input.trim();
  if (!text) {
    return [
      {
        title: "Recently open",
        entries: recent.flatMap((id) => {
          const summary = catalog.summaries.get(id);
          return summary ? objectEntry(catalog, summary) : [];
        }),
      },
      { title: "Go to", entries: commands(catalog, about) },
    ].filter(({ entries }) => entries.length);
  }

  const matches = searchCatalog(catalog.search, parseFilterTokens(text), {
    stagingIndex: catalog.bundle.stagingIndex,
    limit: Number.POSITIVE_INFINITY,
  });
  const word = foldText(text);
  const named = usedTechniques(catalog)
    .filter(({ hay }) => hay.includes(word))
    .slice(0, TECHNIQUE_LIMIT);

  const sections: PaletteSection[] = [
    {
      title: "Objects",
      entries: matches
        .slice(0, OBJECT_LIMIT)
        .map((doc) => objectEntry(catalog, doc)),
    },
    {
      title: "Techniques",
      entries: named.map(({ id, name, objects }) => ({
        key: id,
        label: name ? `${id} ${name}` : id,
        note: countOf(objects, "object"),
        lead: "go",
        to: { open: { kind: "technique", id } },
      })),
    },
    { title: "Filter the library", entries: filters(catalog, text) },
    {
      title: "Go to",
      entries: commands(catalog, about).filter(({ label }) =>
        foldText(label).includes(word),
      ),
    },
    {
      title: "Search",
      entries: matches.length
        ? [
            {
              key: "search",
              label: `Everything that matches “${text}”`,
              note: countOf(matches.length, "object"),
              lead: "search",
              to: { view: searchView(text), open: null },
            },
            {
              key: "search-graph",
              label: `“${text}” in the graph`,
              note: "",
              lead: "search",
              to: { view: graphView("overview", { query: text }), open: null },
            },
          ]
        : [],
    },
  ];
  return sections.filter(({ entries }) => entries.length);
}
