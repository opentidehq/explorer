import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExplorerShell } from "@/components/shell/explorer-shell";
import { ExplorerProvider } from "@/components/shell/explorer-state";
import type { Catalog } from "@/lib/explorer/catalog";
import {
  AXIOS,
  makeCatalog,
  makeLibrary,
  POWERSHELL,
  TICKET,
} from "@/lib/explorer/test-fixtures";

// The frame is tested here, not what it opens.
vi.mock("@/components/object/object-pane", () => ({
  ObjectPane: ({ open }: { open: { id: string } }) => <p>Opened {open.id}</p>,
}));

/** The whole window at an address. */
function openWindow(catalog: Catalog, at = "/") {
  window.history.replaceState(null, "", at);
  return render(
    <ExplorerProvider catalog={catalog}>
      <ExplorerShell />
    </ExplorerProvider>,
  );
}

const address = () => window.location.pathname + window.location.search;

const list = () => screen.findByRole("table", { name: "Library" });
const names = () =>
  [...document.querySelectorAll("[data-row] a")].map((a) => a.textContent);
const press = (key: string, target: Element = document.activeElement!) =>
  act(async () => {
    fireEvent.keyDown(target, { key });
  });
const opened = () =>
  document.querySelector("[data-row] [aria-current=true]")?.textContent;

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("the list", () => {
  it("stands under the kill chain's steps, by name in each", async () => {
    openWindow(makeLibrary());
    await list();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual(["Delivery1", "Execution2", "No kill chain step1"]);
    expect(names()).toEqual([
      "Axios supply chain compromise",
      "Encoded PowerShell",
      "Golden ticket",
      "Zebra",
    ]);
  });

  it("folds a group, and leaves its rows out of the walk", async () => {
    openWindow(makeLibrary());
    await list();
    fireEvent.click(screen.getByRole("button", { name: /Delivery/ }));
    expect(names()).not.toContain("Axios supply chain compromise");
    await press("j", document.body);
    expect(address()).toBe(`/threats/${POWERSHELL}/`);
  });

  it("sorts by a column, and turns round on a second click", async () => {
    openWindow(makeLibrary(), "/?by=none");
    const table = await list();
    const head = within(table).getByRole("columnheader", { name: "Name" });
    fireEvent.click(within(head).getByRole("button"));
    await waitFor(() =>
      expect(head.getAttribute("aria-sort")).toBe("ascending"),
    );
    fireEvent.click(within(head).getByRole("button"));
    await waitFor(() => expect(names()[0]).toBe("Zebra"));
  });

  it("says what is missing and leads on when nothing matches", async () => {
    openWindow(makeLibrary(), "/?q=npm+shell&show=threat");
    const empty = await screen.findByText(/No threats match/);
    expect(
      within(empty.parentElement!).getByRole("link", { name: /Rules/ }),
    ).toBeTruthy();
    fireEvent.click(
      within(empty.parentElement!).getByRole("button", {
        name: "Clear the search",
      }),
    );
    await waitFor(() => expect(names()).toHaveLength(4));
  });

  it("says that a library is empty", async () => {
    openWindow(makeCatalog([]));
    expect(
      await screen.findByText("This library has no threats yet."),
    ).toBeTruthy();
  });
});

describe("walking the list", () => {
  it("opens one object after another with j and k, in one step of Back", async () => {
    openWindow(makeLibrary());
    await list();
    const before = window.history.length;
    await press("j", document.body);
    await press("j", document.body);
    await press("j", document.body);
    expect(opened()).toBe("Golden ticket");
    expect(await screen.findByText(`Opened ${TICKET}`)).toBeTruthy();
    await press("k", document.body);
    expect(opened()).toBe("Encoded PowerShell");
    expect(window.history.length).toBe(before + 1);
    await waitFor(() => expect(address()).toBe(`/threats/${POWERSHELL}/`));
  });

  it("stops at both ends", async () => {
    openWindow(makeLibrary());
    await list();
    await press("j", document.body);
    await press("k", document.body);
    expect(opened()).toBe("Axios supply chain compromise");
  });

  it("walks with the arrows from the list, and leaves them to everything else", async () => {
    openWindow(makeLibrary());
    (await list()).focus();
    await press("ArrowDown");
    expect(opened()).toBe("Axios supply chain compromise");
    // On a link of the bar the arrow is not the list's.
    screen.getAllByRole("link", { name: "ATT&CK" })[0]!.focus();
    await press("ArrowDown");
    expect(opened()).toBe("Axios supply chain compromise");
  });

  it("goes into the pane with Enter, and back to the row with Escape", async () => {
    openWindow(makeLibrary());
    (await list()).focus();
    await press("ArrowDown");
    const row = await screen.findByRole("link", {
      name: "Axios supply chain compromise",
      current: true,
    });
    await waitFor(() => expect(document.activeElement).toBe(row));
    // Enter on a link is a click without a pointer.
    fireEvent.click(row, { detail: 0 });
    expect(document.activeElement?.id).toBe("pane");
    await press("Escape");
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(
        "Axios supply chain compromise",
      ),
    );
    expect(screen.queryByRole("complementary", { name: "Details" })).toBeNull();
    // And on from there.
    await press("j");
    expect(opened()).toBe("Encoded PowerShell");
  });

  it("keeps the row that Tab stops at to one", async () => {
    openWindow(makeLibrary(), `/threats/${TICKET}/`);
    await list();
    const stops = [...document.querySelectorAll("[data-row] a")].filter(
      (a) => a.getAttribute("tabindex") === "0",
    );
    expect(stops.map((a) => a.textContent)).toEqual(["Golden ticket"]);
  });
});

describe("filters", () => {
  it("are the search's clauses, whichever of the two writes them", async () => {
    openWindow(makeLibrary());
    await list();
    fireEvent.click(screen.getByRole("button", { name: "No objective 2" }));
    await waitFor(() => expect(names()).toEqual(["Golden ticket", "Zebra"]));
    expect(box().value).toBe("detection:none");
    fireEvent.change(box(), { target: { value: "detection:rule" } });
    await waitFor(() =>
      expect(names()).toEqual(["Axios supply chain compromise"]),
    );
    expect(
      screen
        .getByRole("button", { name: /^Has a rule/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("are named as the library writes them, however they were typed", async () => {
    openWindow(makeLibrary(), "/?q=stage:execution");
    await list();
    expect(
      screen.getByRole("button", { name: "Kill chain Execution" }),
    ).toBeTruthy();
  });

  it("take several values from a menu, widen with each, and go at once", async () => {
    openWindow(makeLibrary());
    await list();
    fireEvent.click(screen.getByRole("button", { name: "Kill chain" }));
    const menu = await screen.findByRole("listbox", { name: "Kill chain" });
    fireEvent.click(within(menu).getByRole("option", { name: "Delivery 1" }));
    await waitFor(() => expect(names()).toHaveLength(1));
    fireEvent.click(within(menu).getByRole("option", { name: "Execution 2" }));
    await waitFor(() => expect(names()).toHaveLength(3));
    expect(
      screen.getByRole("button", { name: "Kill chain Delivery +1" }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove the kill chain filter" }),
    );
    await waitFor(() => expect(names()).toHaveLength(4));
  });

  it("work by keyboard, and leave a value out with Alt", async () => {
    openWindow(makeLibrary());
    await list();
    fireEvent.click(screen.getByRole("button", { name: "Kill chain" }));
    const menu = await screen.findByRole("listbox", { name: "Kill chain" });
    expect(document.activeElement).toBe(menu);
    await press("ArrowDown");
    await act(async () => {
      fireEvent.keyDown(menu, { key: "Enter", altKey: true });
    });
    await waitFor(() =>
      expect(names()).toEqual(["Axios supply chain compromise", "Zebra"]),
    );
    await press("Escape");
    expect(screen.queryByRole("listbox", { name: "Kill chain" })).toBeNull();
    expect(document.activeElement?.textContent).toContain("Kill chain");
  });
});

const box = () =>
  screen.getByRole<HTMLInputElement>("combobox", {
    name: "Search and filter the library",
  });

describe("the search box", () => {
  it("is reached with / and lists what is typed as it is typed", async () => {
    openWindow(makeLibrary());
    await list();
    await press("/", document.body);
    expect(document.activeElement).toBe(box());
    fireEvent.change(box(), { target: { value: "ticket" } });
    await waitFor(() => expect(names()).toEqual(["Golden ticket"]));
    await waitFor(() => expect(address()).toBe("/?q=ticket"));
    // One step of Back, however much was typed.
    const steps = window.history.length;
    fireEvent.change(box(), { target: { value: "ticket golden" } });
    await waitFor(() => expect(address()).toBe("/?q=ticket+golden"));
    expect(window.history.length).toBe(steps);
  });

  it("goes to the closest match with Enter", async () => {
    openWindow(makeLibrary());
    await list();
    box().focus();
    fireEvent.change(box(), { target: { value: "axios" } });
    await press("Enter", box());
    await waitFor(() => expect(opened()).toBe("Axios supply chain compromise"));
  });

  it("finishes a value with Enter", async () => {
    openWindow(makeLibrary());
    await list();
    box().focus();
    fireEvent.change(box(), { target: { value: "stage:deliv" } });
    expect(
      await screen.findByRole("option", { name: /Delivery/ }),
    ).toBeTruthy();
    await press("Enter", box());
    expect(box().value.trim()).toBe("stage:Delivery");
    expect(opened()).toBeUndefined();
  });

  it("offers a word as the filter it could be", async () => {
    openWindow(makeLibrary());
    await list();
    box().focus();
    fireEvent.change(box(), { target: { value: "cozy" } });
    fireEvent.click(await screen.findByRole("option", { name: /APT29/ }));
    expect(box().value.trim()).toBe("actor:APT29");
    await waitFor(() =>
      expect(names()).toEqual(["Axios supply chain compromise"]),
    );
  });
});

describe("the map", () => {
  // happy-dom has no size and no canvas: the map stands empty, and still says what it is.
  it("has the list's filters and its keys", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
    openWindow(makeLibrary(), "/?as=map");
    const map = await screen.findByRole("group", { name: /^Map of the/ });
    const marks = () =>
      [...map.querySelectorAll(".map-name")].map((a) => a.textContent);
    await waitFor(() => expect(marks()).toHaveLength(4));
    // The keys follow the map's order, which is set once it is drawn.
    await act(async () => undefined);
    map.focus();
    await press("ArrowDown", map);
    expect(map.querySelector(".map-name[aria-current=true]")?.textContent).toBe(
      "Axios supply chain compromise",
    );
    await waitFor(() => expect(address()).toBe(`/threats/${AXIOS}/?as=map`));
    // To the side: the column beside it.
    await press("ArrowRight", map);
    expect(
      map.querySelector(".map-name[aria-current=true]")?.textContent,
    ).toMatch(/PowerShell|ticket/);
    // A heading narrows the map to its group.
    fireEvent.click(within(map).getByRole("link", { name: /^Execution/ }));
    await waitFor(() => expect(marks()).toHaveLength(2));
    await press("m", map);
    expect(await list()).toBeTruthy();
  });
});
