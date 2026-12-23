import { describe, expect, it } from "vitest";
import type { LibraryGroup, LibraryRow } from "@/lib/explorer/library";
import { listLayout, visibleRows } from "@/lib/explorer/rows";

const ROW = 32;
const HEADING = 30;

const group = (label: string, count: number): LibraryGroup => ({
  key: label,
  label,
  rows: Array.from(
    { length: count },
    (_, i) => ({ summary: { uuid: `${label}${i}` } }) as unknown as LibraryRow,
  ),
});
const layout = (groups: LibraryGroup[], folded: string[] = []) =>
  listLayout(groups, new Set(folded), ROW, HEADING);

describe("listLayout", () => {
  it("places rows under their headings", () => {
    const { tops, height, ids, first } = layout([group("a", 2), group("b", 1)]);
    expect([...tops]).toEqual([
      ["a0", 30],
      ["a1", 62],
      ["b0", 30 + 2 * ROW + 30],
    ]);
    expect(height).toBe(2 * HEADING + 3 * ROW);
    expect(ids).toEqual(["a0", "a1", "b0"]);
    expect(first).toBe("a0");
  });

  it("leaves the rows of a folded group out", () => {
    const { ids, height, count } = layout(
      [group("a", 2), group("b", 1)],
      ["a"],
    );
    expect(ids).toEqual(["b0"]);
    expect(count).toBe(1);
    expect(height).toBe(2 * HEADING + ROW);
  });

  it("gives a list without headings none of their height", () => {
    expect(layout([group("", 1)]).tops.get("0")).toBe(0);
    expect(layout([])).toMatchObject({ first: null, height: 0, count: 0 });
  });
});

describe("visibleRows", () => {
  const long = layout([group("a", 1000), group("b", 1000)]);

  it("draws what is in sight and little more, wherever the list is", () => {
    const [seen, ...others] = visibleRows(long, 500 * ROW, 800);
    expect(others).toEqual([]);
    expect(seen!.from).toBeLessThan(500);
    expect(seen!.to).toBeGreaterThan(525);
    expect(seen!.to - seen!.from).toBeLessThan(60);
  });

  it("draws both groups across their border", () => {
    const seen = visibleRows(long, 1000 * ROW, 800);
    expect(seen.map((part) => part.group.key)).toEqual(["a", "b"]);
    expect(seen[1]).toMatchObject({ from: 0, before: 1000 });
    expect(seen[0]!.to).toBe(1000);
  });
});
