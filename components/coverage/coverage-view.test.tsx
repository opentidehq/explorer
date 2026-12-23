import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { CoverageView } from "@/components/coverage/coverage-view";
import { TechniquePane } from "@/components/coverage/technique-pane";
import {
  ExplorerProvider,
  useExplorer,
} from "@/components/shell/explorer-state";
import { buildCatalog } from "@/lib/explorer/catalog";
import { hrefFor } from "@/lib/explorer/route";
import {
  makeGraphFixtureBundle,
  OBJECTIVE_ID,
  THREAT_ID,
} from "@/lib/graph/test-fixtures";
import type { VocabIndex } from "@/lib/opentide/vocab";

const GAP_ID = "aaaaaaaa-0000-4000-8000-000000000001";

const VOCAB: VocabIndex = {
  "att&ck": {
    T1195: { name: "Supply Chain Compromise", stages: ["Initial Access"] },
    "T1195.001": {
      name: "Supply Chain Compromise: Compromise Software Dependencies",
      stages: ["Initial Access"],
    },
    T1078: {
      name: "Valid Accounts",
      stages: ["Initial Access", "Persistence"],
      description: "Adversaries may obtain **credentials**.",
    },
    T1566: { name: "Phishing", stages: ["Initial Access"] },
    T1626: {
      name: "Mobile : Abuse Elevation Control Mechanism",
      stages: ["Persistence"],
    },
  },
};

/** T1195.001 is detected, T1078 is a gap, T1566 is in ATT&CK only. */
function fixture() {
  const bundle = makeGraphFixtureBundle();
  const body = {
    name: "Stolen credentials",
    metadata: { uuid: GAP_ID, schema: "threat::1.0" },
    threat: { "att&ck": ["T1078"] },
  };
  bundle.models.threat[GAP_ID] = body;
  bundle.flatIndex[GAP_ID] = body;
  bundle.summaries.push({
    uuid: GAP_ID,
    type: "threat",
    name: body.name,
    techniques: ["T1078"],
    actors: [],
    relatedCount: 0,
    platforms: [],
  });
  return buildCatalog(bundle, VOCAB, null);
}

function Window() {
  const { view, open } = useExplorer((s) => s.route);
  const sequence = useExplorer((s) => s.sequence);
  return (
    <>
      {view.page === "coverage" ? <CoverageView view={view} /> : null}
      {open?.kind === "technique" ? (
        <aside aria-label="Details">
          <TechniquePane key={open.id} id={open.id} />
        </aside>
      ) : null}
      <p data-testid="address">{hrefFor({ view, open })}</p>
      <p data-testid="sequence">{sequence.join(" ")}</p>
    </>
  );
}

function show(address = "/coverage/") {
  window.history.replaceState(null, "", address);
  return render(
    <ExplorerProvider catalog={fixture()}>
      <Window />
    </ExplorerProvider>,
  );
}

const address = () => screen.getByTestId("address").textContent;
const tactic = (name: string) => screen.getByRole("region", { name });
const press = (name: RegExp | string) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => window.history.replaceState(null, "", "/"));

describe("the matrix", () => {
  it("shows what the library names, with how each tactic stands", () => {
    show();
    const access = tactic("Initial Access");
    expect(within(access).getByRole("heading").textContent).toBe(
      "Initial Access1 of 2",
    );
    expect(
      within(access)
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-label")),
    ).toEqual([
      "Supply Chain Compromise, not in the library",
      "Valid Accounts, 1 threat, nothing detects it",
    ]);
    expect(screen.queryByText("Phishing")).toBeNull();
    // No threat names a mobile technique: that matrix has nothing to say.
    expect(screen.queryByRole("button", { name: "Mobile" })).toBeNull();
  });

  it("folds sub-techniques into their technique, and unfolds them", () => {
    show();
    const access = tactic("Initial Access");
    const toggle = within(access).getByRole("button", {
      name: "1 sub-technique of Supply Chain Compromise, 0 gaps",
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(
      within(access)
        .getByRole("link", { name: /^Compromise Software/ })
        .getAttribute("aria-label"),
    ).toContain("a rule looks for it");
    press("Sub-techniques");
    press("Sub-techniques");
    expect(
      within(access).queryByRole("link", { name: /^Compromise Software/ }),
    ).toBeNull();
  });

  it("narrows to the gaps, and to a search", () => {
    show();
    press(/^Gaps/);
    expect(screen.queryByText(/Supply Chain/)).toBeNull();
    press(/^All/);
    expect(screen.getByRole("link", { name: /^Phishing/ })).toBeTruthy();
    const box = screen.getByRole("searchbox");
    expect(box.hasAttribute("data-search")).toBe(true);
    fireEvent.change(box, { target: { value: "t1195.001" } });
    // What only a sub-technique answers opens by itself.
    expect(
      screen.getByRole("link", { name: /^Compromise Software/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Phishing/ })).toBeNull();
    fireEvent.change(box, { target: { value: "nothing like it" } });
    expect(screen.getByText("No technique matches.")).toBeTruthy();
    press("Show all of ATT&CK");
    expect(screen.getByRole("link", { name: /^Phishing/ })).toBeTruthy();
  });

  it("moves with the arrow keys, and takes what is open along", () => {
    show();
    const [first, second] = within(tactic("Initial Access")).getAllByRole(
      "link",
    );
    // An arrow with nothing focused goes into the matrix.
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);
    expect(address()).toBe("/coverage/");
    fireEvent.click(second!);
    expect(address()).toBe("/coverage/?technique=T1078");
    fireEvent.keyDown(second!, { key: "ArrowRight" });
    expect(document.activeElement?.closest("section")).toBe(
      tactic("Persistence"),
    );
    fireEvent.keyDown(second!, { key: "ArrowUp" });
    expect(address()).toBe("/coverage/?technique=T1195");
    fireEvent.keyDown(first!, { key: " " });
    expect(
      screen.getByRole("link", { name: /^Compromise Software/ }),
    ).toBeTruthy();
  });

  it("leaves a click for a new tab to the browser", () => {
    show();
    const link = screen.getByRole("link", { name: /^Supply Chain/ });
    expect(link.getAttribute("href")).toBe("/coverage/?technique=T1195");
    fireEvent.click(link, { ctrlKey: true });
    expect(address()).toBe("/coverage/");
  });
});

describe("the list", () => {
  it("ranks the gaps, and shows a tactic from its heading", () => {
    show();
    press("List");
    const table = screen.getByRole("table", { name: "Enterprise techniques" });
    const rows = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent);
    expect(rows()).toEqual([
      "T1078 Valid AccountsInitial Access, Persistence1",
    ]);
    press("Matrix");
    // The matrix keeps its own choice of what is shown.
    expect(screen.getByRole("link", { name: /^Supply Chain/ })).toBeTruthy();
    fireEvent.click(
      within(tactic("Initial Access")).getByRole("button", {
        name: /Initial Access/,
      }),
    );
    expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe(
      "initial-access",
    );
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });
});

describe("the technique pane", () => {
  it("says what the library has for a technique, and lists it for j and k", () => {
    show("/coverage/?technique=T1195.001");
    const pane = screen.getByRole("complementary");
    expect(within(pane).getByRole("heading", { level: 1 }).textContent).toBe(
      "Supply Chain Compromise: Compromise Software Dependencies",
    );
    expect(pane.textContent).toContain("1 threat uses it.");
    expect(
      within(pane)
        .getByRole("link", { name: "Shai-Hulud" })
        .getAttribute("href"),
    ).toBe(`/threats/${THREAT_ID}/?in=coverage`);
    expect(
      within(pane)
        .getByRole("link", { name: /attack\.mitre\.org/ })
        .getAttribute("href"),
    ).toBe("https://attack.mitre.org/techniques/T1195/001/");
    expect(
      within(pane)
        .getByRole("link", { name: "Show in the library" })
        .getAttribute("href"),
    ).toContain("technique%3AT1195.001");
    const sequence = screen.getByTestId("sequence").textContent!.split(" ");
    expect(sequence.slice(0, 2)).toEqual([THREAT_ID, OBJECTIVE_ID]);
    fireEvent.click(
      within(pane).getByRole("link", { name: "Supply Chain Compromise" }),
    );
    expect(address()).toBe("/coverage/?technique=T1195");
    expect(
      within(screen.getByRole("complementary")).getByText(
        "Nothing in this library names it.",
      ),
    ).toBeTruthy();
  });

  it("answers for a technique the vocabulary does not have", async () => {
    await act(async () => show("/coverage/?technique=T0000"));
    expect(screen.getByRole("complementary").textContent).toContain(
      "no such technique",
    );
  });
});
