import { describe, expect, it } from "vitest";
import { makeCatalog } from "@/lib/explorer/test-fixtures";
import { overlaps } from "@/lib/graph/geometry";
import { chained, idOf } from "@/lib/graph/graph-fixtures";
import { chosenLabels, type Labelled } from "@/lib/graph/labels";
import {
  clusterInput,
  groupedOverview,
  overviewModel,
  placesById,
} from "@/lib/graph/overview";
import { layOut } from "@/lib/graph/overview-client";
import { overviewLayout, packed } from "@/lib/graph/overview-layout";
import { relationGraph } from "@/lib/graph/relations";

const ROOM = { width: 120, height: 40 };

const LIBRARY = chained(
  ["t1", "t2", "t3", "t4", "t5", "t6", "t7"],
  ["t1 > t2", "t2 > t3", "t3 > t1", "t2 -| t4", "t5 > t6"],
  { o1: { threats: ["t5"] } },
);
const threats = LIBRARY.byType.threat.map(({ uuid }) => uuid);

describe("the library as clusters", () => {
  const model = overviewModel(relationGraph(LIBRARY), threats, () => true);

  it("has everything that is linked together, the largest and most linked first", () => {
    expect(model.clusters.map(({ ids }) => ids.length)).toEqual([4, 2]);
    expect(model.clusters[0]!.ids[0]).toBe(idOf("t2"));
    expect(model.clusters[0]!.links).toHaveLength(4);
    expect(model.degree.get(idOf("t2"))).toBe(3);
  });

  it("lists what no link leads to", () => {
    expect(model.alone).toEqual([idOf("t7")]);
  });

  it("falls apart as relations are turned off, and grows with other types", () => {
    const without = overviewModel(
      relationGraph(LIBRARY),
      threats,
      (relation) => relation === "form",
    );
    expect(without.clusters).toHaveLength(1);
    expect(without.alone).toHaveLength(5);
    const all = [...LIBRARY.summaries.keys()];
    expect(
      overviewModel(relationGraph(LIBRARY), all, () => true).clusters.map(
        ({ ids }) => ids.length,
      ),
    ).toEqual([4, 3]);
  });

  it("is laid out with the attack running to the right and no two marks together", async () => {
    const input = {
      clusters: model.clusters.map((cluster) =>
        clusterInput(cluster, () => ROOM),
      ),
      aspect: 1.6,
    };
    // Where there are no workers the page does it itself.
    const places = placesById(model, await layOut(input));
    expect(places.size).toBe(6);
    const xOf = (name: string) => places.get(idOf(name))!.x;
    // A circle starts at the most linked of it; its last link leads back.
    expect(xOf("t2")).toBeLessThan(xOf("t3"));
    expect(xOf("t3")).toBeLessThan(xOf("t1"));
    expect(xOf("t5")).toBeLessThan(xOf("t6"));
    const at = [...places.values()];
    at.forEach((one, i) => {
      for (const other of at.slice(i + 1)) {
        expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(
          20,
        );
      }
    });
    expect(placesById(model, overviewLayout(input))).toEqual(places);
  });
});

describe("the library by a value", () => {
  const threat = (name: string, surface: string[], links: string[] = []) => ({
    id: idOf(name),
    type: "threat" as const,
    name,
    body: {
      criticality: name === "t4" ? "Low" : "High",
      threat: {
        surface,
        chaining: links.map((to) => ({
          relation: "sequence::preceeds",
          vector: idOf(to),
        })),
      },
    },
  });
  const catalog = makeCatalog(
    [
      threat(
        "t1",
        ["Cloud::AWS", "OS::Windows::Server", "OS::Windows"],
        ["t2", "t3"],
      ),
      threat("t2", ["OS::Windows"]),
      threat("t3", ["Cloud::AWS::Storage", "OS::Windows"]),
      threat("t4", []),
    ],
    { [idOf("t1")]: { "sequence::preceeds": [idOf("t2"), idOf("t3")] } },
  );
  const ids = catalog.byType.threat.map(({ uuid }) => uuid);
  const by = (value: "surface" | "criticality", shown = true) =>
    groupedOverview(catalog, relationGraph(catalog), ids, () => shown, value);

  it("draws each object once, under what it names most, and says who else has it", () => {
    const { clusters, alone } = by("surface");
    expect(clusters.map(({ value, ids: own }) => [value!.label, own])).toEqual([
      ["OS › Windows", [idOf("t1"), idOf("t2")]],
      ["Cloud › AWS", [idOf("t3")]],
      ["No surface", [idOf("t4")]],
    ]);
    expect(clusters.map(({ having }) => having.length)).toEqual([3, 2, 1]);
    expect(alone).toEqual([]);
  });

  it("keeps the links from one cluster to another", () => {
    const { clusters, links, degree } = by("surface");
    expect(links).toHaveLength(2);
    expect(clusters[0]!.links).toHaveLength(1);
    expect(degree.get(idOf("t1"))).toBe(2);
    expect(by("surface", false).links).toEqual([]);
  });

  it("goes in the order a value has of its own", () => {
    expect(by("criticality").clusters.map(({ value }) => value!.key)).toEqual([
      "High",
      "Low",
    ]);
  });
});

describe("clusters on one sheet", () => {
  it("do not cover each other, and keep to its shape", () => {
    const shapes = [
      { width: 400, height: 300 },
      ...Array.from({ length: 80 }, (_, i) => ({
        width: 60 + (i % 5) * 20,
        height: 40 + (i % 3) * 20,
      })),
    ].map(({ width, height }) => ({
      width,
      height,
      boxes: [{ x: 0, y: 0, width, height }],
    }));
    const { at, width, height } = packed(shapes, 1.6);
    const boxes = at.map(({ x, y }, i) => ({ x, y, ...shapes[i]! }));
    boxes.forEach((one, i) => {
      for (const other of boxes.slice(i + 1)) {
        expect(overlaps(one, other)).toBe(false);
      }
    });
    expect(width / height).toBeGreaterThan(0.8);
    expect(width / height).toBeLessThan(3.2);
  });
});

describe("the names beside the marks", () => {
  const mark = (id: string, x: number, y: number, radius = 5): Labelled => ({
    id,
    x,
    y,
    radius,
    width: 80,
    height: 20,
  });
  const room = { width: 600, height: 400 };
  const none = new Set<string>();

  it("go under it, or to the side that is free", () => {
    const labels = chosenLabels(
      [mark("a", 300, 200), mark("b", 300, 216)],
      room,
      none,
      10,
    );
    expect(labels.map(({ id, side }) => `${id} ${side}`)).toEqual([
      "a right",
      "b under",
    ]);
  });

  it("do not cover each other, however many marks there are", () => {
    const marks = Array.from({ length: 300 }, (_, i) =>
      mark(`m${i}`, 20 + ((i * 37) % 560), 20 + ((i * 53) % 360), 4),
    );
    const labels = chosenLabels(marks, room, none, 100);
    expect(labels.length).toBeGreaterThan(5);
    const boxes = labels.map(({ left, top }) => ({
      x: left,
      y: top,
      width: 80,
      height: 20,
    }));
    boxes.forEach((one, i) => {
      for (const other of boxes.slice(i + 1)) {
        expect(overlaps(one, other)).toBe(false);
      }
    });
    expect(chosenLabels(marks, room, none, 3)).toHaveLength(3);
  });

  it("never cover one of the most linked, and always name what is asked for", () => {
    const hubs = Array.from({ length: 12 }, (_, i) =>
      mark(`hub${i}`, 40 + i * 45, 100, 8),
    );
    const small = mark("small", 60, 100, 3);
    const labels = chosenLabels([...hubs, small], room, new Set(["small"]), 50);
    expect(labels.some(({ id }) => id === "small")).toBe(true);
    for (const { id, left, top } of labels) {
      if (id === "small") continue;
      for (const { x, y, radius } of hubs) {
        const covers =
          left < x + radius &&
          left + 80 > x - radius &&
          top < y + radius &&
          top + 20 > y - radius;
        expect(covers).toBe(false);
      }
    }
  });

  it("are not written for what is out of sight", () => {
    expect(chosenLabels([mark("a", -500, 0)], room, none, 10)).toEqual([]);
  });
});
