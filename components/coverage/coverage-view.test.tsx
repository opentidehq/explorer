import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { CoverageView } from "@/components/coverage/coverage-view";
import { ListPane } from "@/components/coverage/list-pane";
import {
  ExplorerProvider,
  useExplorer,
} from "@/components/shell/explorer-state";
import {
  CHARLIE,
  DELTA,
  makeCoverageLibrary,
} from "@/lib/explorer/coverage-fixtures";
import { hrefFor } from "@/lib/explorer/route";

function Window() {
  const { view, open } = useExplorer((s) => s.route);
  const sequence = useExplorer((s) => s.sequence);
  return (
    <>
      {view.page === "coverage" ? <CoverageView view={view} /> : null}
      {open?.kind === "list" ? (
        <aside aria-label="Details">
          <ListPane key={open.key} listKey={open.key} />
        </aside>
      ) : null}
      <p data-testid="address">{hrefFor({ view, open })}</p>
      <p data-testid="sequence">{sequence.join(" ")}</p>
    </>
  );
}

function show(address: string) {
  window.history.replaceState(null, "", address);
  render(
    <ExplorerProvider catalog={makeCoverageLibrary()}>
      <Window />
    </ExplorerProvider>,
  );
}

const address = () => screen.getByTestId("address").textContent!;
const rows = (name: string | RegExp) =>
  within(screen.getByRole("table", { name })).getAllByRole("row").slice(1);

const names = () =>
  rows("Threats to work on next").map(
    (row) => within(row).getAllByRole("link")[0]!.textContent,
  );

beforeEach(() => window.history.replaceState(null, "", "/"));

describe("where we stand", () => {
  it("opens the threats behind a number, and searches the library for them", () => {
    show("/coverage/");
    fireEvent.click(screen.getByRole("link", { name: /1 no objective/ }));
    expect(new URLSearchParams(address().split("?")[1]).get("list")).toBe(
      "none",
    );
    const pane = within(screen.getByRole("complementary"));
    expect(pane.getByRole("link", { name: /Delta/ })).toBeTruthy();
    expect(screen.getByTestId("sequence").textContent).toBe(DELTA);
    expect(
      pane
        .getByRole("link", { name: "Open in the library" })
        .getAttribute("href"),
    ).toContain("detection%3Anone");
  });

  it("keeps the dimension and the one it is crossed with in the address", () => {
    show("/coverage/");
    fireEvent.click(screen.getByRole("button", { name: "Surface" }));
    expect(address()).toBe("/coverage/?by=surface");
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "stage" },
    });
    expect(address()).toBe("/coverage/?by=surface&across=stage");
    expect(
      screen.getByRole("table", { name: "Threats by surface and kill chain" }),
    ).toBeTruthy();
  });

  it("says a part covered through a shared signal as partial", () => {
    show("/coverage/");
    const execution = rows("Threats by kill chain").find((row) =>
      row.textContent!.startsWith("Execution"),
    )!;
    expect(
      within(execution).getByRole("link", { name: /1 partly/ }),
    ).toBeTruthy();
  });
});

describe("what next", () => {
  it("ranks the undetected threats, and drops a factor", () => {
    show("/coverage/?part=next");
    expect(names()).toEqual(["Charlie", "Delta", "Foxtrot", "Echo"]);
    expect(screen.getByTestId("sequence").textContent).toContain(CHARLIE);
    for (const factor of ["Chained threats", "Actors", "Data at hand"]) {
      fireEvent.click(
        within(screen.getByRole("group", { name: "What counts" })).getByRole(
          "button",
          { name: factor },
        ),
      );
    }
    expect(names()[0]).toBe("Delta");
    expect(address()).toBe("/coverage/?part=next&off=chain%2Cactors%2Cdata");
    expect(
      screen.getByText(/^The score is the sum of criticality and open techn/),
    ).toBeTruthy();
  });
});

describe("what we have", () => {
  it("answers one question at a time, by address", () => {
    show("/coverage/?part=quality");
    const questions = within(
      screen.getByRole("navigation", { name: "Questions" }),
    );
    fireEvent.click(
      questions.getByRole("link", { name: /Rules on one platform only/ }),
    );
    expect(address()).toBe(
      "/coverage/?part=quality&check=single-platform-rules",
    );
    expect(rows("Rules on one platform only")).toHaveLength(2);
  });
});
