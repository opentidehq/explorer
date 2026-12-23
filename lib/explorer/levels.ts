/**
 * Levels, the most pressing first: a threat's criticality, an objective's priority, a
 * signal's or a rule's severity. Three vocabularies, one question: how much does it matter.
 */
export const LEVELS = [
  "Emergency",
  "Severe",
  "Critical",
  "High",
  "Medium",
  "Low",
  "Informational",
  "Baseline - Minor",
  "Baseline - Negligible",
] as const;
