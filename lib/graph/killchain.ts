import { asRecord, asStrings } from "@/lib/opentide/json";
import type { ObjectBody } from "@/lib/opentide/types";

/** The kill chain step a threat names, or null. */
export function getThreatKillchain(
  body: ObjectBody | undefined,
): string | null {
  const values = asStrings(asRecord(body?.["threat"])?.killchain);
  return values.map((value) => value.trim()).find(Boolean) ?? null;
}
