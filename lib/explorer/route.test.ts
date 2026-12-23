import { describe, expect, it } from "vitest";
import {
  hrefFor,
  LIBRARY,
  openObject,
  parseRoute,
  searchView,
  type Route,
} from "@/lib/explorer/route";

const ID = "0be66eea-4ae4-4544-811b-52651e20d744";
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
      "/coverage/?technique=T1003.001&matrix=ics",
      {
        view: { page: "coverage", matrix: "ics" },
        open: { kind: "technique", id: "T1003.001" },
      },
    ],
    [
      "/telemetry/?source=sentinel%3ASecurityEvent",
      {
        view: { page: "telemetry" },
        open: { kind: "source", key: "sentinel:SecurityEvent" },
      },
    ],
    [
      "/checks/?code=tide-schema",
      { view: { page: "checks", code: "tide-schema" }, open: null },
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
    expect(parse(`/?v=attack&o=${ID}`).view.page).toBe("coverage");
    expect(parse("/?v=visibility").view.page).toBe("telemetry");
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
    expect(parse("/?show=dragon&as=3d&by=mood&sort=-luck")).toEqual({
      view: LIBRARY,
      open: null,
    });
    expect(parse(`/rules/${ID}/?tab=nope&line=-3`).open).toEqual(
      openObject("rule", ID),
    );
  });
});
