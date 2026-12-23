import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectPane } from "@/components/object/object-pane";
import {
  ExplorerProvider,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { buildCatalog } from "@/lib/explorer/catalog";
import {
  FOLLOW_UP_ID,
  OBJECTIVE_ID,
  PRECURSOR_ID,
  RULE_ID,
  SIGNAL_B_ID,
  SIGNAL_ID,
  SIGNAL_RULE_ID,
  THREAT_ID,
  makeGraphFixtureBundle,
  withThreatChain,
} from "@/lib/graph/test-fixtures";
import type { Analysis, Diagnostic } from "@/lib/lsp/protocol";
import { VISIBILITY_FIXTURE } from "@/lib/opentide/test-fixtures";
import type { ExplorerBundle, ObjectBody } from "@/lib/opentide/types";
import type { VocabIndex } from "@/lib/opentide/vocab";
import { normalizeVisibility } from "@/lib/opentide/visibility";

const QUERY = "SecurityEvent\n| wherex EventID == 4688";

/** What the fake language server answers: set per test. */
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

beforeEach(() => {
  server.available = true;
  server.opened = [];
  server.analysis = () => ({ tokens: [], diagnostics: [] });
});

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

/** `wherex` in the document: a keyword to the server, and an error. */
function wherex(text: string): Analysis & { line: number } {
  const lines = text.split("\n");
  const line = lines.findIndex((l) => l.includes("| wherex"));
  const start = lines[line]!.indexOf("wherex");
  return {
    line,
    tokens: [{ line, start, length: 6, type: "keyword" }],
    diagnostics: [
      finding(line, 1, "kql_unknown_operator", {
        data: { field_path: ["configurations", "sentinel", "query"] },
        range: {
          start: { line, character: start },
          end: { line, character: start + 6 },
        },
      }),
    ],
  };
}

const typeOf = (bundle: ExplorerBundle, id: string) =>
  bundle.summaries.find((s) => s.uuid === id)!.type;

/** The pane as the shell mounts it: keyed by what is open. */
function Pane() {
  const shown = useExplorer((s) => s.route.open);
  return shown?.kind === "object" ? (
    <aside className="pane">
      <ObjectPane key={shown.id} open={shown} />
    </aside>
  ) : (
    <p>closed {shown?.kind === "technique" ? shown.id : ""}</p>
  );
}

function Sequence({ ids }: { ids: readonly string[] }) {
  const { setSequence } = useExplorerActions();
  useEffect(() => setSequence(ids), [setSequence, ids]);
  return null;
}

interface Options {
  /** Changes the corpus before it is indexed. */
  edit?: (bundle: ExplorerBundle) => void;
  bundle?: ExplorerBundle;
  search?: string;
  vocab?: VocabIndex;
  visibility?: unknown;
  sequence?: readonly string[];
}

function open(
  id: string,
  {
    edit,
    bundle = makeGraphFixtureBundle(),
    search = "",
    vocab = {},
    visibility,
    sequence = [],
  }: Options = {},
) {
  edit?.(bundle);
  window.history.replaceState(
    null,
    "",
    `/${typeOf(bundle, id)}s/${id}/${search}`,
  );
  const catalog = buildCatalog(
    bundle,
    vocab,
    visibility ? normalizeVisibility(visibility) : null,
  );
  return render(
    <ExplorerProvider catalog={catalog}>
      <Sequence ids={sequence} />
      <Pane />
    </ExplorerProvider>,
  );
}

const merge = (id: string, fields: ObjectBody) => (bundle: ExplorerBundle) => {
  Object.assign(bundle.flatIndex[id]!, fields);
};
const withQuery = merge(RULE_ID, {
  configurations: { sentinel: { status: "PRODUCTION", query: QUERY } },
});

/** The section under a heading. */
const section = (name: RegExp | string) =>
  within(screen.getByRole("heading", { name, level: 2 }).closest("section")!);

describe("the head", () => {
  it("says in words when no objective covers a threat", () => {
    open(THREAT_ID, {
      edit: (bundle) => {
        (bundle.flatIndex[OBJECTIVE_ID]!["objective"] as ObjectBody)[
          "threats"
        ] = [];
      },
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Shai-Hulud" }),
    ).toBeTruthy();
    expect(screen.getByText("No objective covers it yet")).toBeTruthy();
  });

  it("says what detects a threat", () => {
    open(THREAT_ID);
    expect(
      screen.getByText(/^(A rule looks|\d+ rules look) for it$/),
    ).toBeTruthy();
    expect(
      section("What detects it").getByRole("link", {
        name: "Detect Shai-Hulud",
      }),
    ).toBeTruthy();
  });

  it("copies the object's own address and its id", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    open(THREAT_ID, { search: "?q=shai" });
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const link = new URL(writeText.mock.calls[0]![0]);
    expect(link.pathname).toBe(`/threats/${THREAT_ID}/`);
    expect(link.search).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Copy id" }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(THREAT_ID));
    vi.unstubAllGlobals();
  });

  it("steps through the view, and keeps the focus on the button that was pressed", async () => {
    open(OBJECTIVE_ID, {
      sequence: [THREAT_ID, OBJECTIVE_ID, SIGNAL_ID, RULE_ID],
    });
    expect(document.querySelector(".ob-steps")!.textContent).toBe("2 of 4");
    fireEvent.click(
      screen.getByRole("button", { name: "Next: Package Manager Install" }),
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Package Manager Install",
      }),
    ).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Next: Direct Objective Rule",
    );
  });

  it("has no steps for an object the view does not list", () => {
    open(OBJECTIVE_ID, { sequence: [THREAT_ID, RULE_ID] });
    expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull();
  });

  it("closes", async () => {
    open(THREAT_ID);
    fireEvent.click(screen.getByRole("link", { name: "Close" }));
    expect(await screen.findByText("closed")).toBeTruthy();
  });
});

const code = () => document.querySelector("pre")!.textContent;

describe("reading a rule", () => {
  it("has its query first, and a tab for each platform", () => {
    open(RULE_ID, {
      edit: merge(RULE_ID, {
        configurations: {
          sentinel: { status: "PRODUCTION", query: "SecurityEvent" },
          splunk: { status: "STAGING", query: "index=main" },
        },
      }),
    });
    expect(code()).toBe("SecurityEvent");
    const [sentinel, splunk] = screen.getAllByRole("tab");
    expect(sentinel!.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(splunk!);
    expect(code()).toBe("index=main");
    // The focus went on to the new box, so the arrows still work.
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(code()).toBe("SecurityEvent");
    expect(document.activeElement?.textContent).toBe("Microsoft Sentinel");
    // Before anything else on the page.
    const read = document.querySelector(".ob-read")!;
    expect(read.querySelector("pre, h2")!.tagName).toBe("PRE");
  });

  it("names what it detects, up to the threat", () => {
    open(RULE_ID, { edit: withQuery });
    const detects = section("What it detects");
    expect(
      detects.getAllByRole("link").map((link) => link.textContent),
    ).toEqual(["Detect Shai-Hulud", "Shai-Hulud"]);
  });

  it("shows the findings the server places on the query, and opens one in the file", async () => {
    server.analysis = wherex;
    open(RULE_ID, { edit: withQuery });
    await waitFor(() => {
      const underlined = document.querySelector(".fnd[data-s='error']");
      expect(underlined?.textContent).toBe("wherex");
      expect(underlined?.classList.contains("xk")).toBe(true);
    });
    fireEvent.click(
      screen.getByRole("button", { name: /kql_unknown_operator message/ }),
    );
    await waitFor(() =>
      expect(document.querySelector("[data-marked]")?.textContent).toContain(
        "| wherex",
      ),
    );
    expect(window.location.search).toContain("tab=file");
  });

  it("colours a query itself when the server reads it as a block of text", async () => {
    server.analysis = (text) => ({
      diagnostics: [],
      tokens: text.split("\n").map((line, i) => ({
        line: i,
        start: 0,
        length: line.length,
        type: "string",
      })),
    });
    open(RULE_ID, { edit: withQuery });
    await waitFor(() => expect(server.opened).toHaveLength(1));
    await act(async () => {});
    expect(document.querySelector("figure[data-lsp]")).toBeNull();
    expect(document.querySelector("pre")!.textContent).toContain(
      "SecurityEvent",
    );
  });

  it("names its log sources when the library published them", () => {
    open(RULE_ID, {
      edit: withQuery,
      visibility: {
        ...VISIBILITY_FIXTURE,
        logsources: [
          { ...VISIBILITY_FIXTURE.logsources[0], read_by: [RULE_ID] },
        ],
        undeclared: [{ ...VISIBILITY_FIXTURE.undeclared[0], rules: [RULE_ID] }],
      },
    });
    const sources = section(/Log sources/);
    expect(sources.getByRole("link", { name: "SecurityEvent" })).toBeTruthy();
    expect(sources.getByText(/read by its query, not declared/)).toBeTruthy();
  });

  it("says what to do when it fires, with its searches", () => {
    open(RULE_ID, {
      edit: merge(RULE_ID, {
        response: {
          procedure: {
            analysis: "Ask the owner.",
            searches: [
              {
                purpose: "Find its logons",
                system: "sentinel",
                query: "SigninLogs",
              },
            ],
            containment: "Isolate it.",
          },
        },
      }),
    });
    const fires = section("When it fires");
    expect(fires.getByText(/Ask the owner/)).toBeTruthy();
    expect(fires.getByText("SigninLogs")).toBeTruthy();
    expect(fires.getByText(/Isolate it/)).toBeTruthy();
  });
});

describe("reading an objective", () => {
  it("lists its signals with what each needs, and those without a rule", () => {
    open(OBJECTIVE_ID, {
      edit: (bundle) => {
        merge(SIGNAL_ID, {
          severity: "High",
          data: {
            availability: "Partial",
            requirements: "- Process logs\n- Proxy logs",
          },
        })(bundle);
      },
    });
    const signals = section(/^Signals ?\d$/);
    expect(signals.getAllByRole("listitem")).toHaveLength(2);
    expect(signals.getByText("Needs: Process logs; Proxy logs")).toBeTruthy();
    expect(
      section(/Signals short of data/).getByText("Partial data"),
    ).toBeTruthy();
    expect(section("For").getByRole("link").textContent).toBe("Shai-Hulud");
    expect(section(/^Rules that implement it/)).toBeTruthy();
  });
});

describe("reading a signal", () => {
  it("opens an example in a language the server knows on its own, without findings", async () => {
    server.analysis = (text) => ({
      tokens: [{ line: 0, start: 0, length: 13, type: "type" }],
      diagnostics: [
        finding(0, 1, "a_fragment", {
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: text.length },
          },
        }),
      ],
    });
    open(SIGNAL_ID, {
      edit: merge(SIGNAL_ID, {
        examples: [
          { language: "KQL", query: "SecurityEvent | take 1" },
          { language: "SQL", query: "select 1" },
        ],
      }),
    });
    await waitFor(() =>
      expect(
        document.querySelector("figure[data-lsp='ready'] .xt")?.textContent,
      ).toBe("SecurityEvent"),
    );
    // Neither the signal's file nor the SQL, which the server does not know.
    expect(server.opened).toEqual([
      {
        uri: `inmemory:///explorer/examples/${SIGNAL_ID}/0.kql`,
        text: "SecurityEvent | take 1",
      },
    ]);
    expect(document.querySelector(".fnd")).toBeNull();
    expect(document.querySelectorAll("figure")).toHaveLength(2);
  });
});

describe("fields", () => {
  const vocab: VocabIndex = {
    criticality: {
      severe: {
        name: "Severe",
        description: "Many people are harmed.",
      },
    },
  };

  it("explains a value on focus, and Escape closes the card and not the pane", async () => {
    open(THREAT_ID, {
      edit: merge(THREAT_ID, { criticality: "Severe" }),
      vocab,
    });
    const value = document.querySelector<HTMLElement>(".term > *")!;
    expect(value.textContent).toBe("Severe");
    act(() => value.focus());
    const card = await screen.findByRole("tooltip");
    await waitFor(() =>
      expect(card.textContent).toContain("Many people are harmed."),
    );
    expect(value.getAttribute("aria-describedby")).toBe(card.id);
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    act(() => void value.dispatchEvent(escape));
    expect(escape.defaultPrevented).toBe(true);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("explains a value at the first tap, and searches for it at the second", async () => {
    open(THREAT_ID, {
      edit: merge(THREAT_ID, { criticality: "Severe" }),
      vocab,
    });
    const value = document.querySelector<HTMLElement>(".term > a")!;
    const tap = () => {
      fireEvent.pointerDown(value, { pointerType: "touch" });
      fireEvent.pointerLeave(value.parentElement!, { pointerType: "touch" });
      return fireEvent.click(value);
    };
    tap();
    expect(await screen.findByRole("tooltip")).toBeTruthy();
    expect(window.location.search).toBe("");
    tap();
    expect(window.location.search).toContain("criticality");
  });

  it("opens a technique", async () => {
    open(THREAT_ID);
    fireEvent.click(section(/^ATT&CK/).getByRole("link"));
    expect(await screen.findByText("closed T1195.001")).toBeTruthy();
  });

  it("lists the rules with the same status", async () => {
    open(SIGNAL_RULE_ID, {
      edit: (bundle) => {
        bundle.summaries.find((s) => s.uuid === SIGNAL_RULE_ID)!.status =
          "STAGING";
      },
    });
    const status = screen.getByRole("link", { name: "Staging" });
    expect(status.getAttribute("href")).toContain("status");
  });

  it("keeps fields it does not know", () => {
    open(THREAT_ID, {
      edit: merge(THREAT_ID, { sightings: { last: "last week" } }),
    });
    expect(section(/Other fields/).getByText("last week")).toBeTruthy();
  });

  it("links the objects a text names by id", async () => {
    open(THREAT_ID, {
      edit: merge(THREAT_ID, { description: `Seen by ${SIGNAL_ID}.` }),
    });
    const link = await section("Description").findByRole("link");
    expect(link.textContent).toBe("Package Manager Install");
    expect(link.getAttribute("href")).toContain(SIGNAL_ID);
  });

  it("never renders the HTML of a text, nor its unsafe links", async () => {
    open(THREAT_ID, {
      edit: merge(THREAT_ID, {
        description:
          "<img src=x onerror=alert(1)> [here](javascript:alert(1)) ![p](https://example.org/p.png)",
      }),
    });
    const link = await section("Description").findByRole("link");
    expect(link.getAttribute("href")).toBe("https://example.org/p.png");
    expect(document.querySelector(".prose img")).toBeNull();
  });
});

describe("links", () => {
  it("reads as a chain with the object in its place", () => {
    open(THREAT_ID, { bundle: withThreatChain(), search: "?tab=links" });
    const steps = [...document.querySelectorAll(".ob-chain > li")].map(
      (step) => step.querySelector("h2")!.firstChild!.textContent,
    );
    expect(steps.indexOf("This threat")).toBeGreaterThan(0);
    expect(steps.indexOf("Watched by")).toBeGreaterThan(
      steps.indexOf("This threat"),
    );
    const hrefs = [...document.querySelectorAll(".ob-chain .ob-rows a")].map(
      (link) => link.getAttribute("href"),
    );
    const before = hrefs.findIndex((href) => href?.includes(PRECURSOR_ID));
    const after = hrefs.findIndex((href) => href?.includes(FOLLOW_UP_ID));
    expect(before).toBeGreaterThanOrEqual(0);
    expect(after).toBeGreaterThan(before);
  });

  it("says once what every link of a step says", async () => {
    const chaining = [PRECURSOR_ID, FOLLOW_UP_ID].map((vector, i) => ({
      relation: "sequence::preceeds",
      vector,
      description: i
        ? "It needs a\nvalid account."
        : "It needs a valid account.",
    }));
    open(THREAT_ID, {
      search: "?tab=links",
      bundle: withThreatChain(),
      edit: (bundle) => {
        for (const id of [PRECURSOR_ID, FOLLOW_UP_ID, THREAT_ID]) {
          (bundle.flatIndex[id]!["threat"] as ObjectBody)["chaining"] =
            id === THREAT_ID ? chaining : [];
        }
      },
    });
    await act(async () => {});
    expect(screen.getAllByText("It needs a valid account.")).toHaveLength(1);
  });

  it("says that partial cover is partial", () => {
    const BORROWER = "fb62e879-0000-4000-8000-000000000001";
    open(BORROWER, {
      search: "?tab=links",
      edit: (bundle) => {
        bundle.flatIndex[BORROWER] = bundle.models.objective[BORROWER] = {
          metadata: { schema: "objective::1.1" },
          objective: { threats: [], signals: [{ reuse: SIGNAL_ID }] },
        };
        bundle.summaries.push({
          ...bundle.summaries.find((s) => s.uuid === OBJECTIVE_ID)!,
          uuid: BORROWER,
          name: "Borrower",
        });
      },
    });
    const partial = document.querySelector("[data-partial]")!;
    expect(partial.textContent).toMatch(/part/i);
    expect(
      within(partial as HTMLElement).getByRole("link", {
        name: "Signal Mapped Rule",
      }),
    ).toBeTruthy();
  });

  it("names references to objects the library lacks", () => {
    const LOST = "00000000-0000-4000-8000-00000000dead";
    open(RULE_ID, {
      search: "?tab=links",
      edit: merge(RULE_ID, { detection_model: LOST }),
    });
    expect(section(/Not in this library/).getByText(LOST)).toBeTruthy();
  });
});

const fileOf = (id: string, options: Options = {}) =>
  open(id, { search: "?tab=file", ...options });
const verdict = () => screen.getByRole("status");

describe("the file", () => {
  it("lists findings worst first, without the workspace's own, and jumps to their lines", async () => {
    let line = -1;
    server.analysis = (text) => {
      const found = wherex(text);
      line = found.line;
      return {
        tokens: found.tokens,
        diagnostics: [
          finding(1, 3, "metadata_recommended"),
          ...found.diagnostics,
          finding(5, 2, "platform_not_enabled"),
        ],
      };
    };
    fileOf(RULE_ID, {
      edit: (bundle) => {
        withQuery(bundle);
        bundle.summaries.find((s) => s.uuid === RULE_ID)!.path =
          "objects/rules/direct-objective-rule.yaml";
      },
    });
    await waitFor(() =>
      expect(verdict().textContent).toBe("1 error, 1 info from opentide 1.2.0"),
    );
    const rows = document.querySelectorAll(".findings li");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("kql_unknown_operator");
    expect(rows[0]!.textContent).toContain("configurations.sentinel.query");
    expect(rows[1]!.textContent).toContain("metadata_recommended");
    // It is opened under its place in the library.
    expect(server.opened[0]!.uri).toBe(
      "file:///explorer/objects/rules/direct-objective-rule.yaml",
    );
    fireEvent.click(rows[0]!.querySelector("button")!);
    await waitFor(() =>
      expect(
        document.querySelector<HTMLElement>("[data-marked]")?.dataset["line"],
      ).toBe(String(line)),
    );
  });

  it("marks the line of the address", async () => {
    fileOf(RULE_ID, { search: "?tab=file&line=2" });
    await waitFor(() =>
      expect(
        document.querySelector<HTMLElement>("[data-marked]")?.dataset["n"],
      ).toBe("2"),
    );
  });

  it("says when there is nothing to fix", async () => {
    fileOf(RULE_ID);
    await waitFor(() =>
      expect(verdict().textContent).toContain("finds nothing wrong"),
    );
  });

  it("is read without a language server", async () => {
    server.available = false;
    fileOf(RULE_ID);
    await waitFor(() =>
      expect(verdict().textContent).toContain("no language server"),
    );
    expect(document.querySelector("pre")!.textContent).toContain(
      "Direct Objective Rule",
    );
  });

  it("is read when the language server fails", async () => {
    server.analysis = () => {
      throw new Error("the worker died");
    };
    fileOf(RULE_ID);
    await waitFor(() =>
      expect(verdict().textContent).toContain("no language server"),
    );
    expect(document.querySelector("pre")).not.toBeNull();
  });

  it("leaves an embedded signal to its objective, at the signal's line", async () => {
    fileOf(SIGNAL_ID);
    const link = await screen.findByRole("link", { name: "Open that file" });
    expect(link.getAttribute("href")).toMatch(
      new RegExp(`/objectives/${OBJECTIVE_ID}/\\?tab=file&line=\\d+`),
    );
    expect(server.opened).toEqual([]);
  });
});

describe("malformed bodies", () => {
  const JUNK = [null, 7, "text", [null, 3, ["x"]], { a: { b: null } }];
  const FIELDS = [
    "name",
    "description",
    "references",
    "metadata",
    "threat",
    "objective",
    "configurations",
    "response",
    "detection_model",
    "data",
    "examples",
    "entities",
    "severity",
    "effort",
    "parent",
    "criticality",
    "tags",
  ];
  const all = [THREAT_ID, OBJECTIVE_ID, SIGNAL_B_ID, RULE_ID];

  it.each(all.flatMap((id) => JUNK.map((junk) => [id, junk] as const)))(
    "opens %s with every field %j",
    async (id, junk) => {
      for (const tab of ["read", "links", "file"]) {
        const { unmount } = open(id, {
          search: `?tab=${tab}`,
          edit: merge(id, Object.fromEntries(FIELDS.map((f) => [f, junk]))),
        });
        await act(async () => {});
        expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
        unmount();
      }
    },
  );

  it("survives nested fields of the wrong kind", async () => {
    open(OBJECTIVE_ID, {
      edit: merge(OBJECTIVE_ID, {
        objective: { threats: 3, signals: ["x", null], composition: [] },
        references: { public: { 1: "not an address" } },
      }),
    });
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(section("For").getByText(/names no threat/)).toBeTruthy();
  });
});
