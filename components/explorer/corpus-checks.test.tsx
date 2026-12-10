import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CorpusChecks } from "@/components/explorer/corpus-checks";
import {
  ExplorerProvider,
  useExplorer,
  useExplorerActions,
} from "@/components/explorer/explorer-state";
import { TooltipProvider } from "@/components/ui/tooltip";
import { buildCatalog } from "@/lib/explorer/catalog";
import type { Analysis, Diagnostic } from "@/lib/lsp/protocol";
import {
  RULE_ID,
  SIGNAL_ID,
  makeGraphFixtureBundle,
} from "@/lib/graph/test-fixtures";

const server: {
  available: boolean;
  answers: Record<string, Diagnostic[]>;
  opened: string[];
} = { available: true, answers: {}, opened: [] };

vi.mock("@/lib/lsp/browser", () => ({
  languageServer: async () =>
    server.available
      ? {
          engine: "1.2.0",
          ready: Promise.resolve([]),
          failed: null,
          release: () => {},
          analyse: async (uri: string): Promise<Analysis> => {
            server.opened.push(uri);
            const uuid = Object.keys(server.answers).find((id) =>
              uri.includes(id),
            );
            return {
              tokens: [],
              diagnostics: uuid ? server.answers[uuid]! : [],
            };
          },
        }
      : null,
}));

function diag(code: string, severity: 1 | 2 | 3): Diagnostic {
  return {
    code,
    severity,
    message: `${code} message`,
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    data: { field_path: ["name"] },
  };
}

function State() {
  const actions = useExplorerActions();
  const query = useExplorer((s) => s.query);
  const selected = useExplorer((s) => s.selectedId);
  const tab = useExplorer((s) => s.inspectorTab);
  return (
    <>
      <button
        type="button"
        onClick={() => actions.setQuery("type:rule OR type:signal")}
      >
        search
      </button>
      <output data-testid="state">
        {query}|{selected}|{tab}
      </output>
    </>
  );
}

function renderRail() {
  const bundle = makeGraphFixtureBundle();
  const catalog = buildCatalog(bundle, {}, null);
  render(
    <TooltipProvider>
      <ExplorerProvider catalog={catalog}>
        <CorpusChecks n={6} />
        <State />
      </ExplorerProvider>
    </TooltipProvider>,
  );
  return catalog;
}

beforeEach(() => {
  server.available = true;
  server.answers = {};
  server.opened = [];
  window.localStorage.clear();
});

describe("CorpusChecks", () => {
  it("checks every object, groups findings by code and narrows the graph to them", async () => {
    server.answers = {
      [RULE_ID]: [
        diag("schema_validation", 1),
        diag("metadata_recommended", 3),
      ],
    };
    const catalog = renderRail();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check the corpus" }));
    });
    const section = screen.getByRole("region", { name: "checks" });
    await screen.findByText(/objects have findings/);
    expect(section.textContent).toContain(
      `1 of ${server.opened.length} objects have findings.`,
    );
    // Embedded signals are checked with their objective.
    expect(server.opened.some((uri) => uri.includes(SIGNAL_ID))).toBe(false);

    const codes = within(section).getByRole("list", {
      name: "Findings by code",
    });
    const rows = within(codes).getAllByRole("button", { expanded: false });
    expect(rows.map((row) => row.textContent)).toEqual([
      "error: schema_validation1 object",
      "info: metadata_recommended1 object",
    ]);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Show only the objects with schema_validation",
      }),
    );
    expect(screen.getByTestId("state").textContent).toBe(
      `uuid:${RULE_ID} reach:matches||overview`,
    );
    expect(
      screen
        .getByRole("button", {
          name: "Show only the objects with schema_validation",
        })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Show only the objects with schema_validation",
      }),
    );
    expect(screen.getByTestId("state").textContent).toBe("||overview");

    // A search the set replaces comes back when the narrowing is turned off.
    fireEvent.click(screen.getByRole("button", { name: "search" }));
    fireEvent.click(
      screen.getByRole("button", { name: /objects with errors/ }),
    );
    expect(screen.getByTestId("state").textContent).toBe(
      `uuid:${RULE_ID} reach:matches||overview`,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /objects with errors/ }),
    );
    expect(screen.getByTestId("state").textContent).toBe(
      "type:rule OR type:signal||overview",
    );

    fireEvent.click(rows[0]!);
    const name = catalog.summaries.get(RULE_ID)!.name;
    fireEvent.click(
      within(section).getByRole("button", { name: new RegExp(name) }),
    );
    expect(screen.getByTestId("state").textContent).toBe(
      `type:rule OR type:signal|${RULE_ID}|checks`,
    );
  });

  it("brings a stored result back for the same bundle", async () => {
    server.answers = { [RULE_ID]: [diag("schema_validation", 1)] };
    renderRail();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check the corpus" }));
    });
    await screen.findByText(/objects have findings/);
    cleanup();
    server.opened = [];
    renderRail();
    expect(
      await screen.findByText(/1 of \d+ objects have findings/),
    ).toBeTruthy();
    expect(server.opened).toEqual([]);
  });

  it("keeps focus on one button that starts and cancels", async () => {
    renderRail();
    const button = screen.getByRole("button", { name: "Check the corpus" });
    button.focus();
    fireEvent.click(button);
    expect(button.textContent).toBe("Cancel");
    expect(document.activeElement).toBe(button);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.textContent).toBe("Check the corpus");
    expect(screen.queryByText(/objects have findings/)).toBeNull();
  });

  it("says when the build has no language server", async () => {
    server.available = false;
    renderRail();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check the corpus" }));
    });
    expect(await screen.findByText(/no language server/)).toBeTruthy();
  });
});
