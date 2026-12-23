import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChecksView } from "@/components/checks/checks-view";
import {
  ExplorerProvider,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { buildCatalog, type Catalog } from "@/lib/explorer/catalog";
import { hrefFor } from "@/lib/explorer/route";
import {
  makeGraphFixtureBundle,
  OBJECTIVE_ID,
  RULE_ID,
  SIGNAL_ID,
} from "@/lib/graph/test-fixtures";
import type { Analysis, Diagnostic } from "@/lib/lsp/protocol";

const server: {
  available: boolean;
  answers: Record<string, Diagnostic[]>;
  opened: string[];
  /** Held back until it resolves: a check in the middle of its run. */
  hold: Promise<void> | null;
} = { available: true, answers: {}, opened: [], hold: null };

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
            if (server.opened.length > 1) await server.hold;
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

function diag(code: string, severity: 1 | 2 | 3, line = 0): Diagnostic {
  return {
    code,
    severity,
    message: `${code} message`,
    range: { start: { line, character: 0 }, end: { line, character: 1 } },
    data: { field_path: ["name"] },
  };
}

function Window() {
  const { view, open } = useExplorer((s) => s.route);
  const sequence = useExplorer((s) => s.sequence);
  const { stepTo } = useExplorerActions();
  return (
    <>
      {view.page === "checks" ? <ChecksView view={view} /> : null}
      <p data-testid="address">{hrefFor({ view, open })}</p>
      <p data-testid="sequence">{sequence.join(" ")}</p>
      <button type="button" onClick={() => stepTo(sequence.at(-1)!)}>
        Step on
      </button>
    </>
  );
}

const newCatalog = () => buildCatalog(makeGraphFixtureBundle(), {}, null);

async function show(catalog: Catalog = newCatalog(), address = "/checks/") {
  window.history.replaceState(null, "", address);
  await act(async () => {
    render(
      <ExplorerProvider catalog={catalog}>
        <Window />
      </ExplorerProvider>,
    );
  });
  return catalog;
}

const status = () => screen.getByRole("status").textContent;
const finished = () =>
  waitFor(() => expect(status()).toMatch(/checked,|No findings/));
const address = () => screen.getByTestId("address").textContent;
const press = (name: RegExp | string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const rows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent);

beforeEach(() => {
  Object.assign(server, {
    available: true,
    answers: {},
    opened: [],
    hold: null,
  });
  window.localStorage.clear();
});

const TWO = {
  [RULE_ID]: [diag("schema_validation", 1, 6), diag("advice", 3)],
  [OBJECTIVE_ID]: [diag("advice", 3, 2)],
};

describe("ChecksView", () => {
  it("checks every object by itself and groups the findings by code", async () => {
    server.answers = TWO;
    await show();
    await finished();
    expect(status()).toBe(
      `${server.opened.length} objects checked, 1 with errors. opentide 1.2.0`,
    );
    // An embedded signal is checked in its objective's file.
    expect(server.opened.some((uri) => uri.includes(SIGNAL_ID))).toBe(false);
    expect(rows()).toEqual([
      "error: schema_validation1 objectOnly this codeShow in the library",
      "error: Direct Objective Ruleschema_validation messagename7",
      "info: advice2 objectsOnly this codeShow in the library",
      "info: Detect Shai-Huludadvice messagename3",
      "info: Direct Objective Ruleadvice messagename1",
    ]);
    expect(screen.getByTestId("sequence").textContent).toBe(
      `${RULE_ID} ${OBJECTIVE_ID}`,
    );
  });

  it("steps on to an object at the finding it is named for", async () => {
    server.answers = TWO;
    await show();
    await finished();
    fireEvent.click(screen.getByRole("button", { name: "Step on" }));
    expect(address()).toBe(
      `/objectives/${OBJECTIVE_ID}/?in=checks&tab=file&line=3`,
    );
  });

  it("opens a finding in the object's file, at its line", async () => {
    server.answers = TWO;
    await show();
    await finished();
    const [first] = screen.getAllByRole("link", {
      name: "Direct Objective Rule",
    });
    fireEvent.click(first!);
    expect(address()).toBe(`/rules/${RULE_ID}/?in=checks&tab=file&line=7`);
    expect(first!.closest("[role=row]")!.getAttribute("aria-current")).toBe(
      "true",
    );
  });

  it("shows all again from an empty table, whatever emptied it", async () => {
    server.answers = TWO;
    await show();
    await finished();
    const all = rows().length;
    press(/^error: Error 1/);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "nothing is called this" },
    });
    fireEvent.click(await screen.findByRole("button", { name: /^Show all/ }));
    expect(rows()).toHaveLength(all);
  });

  it("filters by severity, by text and by code, and groups by object", async () => {
    server.answers = TWO;
    await show();
    await finished();
    press(/^error: Error 1/);
    expect(rows()).toHaveLength(2);
    press(/^All/);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "shai" },
    });
    expect(rows()).toHaveLength(2);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(
      screen.getAllByRole("link", { name: "Only this code" })[1]!,
    );
    expect(address()).toBe("/checks/?code=advice");
    expect(rows()[0]).toBe("info: advice2 objectsShow in the library");
    fireEvent.click(screen.getByRole("link", { name: /Show every code/ }));
    press("By object");
    expect(rows().map((row) => row!.replace(/message.*/, ""))).toEqual([
      "error: Direct Objective Rule2 findings",
      "error: schema_validation ",
      "info: advice ",
      "info: Detect Shai-Hulud1 finding",
      "info: advice ",
    ]);
    const group = screen.getByRole("button", { name: /2 findings/ });
    fireEvent.click(group);
    expect(group.getAttribute("aria-expanded")).toBe("false");
    expect(rows()).toHaveLength(3);
  });

  it("leads to a code's objects in the library", async () => {
    server.answers = TWO;
    await show();
    await finished();
    expect(
      screen
        .getAllByRole("link", { name: "Show in the library" })[0]!
        .getAttribute("href"),
    ).toContain(encodeURIComponent(`uuid:${RULE_ID}`));
  });

  it("says in one line that a library is clean", async () => {
    await show();
    await finished();
    expect(status()).toBe(
      `No findings in ${server.opened.length} objects. opentide 1.2.0`,
    );
    expect(screen.queryAllByRole("link")).toEqual([]);
  });

  it("keeps the result when the reader leaves and comes back", async () => {
    server.answers = TWO;
    const catalog = await show();
    await finished();
    const checked = server.opened.length;
    cleanup();
    await show(catalog);
    expect(status()).toContain("1 with errors");
    cleanup();
    // Another visit, the same build of the library: from the browser's storage.
    await show();
    expect(status()).toContain("1 with errors");
    expect(server.opened).toHaveLength(checked);
  });

  it("goes on while the reader is elsewhere, and cancels on request", async () => {
    const held: { release?: () => void } = {};
    server.hold = new Promise((resolve) => (held.release = resolve));
    const catalog = await show();
    await waitFor(() => expect(status()).toMatch(/^Checking 1 of/));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      "1",
    );
    cleanup();
    await show(catalog);
    expect(status()).toMatch(/^Checking 1 of/);
    press("Cancel");
    expect(status()).toMatch(/^Stopped after 1 of/);
    await act(async () => held.release?.());
    expect(status()).toMatch(/^Stopped after 1 of/);
    press("Check again");
    await finished();
  });

  it("says when this build has no language server", async () => {
    server.available = false;
    await show();
    expect(status()).toMatch(/no language server/);
  });

  it("moves through the rows, headings included, with the arrow keys", async () => {
    server.answers = TWO;
    await show();
    await finished();
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    const table = screen.getByRole("table");
    expect(document.activeElement).toBe(
      within(table).getByRole("button", { name: /schema_validation/ }),
    );
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.tagName).toBe("A");
    expect(address()).toBe("/checks/");
  });
});
