import { describe, expect, it } from "vitest";
import { libraryResult } from "@/lib/explorer/library";
import { chainOf, mapGroups } from "@/lib/explorer/map";
import { LIBRARY } from "@/lib/explorer/route";
import {
  AXIOS,
  AXIOS_OBJECTIVE,
  AXIOS_RULE,
  makeLibrary,
  TICKET,
  ZEBRA,
} from "@/lib/explorer/test-fixtures";

const catalog = makeLibrary();

describe("mapGroups", () => {
  const items = new Map(
    mapGroups(catalog, libraryResult(catalog, LIBRARY).groups)
      .flatMap((group) => group.items)
      .map((item) => [item.id, item]),
  );

  it("makes the most critical largest", () => {
    const weight = (id: string) => items.get(id)!.weight;
    expect(weight(AXIOS)).toBeGreaterThan(weight(TICKET));
    expect(weight(TICKET)).toBeGreaterThan(weight(ZEBRA));
  });

  it("says how far each is detected and what it is linked to, both ways", () => {
    expect(items.get(AXIOS)).toMatchObject({ detection: "rule" });
    expect(items.get(AXIOS)!.links).toContain(TICKET);
    expect(items.get(TICKET)!.links).toContain(AXIOS);
  });
});

describe("chainOf", () => {
  it("is what detects a threat and the threats beside it", () => {
    const { ids, links } = chainOf(catalog, AXIOS);
    for (const id of [AXIOS, AXIOS_OBJECTIVE, AXIOS_RULE, TICKET]) {
      expect(ids).toContain(id);
    }
    expect(links).toContainEqual({ source: AXIOS, target: TICKET });
  });

  it("is the object alone when nothing is linked to it", () => {
    expect(chainOf(catalog, ZEBRA)).toEqual({
      ids: new Set([ZEBRA]),
      links: [],
    });
  });
});
