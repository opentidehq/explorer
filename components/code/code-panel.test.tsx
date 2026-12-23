import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodePanel } from "@/components/code/code-panel";
import type { PanelAnalysis } from "@/lib/lsp/object-document";
import type { Position } from "@/lib/lsp/protocol";

const CODE = "SecurityEvent\n| wherex EventID == 4688";

const analysis: PanelAnalysis = {
  tokens: [
    { line: 0, start: 0, length: 13, type: "type" },
    { line: 1, start: 0, length: 1, type: "operator" },
    { line: 1, start: 17, length: 2, type: "operator" },
  ],
  diagnostics: [
    {
      message: "unknown tabular operator 'wherex'",
      code: "kql_unknown_operator",
      severity: 1,
      range: {
        start: { line: 1, character: 2 },
        end: { line: 1, character: 8 },
      },
    },
  ],
  toDocument: ({ line, character }) => ({
    line: line + 50,
    character: character + 6,
  }),
};

afterEach(() => {
  vi.useRealTimers();
});

const wrap = () => screen.getByRole("button", { name: "Wrap" });

describe("CodePanel", () => {
  it("paints its own highlighter without an analysis", () => {
    const { container } = render(
      <CodePanel code={CODE} language="query" label="Query" title="kql" />,
    );
    expect(container.querySelector("[data-lsp]")).toBeNull();
    expect(container.querySelector(".fnd")).toBeNull();
    expect(container.textContent).toContain("SecurityEvent");
  });

  it("paints the server's tokens and underlines its findings", () => {
    const { container } = render(
      <CodePanel
        code={CODE}
        language="query"
        label="Query"
        title="kql"
        analysis={analysis}
      />,
    );
    expect(container.querySelector("[data-lsp='ready']")).not.toBeNull();
    expect(container.querySelector(".xt")?.textContent).toBe("SecurityEvent");
    const underlined = container.querySelector(".fnd[data-s='error']");
    expect(underlined?.textContent).toBe("wherex");
    expect(
      container.querySelector<HTMLElement>("[data-line='1']")?.dataset,
    ).toMatchObject({ f: "error", n: "2" });
    expect(
      container.querySelector<HTMLElement>("[data-line='0']")?.dataset["f"],
    ).toBeUndefined();
    // Every character is still there, once.
    const lines = [...container.querySelectorAll("[data-line]")];
    expect(lines.map((line) => line.textContent).join("\n")).toBe(CODE);
  });

  it("shows the server's hover and the findings under the pointer", async () => {
    vi.useFakeTimers();
    const hover = vi.fn<(position: Position) => Promise<string | null>>(
      async () => "**where** (tabular operator)",
    );
    const { container } = render(
      <CodePanel
        code={CODE}
        language="query"
        label="Query"
        title="kql"
        analysis={analysis}
        hover={hover}
      />,
    );
    const token = container.querySelector(".fnd[data-s='error']")!;
    fireEvent.pointerOver(token);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    // The panel's position, mapped to the document.
    expect(hover).toHaveBeenCalledWith({ line: 51, character: 8 });
    const card = screen.getByRole("tooltip");
    expect(card.textContent).toContain("unknown tabular operator 'wherex'");
    expect(card.textContent).toContain("kql_unknown_operator");

    fireEvent.pointerLeave(container.querySelector("code")!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("closes the card on scroll", async () => {
    vi.useFakeTimers();
    const hover = vi.fn<(position: Position) => Promise<string | null>>(
      async () => "doc",
    );
    const { container } = render(
      <CodePanel
        code={CODE}
        language="query"
        label="Query"
        title="kql"
        analysis={analysis}
        hover={hover}
      />,
    );
    fireEvent.pointerOver(container.querySelector(".xt")!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByRole("tooltip")).toBeTruthy();
    // Scrolling the card to read the rest keeps it open; scrolling the page closes it.
    fireEvent.scroll(screen.getByRole("tooltip"));
    expect(screen.getByRole("tooltip")).toBeTruthy();
    fireEvent.scroll(container.querySelector("pre")!);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("does not open a card for a token the pointer has left for the gutter", async () => {
    vi.useFakeTimers();
    const hover = vi.fn<(position: Position) => Promise<string | null>>(
      async () => "doc",
    );
    const { container } = render(
      <CodePanel
        code={CODE}
        language="query"
        label="Query"
        title="kql"
        analysis={analysis}
        hover={hover}
      />,
    );
    fireEvent.pointerOver(container.querySelector(".xt")!);
    fireEvent.pointerOver(container.querySelector("[data-line='0']")!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(hover).not.toHaveBeenCalled();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows no card where the server has nothing to say", async () => {
    vi.useFakeTimers();
    const hover = vi.fn<(position: Position) => Promise<string | null>>(
      async () => null,
    );
    const { container } = render(
      <CodePanel
        code={CODE}
        language="query"
        label="Query"
        title="kql"
        analysis={analysis}
        hover={hover}
      />,
    );
    fireEvent.pointerOver(container.querySelector(".xt")!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(hover).toHaveBeenCalledWith({ line: 50, character: 6 });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("lets the keyboard reach every card through one tab stop", async () => {
    const hover = vi.fn<(position: Position) => Promise<string | null>>(
      async (position) => `doc ${position.line}:${position.character}`,
    );
    const { container } = render(
      <CodePanel
        code={CODE}
        language="query"
        label="Query"
        title="kql"
        analysis={analysis}
        hover={hover}
      />,
    );
    const stops = [...container.querySelectorAll<HTMLElement>("[data-stop]")];
    // SecurityEvent, |, wherex, ==
    expect(stops.map((stop) => stop.textContent)).toEqual([
      "SecurityEvent",
      "|",
      "wherex",
      "==",
    ]);
    expect(stops.map((stop) => stop.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(stops.every((stop) => stop.getAttribute("role") === "button")).toBe(
      true,
    );

    await act(async () => {
      stops[0]!.focus();
    });
    const card = await screen.findByRole("tooltip");
    expect(card.textContent).toContain("doc 50:6");
    expect(stops[0]!.getAttribute("aria-describedby")).toBe(card.id);

    // Down goes to the next line's nearest stop; Right and End move along.
    fireEvent.keyDown(stops[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(stops[1]);
    fireEvent.keyDown(stops[1]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(stops[2]);
    expect(stops[2]!.tabIndex).toBe(0);
    expect(stops[0]!.tabIndex).toBe(-1);
    // The card for `SecurityEvent` goes at once; `wherex`'s replaces it.
    expect(screen.queryByText("doc 50:6")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("tooltip").textContent).toContain(
        "unknown tabular operator",
      ),
    );
    fireEvent.keyDown(stops[2]!, { key: "End" });
    expect(document.activeElement).toBe(stops[3]);
    fireEvent.keyDown(stops[3]!, { key: "Home" });
    expect(document.activeElement).toBe(stops[0]);
    fireEvent.keyDown(stops[0]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(stops[0]);

    // Escape closes the card; Enter opens it again.
    await screen.findByRole("tooltip");
    fireEvent.keyDown(stops[0]!, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    await act(async () => {
      fireEvent.keyDown(stops[0]!, { key: "Enter" });
    });
    expect((await screen.findByRole("tooltip")).textContent).toContain(
      "doc 50:6",
    );
  });

  it("has no stops without an analysis, and can still be scrolled with the keys", () => {
    const { container } = render(
      <CodePanel code={CODE} language="query" label="Query" title="kql" />,
    );
    expect(container.querySelector("[data-stop]")).toBeNull();
    expect(screen.getByRole("group", { name: "Query" }).tabIndex).toBe(0);
  });

  it("marks a line", () => {
    const { container } = render(
      <CodePanel
        code={CODE}
        language="yaml"
        label="File"
        title="file"
        analysis={analysis}
        markedLine={1}
      />,
    );
    const marked = container.querySelectorAll<HTMLElement>("[data-marked]");
    expect([...marked].map((line) => line.dataset["line"])).toEqual(["1"]);
  });

  it("copies the text as it is written, and says so", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(
      <CodePanel code={CODE} language="query" label="Query" title="kql" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(CODE);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it("remembers whether long lines wrap for the next box", () => {
    const first = render(
      <CodePanel code={CODE} language="query" label="Query" title="kql" />,
    );
    expect(wrap().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(wrap());
    first.unmount();
    render(
      <CodePanel code={CODE} language="query" label="Query" title="kql" />,
    );
    expect(wrap().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(wrap());
  });

  it("opens a long query at a height, with a button for the rest", () => {
    const { container } = render(
      <CodePanel
        code={Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n")}
        language="query"
        label="Query"
        title="kql"
        collapseAfter={10}
      />,
    );
    expect(container.querySelector("[data-collapsed]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 30 lines" }));
    expect(container.querySelector("[data-collapsed]")).toBeNull();
  });

  it("colours a very long file only near the window, and has all of its text", () => {
    const observed: Element[] = [];
    let show: IntersectionObserverCallback | undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          show = callback;
        }
        observe(element: Element) {
          observed.push(element);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    const code = Array.from({ length: 1000 }, (_, i) => `key${i}: 1`).join(
      "\n",
    );
    const { container } = render(
      <CodePanel code={code} language="yaml" label="File" title="file" />,
    );
    expect(container.querySelectorAll("[data-line]")).toHaveLength(1000);
    const line = (n: number) => container.querySelector(`[data-line="${n}"]`)!;
    expect(line(999).textContent).toBe("key999: 1");
    expect(line(5).querySelector("span")).not.toBeNull();
    expect(line(999).querySelector("span")).toBeNull();

    const entry = { isIntersecting: true, target: observed[9]! };
    act(() =>
      show!(
        [entry as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    );
    expect(line(999).querySelector("span")).not.toBeNull();
    expect(line(500).querySelector("span")).toBeNull();
    vi.unstubAllGlobals();
  });
});
