import type { Catalog } from "@/lib/explorer/catalog";
import { openObject, searchView, type Route } from "@/lib/explorer/route";
import { resolveObjectTechniques } from "@/lib/graph/attack-mapping";
import { formatVocabDisplayName } from "@/lib/opentide/vocab";
import { TYPE_LABELS } from "@/lib/opentide/type-names";
import { searchCatalog } from "@/lib/search/engine";
import { parseFilterTokens } from "@/lib/search/filters";
import { foldText } from "@/lib/search/text";

export interface PaletteEntry {
  key: string;
  label: string;
  note: string;
  /** What opening it changes in the window. */
  to: Partial<Route>;
}

export interface PaletteSection {
  title: string;
  entries: PaletteEntry[];
}

const OBJECT_LIMIT = 8;
const TECHNIQUE_LIMIT = 4;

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

/** What the palette offers for a text: objects, techniques, then a search of everything. */
export function paletteSections(
  catalog: Catalog,
  input: string,
): PaletteSection[] {
  const text = input.trim();
  if (!text) {
    const { rule, objective, threat } = catalog.byType;
    const first = [...rule, ...objective, ...threat].slice(0, OBJECT_LIMIT);
    return first.length
      ? [
          {
            title: rule.length ? "Rules and objectives" : "In this library",
            entries: first.map((summary) => ({
              key: summary.uuid,
              label: summary.name,
              note: TYPE_LABELS[summary.type],
              to: { open: openObject(summary.type, summary.uuid) },
            })),
          },
        ]
      : [];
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
      title: "Open",
      entries: matches.slice(0, OBJECT_LIMIT).map((doc) => ({
        key: doc.uuid,
        label: doc.name,
        note: TYPE_LABELS[doc.type],
        to: { open: openObject(doc.type, doc.uuid) },
      })),
    },
    {
      title: "Techniques",
      entries: named.map(({ id, name, objects }) => ({
        key: id,
        label: name ? `${id} ${name}` : id,
        note: countOf(objects, "object"),
        to: { open: { kind: "technique", id } },
      })),
    },
    {
      title: "In the library",
      entries: matches.length
        ? [
            {
              key: "search",
              label: `Show everything that matches “${text}”`,
              note: countOf(matches.length, "object"),
              to: { view: searchView(text), open: null },
            },
          ]
        : [],
    },
  ];
  return sections.filter(({ entries }) => entries.length);
}
