import type { ObjectType } from "@/lib/opentide/types";

export const TYPE_LABELS: Record<ObjectType, string> = {
  threat: "Threat",
  objective: "Objective",
  signal: "Signal",
  rule: "Rule",
};

/** Also the first folder of an object's address: `/threats/<uuid>/`. */
export const TYPE_PLURALS: Record<ObjectType, string> = {
  threat: "threats",
  objective: "objectives",
  signal: "signals",
  rule: "rules",
};
