import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ExplorerProvider,
  useExplorer,
  useExplorerActions,
} from "@/components/explorer/explorer-state";
import {
  ObjectChecks,
  fieldPath,
  severityCounts,
} from "@/components/explorer/inspector/object-checks";
import { ObjectFile } from "@/components/explorer/inspector/object-file";
import { ObjectOverview } from "@/components/explorer/inspector/object-overview";
import { TooltipProvider } from "@/components/ui/tooltip";
import { buildCatalog } from "@/lib/explorer/catalog";
import type { Analysis, Diagnostic } from "@/lib/lsp/protocol";
import {
  RULE_ID,
  SIGNAL_ID,
  makeGraphFixtureBundle,
} from "@/lib/graph/test-fixtures";

const QUERY = "SecurityEvent\n| wherex EventID == 4688";

/** What the fake server answers: set per test. */
const server: {
  available: boolean;
  analysis: (text: string) => Analysis;
  opened: Array<{ uri: string; text: string }>;
} = {
  available: true,
  analysis: () => ({ tokens: [], diagnostics: [] }),
  opened: [],
};

vi.mock("@/lib/lsp/browser", () => ({
  languageServer: async () =>
    server.available
      ? {
          engine: "1.2.0",
          analyse: async (uri: string, _language: string, text: string) => {
            server.opened.push({ uri, text });
            return server.analysis(text);
          },
          hover: async () => null,
        }
      : null,
}));

function finding(
  line: number,
  severity: 1 | 2 | 3 | 4,
  code: string,
  extra: Partial<Diagnostic> = {},
): Diagnostic {
  return {
    message: `${code} message`,
    code,
    severity,
    range: { start: { line, character: 2 }, end: { line, character: 8 } },
    ...extra,
  };
}

function catalog() {
  const bundle = makeGraphFixtureBundle();
  const rule = bundle.flatIndex[RULE_ID]!;
  rule["configurations"] = { sentinel: { status: "PRODUCTION", query: QUERY } };
  const summary = bundle.summaries.find((s) => s.uuid === RULE_ID)!;
  summary.path = "objects/rules/direct-objective-rule.yaml";
  return buildCatalog(bundle, {}, null);
}

function Tabs({ id }: { id: string }) {
  const actions = useExplorerActions();
  const tab = useExplorer((s) => s.inspectorTab);
  const c = useCatalogValue();
  const summary = c.summaries.get(id)!;
  const body = c.bundle.flatIndex[id]!;
  return (
    <div>
      <button type="button" onClick={() => actions.setInspectorTab("checks")}>
        open checks
      </button>
      <output data-testid="tab">{tab}</output>
      {tab === "checks" ? <ObjectChecks summary={summary} body={body} /> : null}
      {tab === "file" ? <ObjectFile summary={summary} body={body} /> : null}
      {tab === "overview" ? (
        <ObjectOverview summary={summary} body={body} />
      ) : null}
    </div>
  );
}

let current = catalog();
function useCatalogValue() {
  return current;
}

function renderObject(id: string) {
  current = catalog();
  return render(
    <TooltipProvider>
      <ExplorerProvider catalog={current} initialId={id}>
        <Tabs id={id} />
      </ExplorerProvider>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  server.available = true;
  server.opened = [];
  server.analysis = () => ({ tokens: [], diagnostics: [] });
});

describe("ObjectChecks", () => {
  it("lists findings worst first, without the workspace's own, and reveals one in the file", async () => {
    let queryLine = -1;
    server.analysis = (text) => {
      queryLine = text
        .split("\n")
        .findIndex((line) => line.includes("| wherex"));
      const column = text.split("\n")[queryLine]!.indexOf("wherex");
      return {
        tokens: [],
        diagnostics: [
          finding(1, 3, "metadata_recommended"),
          finding(queryLine, 1, "kql_unknown_operator", {
            data: { field_path: ["configurations", "sentinel", "query"] },
            range: {
              start: { line: queryLine, character: column },
              end: { line: queryLine, character: column + 6 },
            },
          }),
          finding(5, 2, "platform_not_enabled"),
        ],
      };
    };
    renderObject(RULE_ID);
    fireEvent.click(screen.getByRole("button", { name: "open checks" }));

    const list = await screen.findByRole("region", { name: "Checks" });
    expect(list.textContent).toContain(
      "1 error · 1 info from the opentide 1.2.0 language server",
    );
    const rows = list.querySelectorAll("li");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("kql_unknown_operator");
    expect(rows[0]!.textContent).toContain("configurations.sentinel.query");
    expect(rows[1]!.textContent).toContain("metadata_recommended");
    expect(list.textContent).not.toContain("platform_not_enabled");
    // The object is opened under its file in the corpus.
    expect(server.opened[0]!.uri).toBe(
      "file:///explorer/objects/rules/direct-objective-rule.yaml",
    );

    await act(async () => {
      fireEvent.click(rows[0]!.querySelector("button")!);
    });
    expect(screen.getByTestId("tab").textContent).toBe("file");
    await waitFor(() => {
      const line = document.querySelector(`[data-line='${queryLine}']`);
      expect(line?.classList.contains("lsp-reveal")).toBe(true);
      expect(line?.querySelector(".lsp-diag-error")?.textContent).toBe(
        "wherex",
      );
    });
  });

  it("says when there is nothing to fix", async () => {
    renderObject(RULE_ID);
    fireEvent.click(screen.getByRole("button", { name: "open checks" }));
    expect(
      (await screen.findByRole("region", { name: "Checks" })).textContent,
    ).toContain("No findings");
  });

  it("says when the build has no language server", async () => {
    server.available = false;
    renderObject(RULE_ID);
    fireEvent.click(screen.getByRole("button", { name: "open checks" }));
    expect(
      await screen.findByText(/This build has no language server/),
    ).toBeTruthy();
  });

  it("leaves an embedded signal to its objective", async () => {
    renderObject(SIGNAL_ID);
    fireEvent.click(screen.getByRole("button", { name: "open checks" }));
    expect(await screen.findByText(/part of its objective/)).toBeTruthy();
    expect(server.opened).toEqual([]);
  });
});

describe("the rule's query panel", () => {
  it("shows the findings the server places on the query", async () => {
    server.analysis = (text) => {
      const line = text.split("\n").findIndex((l) => l.includes("| wherex"));
      return {
        tokens: [
          {
            line,
            start: text.split("\n")[line]!.indexOf("wherex"),
            length: 6,
            type: "keyword",
          },
        ],
        diagnostics: [
          {
            message: "unknown",
            severity: 1,
            range: {
              start: {
                line,
                character: text.split("\n")[line]!.indexOf("wherex"),
              },
              end: {
                line,
                character: text.split("\n")[line]!.indexOf("wherex") + 6,
              },
            },
          },
        ],
      };
    };
    renderObject(RULE_ID);
    await waitFor(() => {
      const underlined = document.querySelector(".lsp-diag-error");
      expect(underlined?.textContent).toBe("wherex");
      expect(underlined?.className).toContain("tok-kw");
    });
  });
});

describe("a signal's examples", () => {
  it("opens an example in a language the server knows on its own, without findings", async () => {
    server.analysis = (text) => ({
      tokens: [{ line: 0, start: 0, length: 13, type: "type" }],
      diagnostics: [
        {
          message: "a fragment",
          severity: 1,
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: text.length },
          },
        },
      ],
    });
    const bundle = makeGraphFixtureBundle();
    bundle.flatIndex[SIGNAL_ID]!["examples"] = [
      { language: "KQL", query: "SecurityEvent | take 1" },
      { language: "SQL", query: "select 1" },
    ];
    current = buildCatalog(bundle, {}, null);
    render(
      <TooltipProvider>
        <ExplorerProvider catalog={current} initialId={SIGNAL_ID}>
          <Tabs id={SIGNAL_ID} />
        </ExplorerProvider>
      </TooltipProvider>,
    );
    await waitFor(() => {
      expect(
        document.querySelector("figure[data-lsp='ready'] .tok-type")
          ?.textContent,
      ).toBe("SecurityEvent");
    });
    expect(server.opened).toEqual([
      {
        uri: `inmemory:///explorer/examples/${SIGNAL_ID}/0.kql`,
        text: "SecurityEvent | take 1",
      },
    ]);
    expect(document.querySelector(".lsp-diag")).toBeNull();
    // SQL, which the server does not know, keeps the panel's own highlighter.
    expect(document.querySelectorAll("figure[data-lsp='ready']")).toHaveLength(
      1,
    );
  });
});

describe("helpers", () => {
  it("writes field paths and counts", () => {
    expect(
      fieldPath(finding(0, 1, "x", { data: { field_path: ["a", 0, "b"] } })),
    ).toBe("a[0].b");
    expect(fieldPath(finding(0, 1, "x"))).toBeNull();
    expect(
      severityCounts([
        finding(0, 2, "a"),
        finding(0, 2, "b"),
        finding(0, 4, "c"),
        finding(0, 3, "d"),
      ]),
    ).toBe("2 warnings · 1 info · 1 hint");
  });
});
