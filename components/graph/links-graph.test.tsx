import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LinksGraph } from "@/components/graph/links-graph";
import { ExplorerProvider } from "@/components/shell/explorer-state";
import { chained, idOf } from "@/lib/graph/graph-fixtures";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const many = ["t3", "t4", "t5", "t6", "t7", "t8"];
const show = (id: string) =>
  render(
    <ExplorerProvider
      catalog={chained(
        ["t1", "t2", "t9", ...many],
        ["t1 > t2", ...many.map((name) => `t2 > ${name}`), "t3 > t4"],
        { o1: { threats: ["t2"], signals: { s1: ["r1"] } } },
      )}
    >
      <LinksGraph id={idOf(id)} />
    </ExplorerProvider>,
  );

describe("the small graph over the links of an object", () => {
  it("draws its own neighbours, a few of each kind, as links to them", () => {
    show("t2");
    const graph = screen.getByRole("region", { name: "Its neighbours" });
    const links = within(graph).getAllByRole("link");
    expect(links.map((a) => a.textContent!.split(",")[0])).toEqual([
      "t2",
      "t1",
      "t3",
      "t4",
      "t5",
      "Objectiveo1",
    ]);
    expect(links[1]!.getAttribute("href")).toBe(`/threats/${idOf("t1")}/`);
    expect(within(graph).getByRole("button").textContent).toBe("3 more");
  });

  it("is not there when nothing is linked", () => {
    show("t9");
    expect(screen.queryByRole("region")).toBeNull();
  });
});
