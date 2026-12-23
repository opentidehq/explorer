import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExplorerShell } from "@/components/shell/explorer-shell";
import { ExplorerProvider } from "@/components/shell/explorer-state";
import { buildCatalog, type Catalog } from "@/lib/explorer/catalog";
import { CHECKS } from "@/lib/explorer/coverage-quality";
import {
  ATTACK,
  COVERAGE,
  DIMENSIONS,
  GRAPH_MODES,
  graphView,
  GROUPS,
  hrefFor,
  LIBRARY,
  OBJECT_TABS,
  openObject,
  viewNamed,
  VISIBILITY_PARTS,
  type LibraryView,
  type ObjectTab,
  type Open,
  type Route,
  type View,
} from "@/lib/explorer/route";
import { FIXTURE_VOCAB } from "@/lib/explorer/test-fixtures";
import type { RawExplorerBundle } from "@/lib/opentide/types";

/**
 * A corpus is third-party content: whatever its export holds, every view and every object
 * opens. Here every field that is read is of another type somewhere, ids are the names of
 * things an object inherits, and what is empty is empty in every way it can be.
 */

const JUNK: unknown[] = [null, 7, true, "", "  ", [], {}, [null, 3, {}], "x"];

const FIELDS = [
  "metadata",
  "threat",
  "objective",
  "detection_model",
  "configurations",
  "response",
  "data",
  "references",
  "examples",
  "criticality",
  "severity",
  "status",
  "description",
];

function foreignExport(): RawExplorerBundle {
  const flatIndex: Record<string, unknown> = Object.create(null);
  const summaries: unknown[] = [null, 4, "text", { uuid: 1 }, { type: "rule" }];
  const add = (uuid: string, type: string, body: unknown) => {
    flatIndex[uuid] = body;
    summaries.push({ uuid, type, name: `${type} ${uuid}` });
  };
  JUNK.forEach((junk, i) => {
    for (const type of ["threat", "objective", "signal", "rule"]) {
      add(
        `${type}-${i}`,
        type,
        Object.fromEntries(FIELDS.map((field) => [field, junk])),
      );
    }
  });
  add("__proto__", "threat", {
    criticality: "No such level",
    threat: {
      surface: ["", "::", "::Windows", "OS::", " OS :: Linux "],
      actors: [{ name: "" }, "constructor"],
      killchain: "constructor",
      "att&ck": ["T1059", "constructor", "", "T0000.999"],
      chaining: [{ relation: "__proto__", vector: "constructor" }, "x"],
    },
  });
  add("constructor", "threat", { threat: { surface: "" } });
  add("a|b", "objective", {
    objective: {
      threats: ["__proto__", "constructor", "missing"],
      signals: [{ uuid: "toString", name: 3 }, { reuse: "a|b" }, null],
    },
  });
  add("hasOwnProperty", "rule", {
    detection_model: "a|b",
    status: "PRODUCTION",
    configurations: { constructor: { query: "x" }, elastic: "off", "": {} },
    response: { procedure: { searches: [null, { query: "y" }] } },
  });
  return {
    version: 3,
    generatedAt: "yesterday",
    source: { repository: "javascript:alert(1)", ref: "x" },
    chaining: {
      __proto__: null,
      constructor: { "sequence::succeeds": ["__proto__", "constructor", 4] },
      "a|b": { "": ["constructor"] },
      nobody: 3,
    },
    flatIndex,
    summaries,
  } as unknown as RawExplorerBundle;
}

const libraries: Array<[string, () => Catalog]> = [
  [
    "an export with nothing in it",
    () => buildCatalog({} as RawExplorerBundle, {}),
  ],
  [
    "an export of null",
    () =>
      buildCatalog(
        {
          flatIndex: null,
          summaries: null,
          chaining: null,
          models: null,
          stagingIndex: null,
        } as unknown as RawExplorerBundle,
        {},
      ),
  ],
  ["an export of anything", () => buildCatalog(foreignExport(), FIXTURE_VOCAB)],
];

/** The addresses that could not be drawn, each with why. */
async function failures(
  catalog: Catalog,
  routes: readonly Route[],
): Promise<string[]> {
  const failed: string[] = [];
  for (const route of routes) {
    const why = await drawing(catalog, route);
    if (why) failed.push(`${hrefFor(route)}: ${why}`);
  }
  return failed;
}

async function drawing(catalog: Catalog, route: Route): Promise<string> {
  const address = hrefFor(route);
  window.history.replaceState(null, "", address);
  render(
    <ExplorerProvider catalog={catalog}>
      <ExplorerShell />
    </ExplorerProvider>,
  );
  // The view is loaded, and what it draws once it is measured.
  await waitFor(() =>
    expect(document.querySelector("#view")?.childElementCount).toBeTruthy(),
  );
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
  const failed = screen.queryByText("This part could not be drawn");
  const why = failed?.parentElement?.textContent ?? "";
  cleanup();
  return why;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const show = (view: View, open: Open | null = null): Route => ({ view, open });

describe.each(libraries)("%s", (_name, make) => {
  const catalog = make();

  it("opens in every view", async () => {
    const all: LibraryView = { ...LIBRARY, show: "all" };
    const views: View[] = [
      LIBRARY,
      ...GROUPS.map((group): View => ({ ...all, group })),
      { ...all, layout: "map" },
      { ...all, query: "surface:OS actor:x words" },
      ...GRAPH_MODES.map((mode) => graphView(mode)),
      { ...graphView("overview"), hide: [] },
      ATTACK,
      { ...ATTACK, layout: "list", show: "all" },
      ...DIMENSIONS.map((by): View => ({ ...COVERAGE, by })),
      { ...COVERAGE, by: "surface", across: "platform" },
      { ...COVERAGE, part: "next" },
      ...CHECKS.map((check): View => ({ ...COVERAGE, part: "quality", check })),
      ...VISIBILITY_PARTS.map((part): View => ({ page: "visibility", part })),
      viewNamed("checks"),
    ];
    expect(
      await failures(
        catalog,
        views.map((view) => show(view)),
      ),
    ).toEqual([]);
  }, 60_000);

  it("opens every object, in the graph and beside it", async () => {
    const routes = catalog.bundle.summaries.flatMap(({ uuid, type }) => {
      const at = (tab: ObjectTab) => openObject(type, uuid, { tab });
      return [
        show(graphView("around", { at: uuid }), at("read")),
        show(graphView("paths", { at: uuid })),
        ...OBJECT_TABS.map((tab) => show(viewNamed("checks"), at(tab))),
      ];
    });
    expect(await failures(catalog, routes)).toEqual([]);
  }, 60_000);
});
