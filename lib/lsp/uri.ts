import { encodePath } from "@/lib/opentide/safe-href";
import type { BundleObjectSummary } from "@/lib/opentide/types";

/**
 * The URI an object's document is opened under on the language server: its file in the
 * corpus (`objects/rules/….yaml`), which is what the server checks a file's family and name
 * against. An object the bundle gives no path gets one in its family's folder.
 */
export function objectUri(
  summary: Pick<BundleObjectSummary, "uuid" | "type" | "path">,
): string {
  const path = summary.path?.replace(/^\/+/, "");
  return path
    ? `file:///explorer/${encodePath(path)}`
    : `file:///explorer/objects/${summary.type}s/${summary.uuid}.yaml`;
}

/** The language id of an object's YAML. */
export const OBJECT_LANGUAGE = "opentide-yaml";
