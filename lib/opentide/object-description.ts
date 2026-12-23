import { asRecord, asText } from "@/lib/opentide/json";
import type { ObjectBody } from "@/lib/opentide/types";

/** The prose that describes an object, wherever its type keeps it. */
export function extractObjectDescription(
  body: ObjectBody | undefined | null,
): string | null {
  const sections = [
    body,
    asRecord(body?.["threat"]),
    asRecord(body?.["objective"]),
  ];
  for (const section of sections) {
    const text = asText(section?.["description"]);
    if (text) return text;
  }
  return null;
}
