import { UUID_RE } from "@/lib/opentide/uuid";

/**
 * What corpus prose writes that plain Markdown leaves as text: bare web addresses, object
 * ids and tables. A small remark plugin rather than all of GitHub's Markdown.
 */

/** The parts of a Markdown tree this reads and writes (mdast). */
interface Node {
  type: string;
  value?: string;
  url?: string;
  children?: Node[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/** The address a named object id is given until it is drawn as a link to that object. */
export const OBJECT_HREF = "#object-";

const LINKABLE_RE =
  /https?:\/\/[^\s<>()[\]"'`]*[^\s<>()[\]"'`.,;:!?*]|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;

const text = (value: string): Node => ({ type: "text", value });

/** Text cut at its addresses and at the ids `isObject` knows. */
function linked(value: string, isObject: (id: string) => boolean): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  for (const match of value.matchAll(LINKABLE_RE)) {
    const [found] = match;
    const id = UUID_RE.test(found);
    if (id && !isObject(found)) continue;
    if (match.index > at) nodes.push(text(value.slice(at, match.index)));
    nodes.push({
      type: "link",
      url: id ? `${OBJECT_HREF}${found}` : found,
      children: [text(found)],
    });
    at = match.index + found.length;
  }
  if (at < value.length) nodes.push(text(value.slice(at)));
  return nodes;
}

const ROW_RE = /^\s*\|.*\|\s*$/;
const RULE_RE = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/;

/** A cell's text, with its `code`; other marks stay as they are written. */
function cell(source: string): Node {
  return {
    type: "tableCell",
    children: source
      .trim()
      .split(/(`[^`]+`)/)
      .filter(Boolean)
      .map((part) =>
        /^`.+`$/.test(part)
          ? { type: "inlineCode", value: part.slice(1, -1) }
          : text(part.replace(/\*\*/g, "")),
      ),
  };
}

/** The table a paragraph's source spells, or null. */
function table(source: string): Node | null {
  const lines = source.split("\n").filter((line) => line.trim());
  if (!RULE_RE.test(lines[1] ?? "") || !lines.every((l) => ROW_RE.test(l))) {
    return null;
  }
  lines.splice(1, 1);
  return {
    type: "table",
    children: lines.map((line) => ({
      type: "tableRow",
      children: line.trim().slice(1, -1).split("|").map(cell),
    })),
  };
}

function rewrite(
  node: Node,
  source: string,
  isObject: (id: string) => boolean,
): void {
  // A link's own text is not linked again.
  if (node.type === "link" || !node.children) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === "text") return linked(child.value ?? "", isObject);
    if (
      child.type === "inlineCode" &&
      UUID_RE.test(child.value ?? "") &&
      isObject(child.value!)
    ) {
      return linked(child.value!, isObject);
    }
    if (child.type === "paragraph") {
      const { start, end } = child.position ?? {};
      const found = table(source.slice(start?.offset ?? 0, end?.offset ?? 0));
      if (found) child = found;
    }
    rewrite(child, source, isObject);
    return [child];
  });
}

/** The plugin, for the ids `isObject` knows. */
export function remarkCorpus(isObject: (id: string) => boolean = () => false) {
  return () => (tree: Node, file: { value: unknown }) =>
    rewrite(tree, String(file.value), isObject);
}
