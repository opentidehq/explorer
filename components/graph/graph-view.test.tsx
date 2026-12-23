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
import { shortId } from "@/lib/explorer/route";
import { chained, idOf } from "@/lib/graph/graph-fixtures";

// The graph is tested here, not what it opens.
vi.mock("@/components/object/object-pane", () => ({
  ObjectPane: ({ open }: { open: { id: string } }) => <p>Opened {open.id}</p>,
}));

/** The whole window at an address. */
function openWindow(catalog: Catalog, at: string) {
  window.history.replaceState(null, "", at);
  return render(
    <ExplorerProvider catalog={catalog}>
      <ExplorerShell />
    </ExplorerProvider>,
  );
}

const address = () => window.location.pathname + window.location.search;
/** What replaces an address is written once the reader pauses. */
const isAt = (part: string) => waitFor(() => expect(address()).toContain(part));
const press = (key: string, target: Element = document.activeElement!) =>
  act(async () => {
    fireEvent.keyDown(target, { key });
  });
const tap = (element: Element) =>
  act(async () => {
    fireEvent.click(element);
  });

/** The drawing, and the names of the objects on it. */
const drawing = (name: string | RegExp) => screen.findByRole("group", { name });
const card = (name: string) =>
  document.querySelector<HTMLElement>(`.gr-stage [data-id="${idOf(name)}"] a`)!;
/** What is on it: only what is in sight, a frame after the view has come to rest. */
const names = () =>
  [...document.querySelectorAll<HTMLElement>(".gr-stage .gr-box")]
    .map(({ dataset }) => dataset["id"]!.replace(/^(.)0*(\d+)-.*/, "$1$2"))
    .map((id) => `${"_tosr".charAt(Number(id.charAt(0)))}${id.slice(1)}`)
    .toSorted();
/** The panel beside the drawing. */
const inWords = async (name: string) => {
  await press("l", document.body);
  return screen.getByRole("complementary", { name });
};
const isDrawn = (all: string) =>
  waitFor(() => expect(names().join(" ")).toBe(all));
const lit = () => document.querySelectorAll(".gr-box[data-lit]").length;
const paths = (query: string) => `/graph/?as=paths&${query}`;
const around = (name: string) => `/graph/?as=around&at=${idOf(name)}`;

/** t1 → t2 → t3 → t4, with t2 a form of t5, and t3 watched for by o1 and its rule. */
const library = () =>
  chained(
    ["t1", "t2", "t3", "t4", "t5", "t9"],
    ["t1 > t2", "t2 > t3", "t3 => t4", "t2 -| t5", "t1 > t4"],
    { o1: { threats: ["t3"], signals: { s1: ["r1"] } } },
  );

beforeEach(() => {
  localStorage.clear();
  // A window has a size, where a test's document has none.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("the neighbours of an object", () => {
  it("are drawn with their names, and say how they are linked", async () => {
    openWindow(library(), around("t2"));
    await isDrawn("t1 t2 t3 t5");
    await isDrawn("t1 t2 t3 t5");
    expect(card("t1").textContent).toContain("precedes t2");
    expect(card("t3").textContent).toContain("comes after t2");
    expect(
      [...document.querySelectorAll(".gr-title")]
        .map((p) => p.textContent)
        .toSorted(),
    ).toEqual(["After it 1", "Before it 1", "It is a form of 1"]);
  });

  it("lead on: a click opens one and puts it in the middle, Back returns", async () => {
    openWindow(library(), around("t2"));
    await isDrawn("t1 t2 t3 t5");
    await tap(card("t3"));
    await drawing("Around t3");
    expect(address()).toBe(`/threats/${idOf("t3")}/?in=graph&as=around`);
    expect(screen.getByText(`Opened ${idOf("t3")}`)).toBeTruthy();
    // What detects it is there too, down to the rule.
    await isDrawn("o1 r1 s1 t2 t3 t4");

    const trail = screen.getByRole("navigation", {
      name: "Where you came from",
    });
    expect(trail.textContent).toBe("t2t3");
    await tap(within(trail).getByRole("link", { name: "t2" }));
    await drawing("Around t2");
    // Back where it began, there is no way behind.
    expect(trail.isConnected).toBe(false);
  });

  it("open their own links in place, and fold them again", async () => {
    openWindow(library(), around("t2"));
    await isDrawn("t1 t2 t3 t5");
    await tap(
      screen.getByRole("button", { name: /Show \d more linked to t3/ }),
    );
    await isDrawn("o1 t1 t2 t3 t4 t5");
    await isAt(`${around("t2")}&nodes=${shortId(idOf("t3"))}`);
    const fold = screen.getByRole("button", { name: "Fold the links of t3" });
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    await tap(fold);
    await isDrawn("t1 t2 t3 t5");
    await waitFor(() => expect(address()).toBe(around("t2")));
  });

  it("are walked with the arrows, and unfolded with Space", async () => {
    openWindow(library(), around("t2"));
    await isDrawn("t1 t2 t3 t5");
    // The first arrow takes hold of the drawing.
    await press("ArrowRight", document.body);
    expect(document.activeElement).toBe(card("t2"));
    await press("ArrowRight");
    expect(document.activeElement).toBe(card("t3"));
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(document.activeElement).toBe(card("t1"));
    // One link of the drawing is a stop for Tab: the arrows do the rest.
    expect(card("t1").getAttribute("tabindex")).toBe("0");
    expect(card("t2").getAttribute("tabindex")).toBe("-1");
    await press("ArrowRight");
    await press("ArrowRight");
    await press(" ");
    await isDrawn("o1 t1 t2 t3 t4 t5");
    await isAt(`nodes=${shortId(idOf("t3"))}`);
  });

  it("are the kinds the legend has on", async () => {
    openWindow(library(), around("t3"));
    await drawing("Around t3");
    const legend = screen.getByRole("group", { name: "Links shown" });
    const enables = within(legend).getByRole("button", { name: "Enables" });
    expect(enables.getAttribute("aria-pressed")).toBe("true");
    await tap(enables);
    await isDrawn("o1 r1 s1 t2 t3");
    await isAt("hide=enables");
    await tap(screen.getByRole("button", { name: "Objectives" }));
    await isDrawn("t2 t3");
    await isAt("hide=objective.enables");
  });

  it("say so when there are none", async () => {
    openWindow(library(), around("t9"));
    await drawing("Around t9");
    expect(document.querySelector(".gr-alone")!.textContent).toContain(
      "on no attack path",
    );
  });

  it("are an outline too, for who cannot see the drawing", async () => {
    openWindow(library(), around("t3"));
    await drawing("Around t3");
    const words = await inWords("The neighbours in words");
    expect(
      within(words)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual([
      "Before it 1",
      "After it 1",
      "Objective 1",
      "Signal 1",
      "Rule 1",
    ]);
    // Under what they hang on: the rule is in the signal's list, that in the objective's.
    const rule = within(words).getByRole("link", { name: "r1" });
    expect(rule.closest("li li li li li")).not.toBeNull();
  });
});

describe("attack paths", () => {
  it("run through a threat, and say where they are caught", async () => {
    openWindow(library(), paths(`at=${idOf("t2")}`));
    await drawing("Attack paths through t2");
    await isDrawn("t1 t2 t3 t4");
    expect(card("t3").textContent).toContain("Caught here");
    const words = await inWords("The paths in words");
    expect(words.textContent).toContain("All of them are caught by a rule");
    await tap(within(words).getByRole("button", { name: /3 steps/ }));
    await isAt(
      `nodes=${["t1", "t2", "t3", "t4"].map((t) => shortId(idOf(t))).join(".")}`,
    );
    expect(
      within(words)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["t1", "t2", "t3", "t4"]);
  });

  it("are stepped through from either end", async () => {
    openWindow(library(), paths(`at=${idOf("t1")}&to=${idOf("t4")}`));
    await drawing("Attack paths from t1 to t4");
    const words = await inWords("The paths in words");
    const followed = () =>
      within(words)
        .getAllByRole("button", { name: /steps?/ })
        .findIndex((button) => button.getAttribute("aria-expanded") === "true");
    // With none followed yet, the one before is the last.
    await tap(within(words).getByRole("button", { name: "Previous" }));
    expect(followed()).toBe(1);
    await tap(within(words).getByRole("button", { name: "Next" }));
    expect(followed()).toBe(0);
  });

  it("are in sight at once when the address follows a long one", async () => {
    const threats = Array.from({ length: 9 }, (_, i) => `t${i + 1}`);
    const chain = threats.slice(1).map((name, i) => `${threats[i]} > ${name}`);
    const nodes = threats.map((name) => shortId(idOf(name))).join(".");
    openWindow(
      chained(threats, chain),
      paths(`at=${idOf("t1")}&to=${idOf("t9")}&nodes=${nodes}`),
    );
    await drawing("Attack paths from t1 to t9");
    // Smaller than what is only opened: the whole path fits.
    const world = document.querySelector<HTMLElement>(".gr-world")!;
    // The drawing is placed a frame after it is there.
    const scale = () => /scale\(([\d.]+)\)/.exec(world.style.transform)?.[1];
    await waitFor(() => expect(scale()).toBeDefined());
    expect(Number(scale())).toBeLessThan(0.86);
  });

  it("stand out while the panel names them, and no longer than that", async () => {
    openWindow(library(), paths(`at=${idOf("t1")}&to=${idOf("t4")}`));
    await drawing("Attack paths from t1 to t4");
    await isDrawn("t1 t2 t3 t4");
    const words = await inWords("The paths in words");
    const [first] = within(words).getAllByRole("button", { name: /steps?/ });
    await act(async () => {
      fireEvent.pointerEnter(first!);
    });
    expect(lit()).toBeGreaterThan(0);
    // The panel goes from under the pointer.
    await press("l", document.body);
    expect(lit()).toBe(0);
  });

  it("run between two threats, and say when there are none", async () => {
    openWindow(library(), paths(`at=${idOf("t1")}&to=${idOf("t4")}`));
    await drawing("Attack paths from t1 to t4");
    // One of the two goes past the rule.
    const words = await inWords("The paths in words");
    expect(words.textContent).toContain("1 is caught by a rule, 1 is not");
    await tap(screen.getByRole("button", { name: "Swap the two" }));
    expect(
      screen.getByText("No attack path leads from t4 to t1."),
    ).toBeTruthy();
    await tap(screen.getByRole("link", { name: "The other way round" }));
    await drawing("Attack paths from t1 to t4");
  });

  it("go through a threat that is chosen by its name", async () => {
    openWindow(library(), "/graph/?as=paths");
    await tap(
      await screen.findByRole("button", {
        name: "Paths through: choose a threat",
      }),
    );
    const box = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.change(box, { target: { value: "t3" } });
    });
    await press("Enter", box);
    await drawing("Attack paths through t3");
    expect(address()).toBe(paths(`at=${idOf("t3")}`));
  });

  it("lead from what detects a threat to that threat", async () => {
    openWindow(library(), paths(`at=${idOf("r1")}`));
    const list = await screen.findByText(/r1 is there for:/);
    await tap(within(list.parentElement!).getByRole("link", { name: "t3" }));
    await drawing("Attack paths through t3");
    expect(address()).toBe(paths(`at=${idOf("t3")}`));
  });

  it("do not follow a circle, and show it", async () => {
    openWindow(
      chained(["t1", "t2", "t3"], ["t1 > t2", "t2 > t3", "t3 > t2"]),
      paths(`at=${idOf("t2")}`),
    );
    await drawing("Attack paths through t2");
    const words = await inWords("The paths in words");
    expect(within(words).getByText("t2 › t3 › t2")).toBeTruthy();
    expect(
      within(words).getByRole("heading", { name: "Paths 1" }),
    ).toBeTruthy();
  });
});

describe("the whole library", () => {
  it("groups everything by tactic, and by what the reader chooses", async () => {
    openWindow(library(), "/graph/");
    await drawing("The whole library");
    // None has a technique here: one disc, with what is linked to nothing in it too.
    const head = await screen.findByRole("button", { name: "No tactic 6" });
    await tap(head);
    await waitFor(() =>
      expect(document.querySelectorAll(".gr-label")).toHaveLength(6),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Group by" }), {
      target: { value: "links" },
    });
    await isAt("/graph/?by=links");
    await waitFor(() => expect(head.isConnected).toBe(false));
    await waitFor(() =>
      expect(document.querySelectorAll(".gr-label")).toHaveLength(5),
    );
  });

  it("names the chained threats, and lists those without a link", async () => {
    openWindow(library(), "/graph/?by=links");
    await drawing("The whole library");
    await waitFor(() =>
      expect(document.querySelectorAll(".gr-label")).toHaveLength(5),
    );
    const words = await inWords("The graph in words");
    expect(
      within(words).getByRole("heading", { name: "Clusters 1" }),
    ).toBeTruthy();
    expect(
      within(words).getByRole("heading", { name: "Not linked 1" }),
    ).toBeTruthy();
    expect(within(words).getByRole("link", { name: /t9/ })).toBeTruthy();
    await tap(screen.getByRole("button", { name: "Objectives" }));
    await waitFor(() =>
      expect(document.querySelectorAll(".gr-label")).toHaveLength(6),
    );
    await isAt("hide=signal.rule");
  });

  it("makes stand out what a search of the library finds", async () => {
    openWindow(library(), "/graph/?q=detection%3Arule");
    await drawing("The whole library");
    await waitFor(() =>
      expect(
        [...document.querySelectorAll(".gr-label:not([data-faint])")].map(
          (a) => a.textContent,
        ),
      ).toEqual(["t3"]),
    );
    await tap(
      within(
        screen.getByRole("group", { name: "What the colours mean" }),
      ).getByRole("button", { name: "No objective" }),
    );
    await isAt("detection%3Anone");
  });
});

describe("the ways into the graph", () => {
  it("are G for what is open, and P for its paths", async () => {
    openWindow(library(), `/threats/${idOf("t2")}/`);
    await screen.findByText(`Opened ${idOf("t2")}`);
    await press("g", document.body);
    await drawing("Around t2");
    await press("p", document.body);
    await drawing("Attack paths through t2");
    expect(address()).toBe(
      `/threats/${idOf("t2")}/?in=graph&as=paths&at=${idOf("t2")}`,
    );
  });

  it("lead from its paths back to its neighbours with nothing open", async () => {
    openWindow(library(), paths(`at=${idOf("t2")}`));
    await drawing("Attack paths through t2");
    await press("g", document.body);
    await drawing("Around t2");
    expect(address()).toBe(around("t2"));
  });

  it.each(["the link beside the search", "G"])(
    "take what the library is searched for along: %s",
    async (way) => {
      openWindow(library(), "/?q=t3");
      const link = await screen.findByRole("link", { name: /In the graph/ });
      await (way === "G" ? press("g", document.body) : tap(link));
      await drawing("The whole library");
      expect(address()).toMatch(/^\/graph\/\?q=t3/);
    },
  );
});

const at = (x: number) => ({ clientX: x, clientY: 0, pointerId: 1 });
const stage = () => document.querySelector(".gr-stage")!;

describe("a drag of the drawing", () => {
  it("ends when the mouse was let go outside it", async () => {
    openWindow(library(), around("t2"));
    await isDrawn("t1 t2 t3 t5");
    const mouse = { pointerType: "mouse", button: 0 };
    fireEvent.pointerDown(card("t3"), { ...at(0), ...mouse, buttons: 1 });
    fireEvent.pointerMove(stage(), { ...at(90), ...mouse, buttons: 0 });
    expect(stage().hasAttribute("data-dragging")).toBe(false);
    fireEvent.pointerDown(card("t3"), { ...at(0), ...mouse, buttons: 1 });
    fireEvent.pointerMove(stage(), { ...at(90), ...mouse, buttons: 1 });
    expect(stage().hasAttribute("data-dragging")).toBe(true);
  });

  it("leaves the Enter key alone after a finger's", async () => {
    openWindow(library(), around("t2"));
    await isDrawn("t1 t2 t3 t5");
    const finger = { pointerType: "touch", button: 0, buttons: 1 };
    fireEvent.pointerDown(card("t3"), { ...at(0), ...finger });
    fireEvent.pointerMove(stage(), { ...at(20), ...finger });
    fireEvent.pointerUp(stage(), { ...at(20), ...finger });
    // Enter on a link is a click without a pointer.
    await act(async () => {
      fireEvent.click(card("t3"), { detail: 0 });
    });
    expect(await drawing("Around t3")).toBeTruthy();
  });
});

describe("on a narrow window", () => {
  it("picks an object instead of covering the graph with it", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query.includes("max-width"),
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    );
    openWindow(library(), `/graph/?as=paths&at=${idOf("t2")}`);
    await isDrawn("t1 t2 t3 t4");
    await tap(card("t4"));
    const picked = screen.getByRole("group", { name: "Picked" });
    expect(picked.textContent).toContain("t4");
    expect(screen.queryByText(/^Opened/)).toBeNull();
    await tap(within(picked).getByRole("link", { name: "Neighbours" }));
    await drawing("Around t4");
    await isDrawn("t1 t3 t4");
    // Among neighbours a tap walks on.
    await tap(card("t3"));
    await drawing("Around t3");
  });
});
