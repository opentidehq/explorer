import { describe, expect, it } from "vitest";
import { OBJECT_HREF, remarkCorpus } from "@/lib/explorer/prose";

const ID = "59548b96-9b01-414c-badd-c0bf2ab40d9a";
const OTHER = "59548b96-9b01-414c-badd-c0bf2ab40d9b";

type Tree = Parameters<ReturnType<ReturnType<typeof remarkCorpus>>>[0];

/** A document of one paragraph, after the plugin. */
function rewritten(
  source: string,
  child: Tree = { type: "text", value: source },
) {
  const paragraph: Tree = {
    type: "paragraph",
    children: [child],
    position: { start: { offset: 0 }, end: { offset: source.length } },
  };
  const tree: Tree = { type: "root", children: [paragraph] };
  remarkCorpus((id) => id === ID)()(tree, { value: source });
  return tree.children![0]!;
}

describe("remarkCorpus", () => {
  it("links bare addresses, without the punctuation that ends the sentence", () => {
    expect(rewritten("See https://example.org/a, then go.").children).toEqual([
      { type: "text", value: "See " },
      {
        type: "link",
        url: "https://example.org/a",
        children: [{ type: "text", value: "https://example.org/a" }],
      },
      { type: "text", value: ", then go." },
    ]);
  });

  it("links the ids it knows, in text and as code, and leaves the others", () => {
    const link = {
      type: "link",
      url: `${OBJECT_HREF}${ID}`,
      children: [{ type: "text", value: ID }],
    };
    expect(rewritten(`${ID} not ${OTHER}`).children).toEqual([
      link,
      { type: "text", value: ` not ${OTHER}` },
    ]);
    const code: Tree = { type: "inlineCode", value: ID };
    expect(rewritten(`\`${ID}\``, code).children).toEqual([link]);
  });

  it("does not link inside a link", () => {
    const link: Tree = {
      type: "link",
      url: "https://example.org",
      children: [{ type: "text", value: "https://example.org" }],
    };
    expect(rewritten("", structuredClone(link)).children).toEqual([link]);
  });

  it("reads a table, and leaves pipes that are none", () => {
    const table = rewritten("| Name | Use |\n|---|:-:|\n| `a` | **one** |");
    expect(table.type).toBe("table");
    expect(table.children).toHaveLength(2);
    expect(table.children![1]!.children!.map((cell) => cell.children)).toEqual([
      [{ type: "inlineCode", value: "a" }],
      [{ type: "text", value: "one" }],
    ]);
    expect(rewritten("| a | b |\n| c | d |").type).toBe("paragraph");
  });
});
