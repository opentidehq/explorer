import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ExplorerProvider,
  useExplorer,
} from "@/components/shell/explorer-state";
import { SourcePane } from "@/components/visibility/source-pane";
import { VisibilityView } from "@/components/visibility/visibility-view";
import { buildCatalog } from "@/lib/explorer/catalog";
import { makeCoverageLibrary } from "@/lib/explorer/coverage-fixtures";
import { hrefFor } from "@/lib/explorer/route";
import {
  makeGraphFixtureBundle,
  OBJECTIVE_ID,
  RULE_ID,
  SIGNAL_ID,
  SIGNAL_RULE_ID,
} from "@/lib/graph/test-fixtures";
import { VISIBILITY_FIXTURE } from "@/lib/opentide/test-fixtures";
import { normalizeVisibility } from "@/lib/opentide/visibility";

/** The synthetic export, about the objects of the synthetic corpus. */
const EXPORT = JSON.parse(
  JSON.stringify(VISIBILITY_FIXTURE)
    .replaceAll("rule-1", RULE_ID)
    .replaceAll("rule-2", SIGNAL_RULE_ID)
    .replaceAll("objective-1", OBJECTIVE_ID)
    .replaceAll("signal-1", SIGNAL_ID),
) as typeof VISIBILITY_FIXTURE;

function Window() {
  const { view, open } = useExplorer((s) => s.route);
  const sequence = useExplorer((s) => s.sequence);
  return (
    <>
      {view.page === "visibility" ? <VisibilityView view={view} /> : null}
      {open?.kind === "source" ? (
        <aside aria-label="Details">
          <SourcePane key={open.key} sourceKey={open.key} />
        </aside>
      ) : null}
      <p data-testid="address">{hrefFor({ view, open })}</p>
      <p data-testid="sequence">{sequence.join(" ")}</p>
    </>
  );
}

function show(changes: Record<string, unknown> = {}, address = "/visibility/") {
  window.history.replaceState(null, "", address);
  render(
    <ExplorerProvider
      catalog={buildCatalog(
        makeGraphFixtureBundle(),
        {},
        normalizeVisibility({ ...EXPORT, ...changes }),
      )}
    >
      <Window />
    </ExplorerProvider>,
  );
}

const names = () =>
  within(screen.getByRole("table", { name: "Log sources" }))
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getByRole("link").textContent);
const press = (name: RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => window.history.replaceState(null, "", "/"));

describe("VisibilityView", () => {
  it("lists what nobody declared first, with what uses each and the TLP", () => {
    show();
    expect(names()).toEqual([
      "SigninLogs",
      "SecurityEvent",
      "WinEventLog:Security",
      "Contoso_Audit_CL",
    ]);
    expect(screen.getAllByRole("row")[1]!.textContent).toBe(
      "SigninLogsMicrosoft SentinelNot declared–101110",
    );
    expect(screen.getByText("TLP:AMBER")).toBeTruthy();
  });

  it("answers what is not declared, used by nothing, or without columns", () => {
    show();
    press(/^Not declared 1/);
    expect(names()).toEqual(["SigninLogs"]);
    press(/^Used by nothing 1/);
    expect(names()).toEqual(["Contoso_Audit_CL"]);
    press(/^No columns 2/);
    expect(names()).toEqual(["WinEventLog:Security", "Contoso_Audit_CL"]);
  });

  it("narrows to a system and a search, and sorts by its headings", () => {
    show();
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "splunk" },
    });
    expect(names()).toEqual(["WinEventLog:Security"]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    press(/^Log source/);
    expect(names()[0]).toBe("Contoso_Audit_CL");
    press(/^Log source/);
    expect(names()[0]).toBe("WinEventLog:Security");
    expect(
      screen
        .getByRole("columnheader", { name: /^Log source/ })
        .getAttribute("aria-sort"),
    ).toBe("descending");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "administrative" },
    });
    expect(names()).toEqual(["Contoso_Audit_CL"]);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "nowhere" },
    });
    press(/^Show all 4/);
    expect(names()).toHaveLength(4);
  });

  it("explains a library that declares nothing, and still lists what is read", () => {
    show({ present: false, logsources: [], systems: {} });
    expect(names()).toEqual(["SigninLogs"]);
    expect(screen.getByText(/No log source is declared/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Used by nothing/ }),
    ).toBeNull();
  });

  it("says so when there is nothing at all, and when the reads are not known", () => {
    show({
      present: false,
      logsources: [],
      undeclared: [],
      reads_unavailable: "no engine",
    });
    expect(screen.getByText(/no rule here reads one/)).toBeTruthy();
    expect(screen.getByText(/is not known: no engine/)).toBeTruthy();
  });

  it("goes down the table with the arrow keys, with what is open", () => {
    show();
    const [first] = within(screen.getByRole("table")).getAllByRole("link");
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    fireEvent.click(first!);
    fireEvent.keyDown(first!, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("SecurityEvent");
    expect(screen.getByTestId("address").textContent).toBe(
      "/visibility/?source=sentinel%3ASecurityEvent",
    );
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement?.textContent).toBe("Contoso_Audit_CL");
  });
});

const pane = () => screen.getByRole("complementary");

describe("SourcePane", () => {
  it("lists what reads a log source and its columns", () => {
    show({}, "/visibility/?source=sentinel:SecurityEvent");
    expect(pane().textContent).toContain("1 rule depends on it.");
    expect(pane().textContent).toContain("Windows security events.");
    expect(
      within(pane()).getByRole("link", { name: "Direct Objective Rule" }),
    ).toBeTruthy();
    expect(within(pane()).getByRole("cell", { name: "EventID" })).toBeTruthy();
    expect(screen.getByTestId("sequence").textContent).toBe(RULE_ID);
  });

  it("tells a rule that reads it from one through a signal", () => {
    show({}, "/visibility/?source=splunk:WinEventLog:Security");
    expect(
      within(pane()).getByRole("heading", { name: /through a signal/ }),
    ).toBeTruthy();
    expect(pane().textContent).toContain("Signals that name it 1");
    expect(pane().textContent).toContain("None declared");
  });

  it("says that nobody declared one, and where each rule reads it", () => {
    show(
      {
        reads: [
          {
            rule: SIGNAL_RULE_ID,
            system: "sentinel",
            name: "SigninLogs",
            field_path: "configurations.sentinel.query",
          },
        ],
      },
      "/visibility/?source=sentinel:SigninLogs",
    );
    expect(pane().textContent).toContain("nobody declared it");
    expect(pane().textContent).toContain("configurations.sentinel.query");
  });

  it("keeps an id the library lacks as text, and answers for an unknown source", () => {
    show(
      {
        undeclared: [{ system: "", name: "X", rules: ["not-here"] }],
      },
      "/visibility/?source=:X",
    );
    expect(within(pane()).getByText("not-here").tagName).toBe("CODE");
    fireEvent.click(within(pane()).getByRole("link", { name: "Close" }));
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("answers for a log source of no such name", () => {
    show({}, "/visibility/?source=sentinel:Gone");
    expect(pane().textContent).toContain("Nothing in this library declares");
  });
});

function openWithout(address: string) {
  window.history.replaceState(null, "", address);
  render(
    <ExplorerProvider catalog={makeCoverageLibrary()}>
      <Window />
    </ExplorerProvider>,
  );
}
const rows = (name: string) =>
  within(screen.getByRole("table", { name })).getAllByRole("row").slice(1);

describe("without an export", () => {
  it("shows what the signals need, the least covered first", () => {
    openWithout("/visibility/?part=signals");
    const all = rows("What signals need");
    expect(all).toHaveLength(5);
    expect(all.map((row) => row.textContent).join("\n")).toContain(
      "Process events",
    );
  });

  it("shows the undetected threats by whether their data is there", () => {
    openWithout("/visibility/?part=threats");
    expect(
      rows("Undetected threats and their data").map(
        (row) => within(row).getAllByRole("link")[0]!.textContent,
      ),
    ).toEqual(["Charlie", "Foxtrot"]);
    expect(
      screen.getByRole("link", { name: "2 more have no signal" }),
    ).toBeTruthy();
  });
});
