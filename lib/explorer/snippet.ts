import { extractObjectDescription } from "@/lib/opentide/object-description";
import type { ObjectBody } from "@/lib/opentide/types";

/** More than any row has room for. */
const LENGTH = 220;

const HEADING_RE = /^\s{0,3}(?:#{1,6}\s|[-=]{3,}\s*$)/;

/** The first words of an object's description, as plain text: its headings left out. */
export function snippet(body: ObjectBody | undefined): string {
  const text = extractObjectDescription(body);
  if (!text) return "";
  // A few lines hold the first sentence; the rest of a long description is never read.
  const words = text
    .slice(0, LENGTH * 4)
    .split("\n")
    .filter((line) => !HEADING_RE.test(line))
    .join(" ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`_>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return words.slice(0, LENGTH);
}
