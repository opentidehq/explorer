import { describe, expect, it } from "vitest";
import {
  foundInGraph,
  graphView,
  ATTACK,
  COVERAGE,
  hrefFor,
  inGraph,
  LIBRARY,
  openObject,
  parseRoute,
  searchView,
  settled,
  shortId,
  VISIBILITY,
  type Route,
} from "@/lib/explorer/route";

const ID = "0be66eea-4ae4-4544-811b-52651e20d744";
const OTHER = "2743bf18-3b86-4721-bf3e-153dcda0b149";
const typeOf = (id: string) => (id.toLowerCase() === ID ? "rule" : null);

function parse(href: string, base = "") {
  const { pathname, search } = new URL(href, "https://example.org");
  return parseRoute({ pathname, search }, typeOf, base);
}

const MISSING = { view: { page: "missing" }, open: null };

describe("hrefFor and parseRoute", () => {
  const cases: Array<[string, Route]> = [
    ["/", { view: LIBRARY, open: null }],
    [
      "/?q=lsass&show=all&as=map&by=tactic&sort=-changed",
      {
        view: {
          ...searchView("lsass"),
          layout: "map",
          group: "tactic",
          sort: { key: "changed", descending: true },
        },
        open: null,
      },
    ],
    // By name on purpose, where `best` is the order nobody chose.
    [
      "/?sort=name",
      {
        view: { ...LIBRARY, sort: { key: "name", descending: false } },
        open: null,
      },
    ],
    [
      "/attack/?technique=T1003.001&matrix=ics",
      {
        view: { ...ATTACK, matrix: "ics" },
        open: { kind: "technique", id: "T1003.001" },
      },
    ],
    [
      "/visibility/?source=sentinel%3ASecurityEvent",
      {
        view: VISIBILITY,
        open: { kind: "source", key: "sentinel:SecurityEvent" },
      },
    ],
    [
      "/attack/?as=list&show=gaps&q=shell&tactic=execution&colour=threats&platform=splunk&actor=APT29&actor=APT28",
      {
        view: {
          ...ATTACK,
          layout: "list",
          show: "gaps",
          text: "shell",
          tactic: "execution",
          colour: "threats",
          platform: "splunk",
          actors: ["APT29", "APT28"],
        },
        open: null,
      },
    ],
    [
      "/coverage/?list=none+tactic%3AExecution&by=actor&across=stage&sort=-threats",
      {
        view: {
          ...COVERAGE,
          by: "actor",
          across: "stage",
          sort: { key: "threats", descending: true },
        },
        open: { kind: "list", key: "none tactic:Execution" },
      },
    ],
    [
      "/coverage/?part=next&off=chain%2Cdata&show=none",
      {
        view: {
          ...COVERAGE,
          part: "next",
          off: ["chain", "data"],
          show: "none",
        },
        open: null,
      },
    ],
    [
      "/visibility/?part=signals",
      { view: { page: "visibility", part: "signals" }, open: null },
    ],
    [
      "/checks/?code=tide-schema",
      { view: { page: "checks", code: "tide-schema" }, open: null },
    ],
    ["/graph/", { view: graphView("overview"), open: null }],
    [
      "/graph/?by=surface",
      { view: { ...graphView("overview"), by: "surface" }, open: null },
    ],
    [
      "/graph/?q=stage%3Adelivery&hide=objective.rule.form&caught=objective",
      {
        view: {
          ...graphView("overview", { query: "stage:delivery" }),
          hide: ["objective", "rule", "form"],
          caught: "objective",
        },
        open: null,
      },
    ],
    // What the overview leaves out on its own is on: that has to be said.
    [
      "/graph/?hide=none",
      { view: { ...graphView("overview"), hide: [] }, open: null },
    ],
    [
      `/graph/?as=paths&at=${ID}&to=${OTHER}&nodes=${shortId(ID)}.${shortId(OTHER)}`,
      {
        view: graphView("paths", {
          at: ID,
          to: OTHER,
          nodes: [shortId(ID), shortId(OTHER)],
        }),
        open: null,
      },
    ],
    [
      `/graph/?as=around&at=${OTHER}`,
      { view: graphView("around", { at: OTHER }), open: null },
    ],
    // What is open is the centre, so the address names it once.
    [
      `/rules/${ID}/?in=graph&as=around&nodes=${shortId(OTHER)}`,
      {
        view: graphView("around", { at: ID, nodes: [shortId(OTHER)] }),
        open: openObject("rule", ID),
      },
    ],
    [
      `/rules/${ID}/?in=graph&as=paths&at=${OTHER}`,
      {
        view: graphView("paths", { at: OTHER }),
        open: openObject("rule", ID),
      },
    ],
    [`/rules/${ID}/`, { view: LIBRARY, open: openObject("rule", ID) }],
    [
      `/rules/${ID}/?in=checks&tab=file&line=12&code=tide-schema`,
      {
        view: { page: "checks", code: "tide-schema" },
        open: openObject("rule", ID, { tab: "file", line: 12 }),
      },
    ],
  ];

  it.each(cases)("%s", (href, route) => {
    expect(hrefFor(route, "")).toBe(href);
    expect(parse(href)).toEqual(route);
    expect(hrefFor(route, "/library")).toBe(`/library${href}`);
    expect(parse(`/library${href}`, "/library")).toEqual(route);
  });

  it("opens the addresses explorers wrote before 1.0", () => {
    expect(parse(`/?o=${ID}`)).toEqual({
      view: LIBRARY,
      open: openObject("rule", ID),
    });
    expect(parse(`/?v=attack&o=${ID}`).view.page).toBe("attack");
    expect(parse("/?v=visibility").view.page).toBe("visibility");
  });

  it("says so when there is nothing at an address", () => {
    for (const href of [
      "/nowhere/",
      "/library/",
      "/rules/not-a-uuid/",
      `/monsters/${ID}/`,
      `/rules/${ID}/more/`,
      "/rules/00000000-0000-4000-8000-000000000000/",
      "/?o=00000000-0000-4000-8000-000000000000",
    ]) {
      expect(parse(href)).toEqual(MISSING);
    }
  });

  it("reads a value it does not know as the default", () => {
    expect(
      parse("/coverage/?part=luck&by=stage&across=stage&off=mood").view,
    ).toEqual(COVERAGE);
    expect(parse("/?show=dragon&as=3d&by=mood&sort=-luck")).toEqual({
      view: LIBRARY,
      open: null,
    });
    expect(parse(`/rules/${ID}/?tab=nope&line=-3`).open).toEqual(
      openObject("rule", ID),
    );
    expect(
      parse("/graph/?as=sphere&at=here&nodes=x.abc&hide=dragon.rule&caught=me")
        .view,
    ).toEqual({ ...graphView("overview", { at: "here" }), hide: ["rule"] });
  });

  it.each(["not-a-uuid", "a/b", "50% #1?", "__proto__"])(
    "opens an object whose id is no UUID: %s",
    (id) => {
      const route: Route = {
        view: searchView(""),
        open: openObject("threat", id),
      };
      const { pathname, search } = new URL(
        hrefFor(route),
        "https://example.org",
      );
      expect(
        parseRoute({ pathname, search }, (one) =>
          one === id ? "threat" : null,
        ).open,
      ).toEqual(route.open);
    },
  );

  it("keeps what is open in the middle of its neighbours", () => {
    const walked: Route = {
      view: graphView("around", { at: OTHER, nodes: [shortId(ID)] }),
      open: openObject("rule", ID),
    };
    expect(settled(walked).view).toEqual(graphView("around", { at: ID }));
    const paths = { ...walked, view: graphView("paths", { at: OTHER }) };
    expect(settled(paths)).toBe(paths);
  });
});

describe("the ways into the graph", () => {
  it("leave an object open beside it, unless that would cover it", () => {
    const view = graphView("paths", { at: ID });
    expect(inGraph("paths", ID, false)).toEqual({ view });
    expect(inGraph("paths", ID, true)).toEqual({ view, open: null });
  });

  it("take a search along, and show the types it was made for", () => {
    expect(foundInGraph(searchView("lsass", "threat"))).toEqual(
      graphView("overview", { query: "lsass" }),
    );
    expect(foundInGraph(searchView("lsass")).hide).toEqual([]);
  });
});
