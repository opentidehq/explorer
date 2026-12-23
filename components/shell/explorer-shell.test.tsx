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
  makeLibrary,
  POWERSHELL,
  TICKET,
} from "@/lib/explorer/test-fixtures";

// The frame is tested here, not what stands in it.
vi.mock("@/components/object/object-pane", () => ({
  ObjectPane: ({ open }: { open: { id: string } }) => (
    <button type="button">Opened {open.id}</button>
  ),
}));
vi.mock("@/components/attack/attack-view", () => ({
  AttackView: () => <h1>The matrix</h1>,
}));
vi.mock("@/components/checks/checks-view", () => ({
  ChecksView: () => <h1>The findings</h1>,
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

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key,
      ...init,
    });
  });
const pane = () => screen.queryByRole("complementary", { name: "Details" });
const bar = () => within(screen.getByRole("banner"));
const row = (name: string) => screen.findByRole("link", { name });

function narrow(matches: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: matches && query.includes("max-width"),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("the frame", () => {
  it("has a bar, a view and, beside something open, a pane", async () => {
    openWindow(makeLibrary());
    expect(screen.getByRole("main")).toBeTruthy();
    expect(pane()).toBeNull();
    fireEvent.click(await row("Golden ticket"));
    await waitFor(() => expect(pane()).not.toBeNull());
    expect(document.title).toContain("Golden ticket");
    expect(address()).toBe(`/threats/${TICKET}/`);
  });

  it("keeps each view's place while another is shown", async () => {
    openWindow(makeLibrary(), "/?q=ticket");
    fireEvent.click(await row("Golden ticket"));
    fireEvent.click(bar().getByRole("link", { name: "ATT&CK" }));
    expect(await screen.findByText("The matrix")).toBeTruthy();
    expect(pane()).toBeNull();
    // The new view has the focus, as a new page would.
    expect(document.activeElement?.id).toBe("view");
    fireEvent.click(bar().getByRole("link", { name: "Library" }));
    await waitFor(() => expect(pane()).not.toBeNull());
    expect(address()).toBe(`/threats/${TICKET}/?q=ticket`);
  });

  it("starts the view over when its own tab is clicked", async () => {
    openWindow(makeLibrary(), `/threats/${TICKET}/?q=ticket`);
    await row("Golden ticket");
    fireEvent.click(bar().getByRole("link", { name: "Library" }));
    await waitFor(() => expect(address()).toBe("/"));
  });

  it("goes back from a pane that covers a small screen to the view under it", async () => {
    narrow(true);
    openWindow(makeLibrary(), `/threats/${TICKET}/?q=ticket`);
    await screen.findByText(`Opened ${TICKET}`);
    fireEvent.click(bar().getByRole("link", { name: "Library" }));
    await waitFor(() => expect(address()).toBe("/?q=ticket"));
    await waitFor(() => expect(pane()).toBeNull());
  });

  it("follows Back and Forward", async () => {
    openWindow(makeLibrary());
    fireEvent.click(await row("Golden ticket"));
    await waitFor(() => expect(pane()).not.toBeNull());
    act(() => {
      window.history.replaceState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(pane()).toBeNull());
  });

  it("keeps the focus in the pane when what is in it changes", async () => {
    openWindow(makeLibrary(), `/threats/${AXIOS}/`);
    (await screen.findByText(`Opened ${AXIOS}`)).focus();
    await press("j");
    await screen.findByText(`Opened ${POWERSHELL}`);
    expect(document.activeElement).toBe(document.getElementById("pane"));
  });
});

describe("the width of the pane", () => {
  it("is set by the keyboard and kept", async () => {
    const { unmount } = openWindow(makeLibrary(), `/threats/${TICKET}/`);
    const line = await screen.findByRole("separator");
    expect(line.getAttribute("aria-valuenow")).toBe("58");
    fireEvent.keyDown(line, { key: "ArrowLeft" });
    expect(line.getAttribute("aria-valuenow")).toBe("61");
    fireEvent.keyDown(line, { key: "Home" });
    expect(line.getAttribute("aria-valuenow")).toBe("75");
    unmount();
    openWindow(makeLibrary(), `/threats/${TICKET}/`);
    expect(
      (await screen.findByRole("separator")).getAttribute("aria-valuenow"),
    ).toBe("75");
  });
});

describe("the keys", () => {
  it("change the view, and are listed with ?", async () => {
    openWindow(makeLibrary());
    await row("Golden ticket");
    await press("3");
    expect(await screen.findByText("The matrix")).toBeTruthy();
    await press("?");
    expect(
      screen.getByRole("dialog", { name: "Keyboard shortcuts" }),
    ).toBeTruthy();
  });

  it("are left alone while something is typed, or held with a modifier", async () => {
    openWindow(makeLibrary());
    await row("Golden ticket");
    screen
      .getByRole("combobox", { name: "Search and filter the library" })
      .focus();
    await press("3");
    await press("j");
    expect(address()).toBe("/");
    (document.activeElement as HTMLElement).blur();
    await press("j", { ctrlKey: true });
    expect(pane()).toBeNull();
  });

  it("turn the page of an object to its file with f", async () => {
    openWindow(makeLibrary(), `/threats/${TICKET}/`);
    await row("Golden ticket");
    await press("f");
    expect(address()).toBe(`/threats/${TICKET}/?tab=file`);
  });
});

const box = () => screen.getByRole("combobox", { name: "Go to anything" });
const chosen = () =>
  screen.getByRole("dialog").querySelector("[aria-selected=true]")?.textContent;

describe("the palette", () => {
  it("opens at once with ⌘K, finds an object and opens it", async () => {
    openWindow(makeLibrary());
    await row("Golden ticket");
    await press("k", { metaKey: true });
    // Nothing is loaded first: what is typed next is not lost.
    expect(document.activeElement).toBe(box());
    fireEvent.change(box(), { target: { value: "golden" } });
    await waitFor(() => expect(chosen()).toContain("Golden ticket"));
    await press("Enter");
    expect(address()).toBe(`/threats/${TICKET}/`);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("walks its entries with the arrows, round both ends", async () => {
    openWindow(makeLibrary());
    await row("Golden ticket");
    await press("k", { ctrlKey: true });
    const first = chosen();
    await press("ArrowUp");
    expect(chosen()).toContain("Keyboard shortcuts");
    await press("ArrowDown");
    expect(chosen()).toBe(first);
  });

  it("says when nothing matches, and closes", async () => {
    openWindow(makeLibrary());
    await row("Golden ticket");
    await press("k", { metaKey: true });
    fireEvent.change(box(), { target: { value: "wibble" } });
    expect(await screen.findByText(/matches “wibble”/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the library's menu", () => {
  it("says what this library is, and closes with Escape", async () => {
    openWindow(makeLibrary());
    await row("Golden ticket");
    const button = bar()
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-expanded") !== null)!;
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await press("Escape");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });
});
