import { describe, expect, it } from "vitest";
import type { Catalog } from "@/lib/explorer/catalog";
import {
  aroundLayout,
  aroundModel,
  walkedTo,
  type AroundModel,
  type AroundOptions,
} from "@/lib/graph/around";
import { overlaps } from "@/lib/graph/geometry";
import { chained, idOf, nameIn } from "@/lib/graph/graph-fixtures";
import { relationGraph } from "@/lib/graph/relations";
import { getType } from "@/lib/opentide/graph";

function around(
  catalog: Catalog,
  centre: string,
  options: Partial<AroundOptions> = {},
): AroundModel {
  return aroundModel(relationGraph(catalog), {
    centre: idOf(centre),
    expanded: [],
    typeOf: (id) => getType(catalog.graph, id)!,
    shows: () => true,
    showsType: () => true,
    compare: (a, b) => nameIn(catalog, a).localeCompare(nameIn(catalog, b)),
    limit: () => 20,
    stops: () => false,
    ...options,
  });
}

/** `before -1: t1 t2`, for each group. */
const groupsOf = (catalog: Catalog, model: AroundModel) =>
  model.groups.map(
    ({ role, column, ids, more, missing }) =>
      `${role} ${column}: ${ids.map((id) => nameIn(catalog, id)).join(" ")}${more ? ` +${more}` : ""}${missing ? "missing" : ""}`,
  );

const CHAIN = chained(
  ["t1", "t2", "t3", "t4", "t5", "t6", "t7"],
  ["t1 > t3", "t2 => t3", "t3 > t4", "t4 > t5", "t3 -| t6", "t3 ~ t7"],
  {
    o1: { threats: ["t3"], signals: { s1: ["r1"], s2: [] } },
  },
);

describe("the neighbours of an object", () => {
  it("stand before it, after it, with it and where it is detected", () => {
    expect(groupsOf(CHAIN, around(CHAIN, "t3"))).toEqual([
      "before -1: t1 t2",
      "form 0: t6",
      "with 0: t7",
      "after 1: t4",
      "objective 1: o1",
      "signal 2: s1 s2",
      "rule 3: r1",
    ]);
  });

  it("show the whole of its detection from wherever it is looked at", () => {
    expect(groupsOf(CHAIN, around(CHAIN, "r1"))).toEqual([
      "signal -1: s1",
      "objective -2: o1",
      "threat -3: t3",
    ]);
    expect(groupsOf(CHAIN, around(CHAIN, "r1", { near: true }))).toEqual([
      "signal -1: s1",
    ]);
  });

  it("are counted where they are not in the picture, and come when asked for", () => {
    const id = idOf("t4");
    expect(around(CHAIN, "t3").nodes.get(id)).toMatchObject({
      hidden: 1,
      expanded: false,
      owner: idOf("t3"),
    });
    const opened = around(CHAIN, "t3", { expanded: [id] });
    expect(opened.nodes.get(id)).toMatchObject({ hidden: 0, expanded: true });
    expect(opened.nodes.get(idOf("t5"))).toMatchObject({ column: 2 });
  });

  it("are cut to a limit, but not for the sake of one or two", () => {
    const many = chained(
      ["t1", "t2", "t3", "t4", "t5", "t6"],
      ["t1 > t2", "t1 > t3", "t1 > t4", "t1 > t5", "t1 > t6"],
    );
    expect(groupsOf(many, around(many, "t1", { limit: () => 2 }))).toEqual([
      "after 1: t2 t3 +3",
    ]);
    expect(groupsOf(many, around(many, "t1", { limit: () => 3 }))).toEqual([
      "after 1: t2 t3 t4 t5 t6",
    ]);
  });

  it("leave out relations and types that are turned off", () => {
    const model = around(CHAIN, "t3", {
      shows: (relation) => relation !== "enables" && relation !== "with",
      showsType: (type) => type !== "objective",
    });
    expect(groupsOf(CHAIN, model)).toEqual([
      "before -1: t1",
      "form 0: t6",
      "after 1: t4",
    ]);
    expect(model.links).toHaveLength(3);
  });

  it("come once when an attack goes both ways, and say so", () => {
    const both = chained(["t1", "t2"], ["t1 > t2", "t2 => t1"]);
    const model = around(both, "t1");
    expect(groupsOf(both, model)).toEqual(["after 1: t2"]);
    expect(model.groups[0]!.both).toBe(1);
    expect(model.links).toHaveLength(2);
  });

  it("say where detection stops", () => {
    expect(groupsOf(CHAIN, around(CHAIN, "t5", { stops: () => true }))).toEqual(
      ["before -1: t4", "objective 1: missing"],
    );
  });
});

describe("the drawing of the neighbours", () => {
  const sizes = {
    width: 200,
    gapX: 60,
    gapY: 8,
    indent: 18,
    heightOf: (id: string) => (id === idOf("t4") ? 60 : 30),
  };

  it("has a column for each step, and nothing on top of anything", () => {
    const model = around(CHAIN, "t3", { expanded: [idOf("t4")] });
    const { boxes, titles, mores, gaps } = aroundLayout(model, sizes);
    const xOf = (name: string) => boxes.get(idOf(name))!.x;
    expect(xOf("t3")).toBe(0);
    expect(xOf("t1")).toBe(-260);
    expect(xOf("t5")).toBe(520);
    const all = [
      ...boxes.values(),
      ...[...titles, ...mores, ...gaps].map(({ box }) => box),
    ];
    all.forEach((one, i) => {
      for (const other of all.slice(i + 1)) {
        expect(overlaps(one, other)).toBe(false);
      }
    });
  });

  it("keeps the centre level and the others in their order as one is opened", () => {
    const names = Array.from({ length: 12 }, (_, i) => `t${i + 2}`);
    const wide = chained(
      ["t1", ...names, "t20", "t21", "t22"],
      [
        ...names.map((name) => `t1 > ${name}`),
        "t5 > t20",
        "t5 > t21",
        "t5 > t22",
      ],
    );
    const draw = (expanded: string[]) =>
      aroundLayout(around(wide, "t1", { expanded }), sizes).boxes;
    const closed = draw([]);
    const opened = draw([idOf("t5")]);
    expect(opened.get(idOf("t1"))).toEqual(closed.get(idOf("t1")));
    for (const name of names) {
      const was = closed.get(idOf(name))!;
      const is = opened.get(idOf(name))!;
      expect(is.x).toBe(was.x);
      // Three neighbours in a column of their own do not push the others about.
      expect(Math.abs(is.y - was.y)).toBeLessThan(1);
    }
    expect([...draw([idOf("t5")])]).toEqual([...opened]);
  });

  it("puts what an object is a form of over it", () => {
    const { boxes } = aroundLayout(around(CHAIN, "t3"), sizes);
    expect(boxes.get(idOf("t6"))!.y).toBeLessThan(boxes.get(idOf("t3"))!.y);
    expect(boxes.get(idOf("t7"))!.y).toBeGreaterThan(boxes.get(idOf("t3"))!.y);
  });
});

describe("the trail", () => {
  it("grows with every step, and is cut where the reader goes back to", () => {
    const trail = ["a", "b", "c"].reduce<readonly string[]>(walkedTo, []);
    expect(trail).toEqual(["a", "b", "c"]);
    expect(walkedTo(trail, "c")).toBe(trail);
    expect(walkedTo(trail, "a")).toEqual(["a"]);
    expect(walkedTo(trail, "d")).toEqual(["a", "b", "c", "d"]);
  });
});
