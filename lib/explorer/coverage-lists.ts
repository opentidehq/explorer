import type { Catalog } from "@/lib/explorer/catalog";
import {
  NO_VALUE,
  valueLabel,
  valuesOf,
} from "@/lib/explorer/coverage-breakdown";
import { chainedThreats } from "@/lib/explorer/coverage-next";
import {
  CHECKS,
  coverageChecks,
  type CheckName,
} from "@/lib/explorer/coverage-quality";
import {
  rulesOfSource,
  signalsOfSource,
} from "@/lib/explorer/coverage-sources";
import {
  isDetected,
  standingOn,
  stepOf,
  threatStandings,
  type Standing,
  type ThreatStanding,
} from "@/lib/explorer/coverage-standing";
import { DIMENSIONS, type Dimension } from "@/lib/explorer/route";
import type { ObjectType } from "@/lib/opentide/types";
import { tokenize, writeClause, writeValue } from "@/lib/search/tokens";

/**
 * The objects behind a number, by a key an address can hold: a name, then what narrows it,
 * written as the search writes clauses. `none tactic:Execution` is the threats of Execution
 * that nothing detects. The number and its list come from the same facts, so they agree.
 */

const THREAT_LISTS = [
  "threats",
  "watched",
  "with-signals",
  "without-signals",
  "without-rule",
  "no-signal",
  "detected",
  "none",
  "objective",
  "partial",
  "rule",
  "production",
] as const;
type ThreatList = (typeof THREAT_LISTS)[number];

const SOURCE_LISTS = ["rules-reading", "signals-naming"] as const;
type SourceList = (typeof SOURCE_LISTS)[number];

export type ListName = ThreatList | SourceList | CheckName | "chained";

/** What narrows a list beside the dimensions: a log source's key, a threat's id. */
export type ListClauses = Partial<
  Record<Dimension | "source" | "threat", string>
>;

const CLAUSES = [...DIMENSIONS, "source", "threat"] as const;

export function listKey(name: ListName, clauses: ListClauses = {}): string {
  return [
    name,
    ...CLAUSES.flatMap((field) => {
      const value = clauses[field];
      return value === undefined ? [] : `${field}:${writeValue(value)}`;
    }),
  ].join(" ");
}

function parseKey(key: string): { name: string; clauses: ListClauses } {
  const [name = "", ...rest] = tokenize(key).map(({ text }) => text);
  const clauses: ListClauses = {};
  for (const token of rest) {
    const colon = token.indexOf(":");
    const field = CLAUSES.find((known) => known === token.slice(0, colon));
    if (field) clauses[field] = token.slice(colon + 1).replaceAll('"', "");
  }
  return { name, clauses };
}

export interface ObjectList {
  title: string;
  /** What narrows it, in words: `Execution, Microsoft Sentinel`. */
  within: string | null;
  of: ObjectType | "technique";
  ids: readonly string[];
  /** The search that finds the same objects; null when none can say it. */
  query: string | null;
}

function holds(name: ThreatList, threat: ThreatStanding, on: Standing) {
  switch (name) {
    case "threats":
      return true;
    case "watched":
      return on !== "none";
    case "with-signals":
      return threat.signals || isDetected(on);
    case "without-signals":
      return stepOf(threat) === "watched";
    case "without-rule":
      return stepOf(threat) === "signals";
    case "no-signal":
      return !threat.signals && !isDetected(on);
    case "detected":
      return isDetected(on);
    case "objective":
      return on === "objective" || on === "partial";
    default:
      return on === name;
  }
}

const TITLES: Record<Exclude<ListName, CheckName>, string> = {
  threats: "Threats",
  watched: "Threats an objective names",
  "with-signals": "Threats with a signal",
  "without-signals": "Threats whose objective has no signal",
  "without-rule": "Threats with a signal and no rule",
  "no-signal": "Threats without a rule or a signal",
  detected: "Threats a rule looks for",
  none: "Threats without an objective",
  objective: "Threats with an objective, no rule",
  partial: "Threats partly covered through a shared signal",
  rule: "Threats with a rule, none in production",
  production: "Threats with a rule in production",
  chained: "Threats chained to",
  "rules-reading": "Rules that depend on",
  "signals-naming": "Signals that name",
};

export const CHECK_TITLES: Record<CheckName, string> = {
  "objectives-without-rule": "Objectives without a rule",
  "signals-without-rule": "Signals no rule implements",
  "rules-without-threat": "Rules linked to no threat",
  "rules-not-in-production": "Rules not in production",
  "single-rule-techniques": "Techniques on a single rule",
  "single-platform-rules": "Rules on one platform only",
  "objectives-short-of-data": "Objectives short of data",
  "rules-by-age": "Rules by last change",
};

/** The search for a list of threats, where the grammar has the words for it. */
const QUERIES: Partial<Record<ThreatList, string>> = {
  threats: "",
  watched: "detection!=none",
  none: "detection:none",
  objective: "detection:objective",
  detected: "detection:rule",
};

const CHECK_QUERIES: Partial<Record<CheckName, string>> = {
  "objectives-without-rule": "detection:objective",
  "signals-without-rule": "detection:objective",
  "rules-not-in-production": "deploy!=production",
};

function threatQuery(name: ThreatList, clauses: ListClauses): string | null {
  const base = QUERIES[name];
  if (base === undefined) return null;
  // `platform:` finds what a platform's rules detect, and nothing about the rest.
  if (clauses.platform !== undefined && name !== "detected") return null;
  if (Object.values(clauses).includes(NO_VALUE)) return null;
  const parts = DIMENSIONS.flatMap((field) => {
    const value = clauses[field];
    return value === undefined ? [] : writeClause({ field, op: ":", value });
  });
  return [base, ...parts].filter(Boolean).join(" ");
}

function within(clauses: ListClauses): string | null {
  const words = DIMENSIONS.flatMap((field) => {
    const value = clauses[field];
    if (value === undefined) return [];
    return field === "surface" && value !== NO_VALUE
      ? value.split("::").join(", ")
      : valueLabel(field, value);
  });
  return words.length ? words.join(" · ") : null;
}

function threatList(
  catalog: Catalog,
  name: ThreatList,
  clauses: ListClauses,
): ObjectList {
  const { platform } = clauses;
  const wanted = DIMENSIONS.flatMap((field) => {
    const value = clauses[field];
    return value === undefined || field === "platform" ? [] : { field, value };
  });
  const ids = threatStandings(catalog).flatMap((threat) => {
    const on =
      platform === undefined ? threat.standing : standingOn(threat, platform);
    if (!holds(name, threat, on)) return [];
    const inside = wanted.every(({ field, value }) => {
      const values = valuesOf(threat, field);
      return value === NO_VALUE ? !values.length : values.includes(value);
    });
    return inside ? threat.id : [];
  });
  return {
    title: TITLES[name],
    within: within(clauses),
    of: "threat",
    ids,
    query: threatQuery(name, clauses),
  };
}

function includes<T extends string>(
  names: readonly T[],
  name: string,
): name is T {
  return (names as readonly string[]).includes(name);
}

/** The objects a key names, or null for one that means nothing here. */
export function objectList(catalog: Catalog, key: string): ObjectList | null {
  const { name, clauses } = parseKey(key);
  if (includes(THREAT_LISTS, name)) return threatList(catalog, name, clauses);
  if (includes(CHECKS, name)) {
    const check = coverageChecks(catalog).find((one) => one.name === name);
    if (!check) return null;
    const { of, rows } = check;
    return {
      title: CHECK_TITLES[name],
      within: null,
      of,
      ids: rows.map(({ id }) => id),
      query: CHECK_QUERIES[name] ?? null,
    };
  }
  if (name === "chained" && clauses.threat) {
    const summary = catalog.summaries.get(clauses.threat);
    if (!summary) return null;
    return {
      title: TITLES.chained,
      within: summary.name,
      of: "threat",
      ids: chainedThreats(catalog, summary.uuid),
      query: null,
    };
  }
  if (includes(SOURCE_LISTS, name) && clauses.source) {
    const { source, tactic } = clauses;
    const rules = name === "rules-reading";
    const ids = (rules ? rulesOfSource : signalsOfSource)(catalog, source);
    return {
      title: TITLES[name],
      within: [source.replace(/^[^:]*:/, ""), tactic]
        .filter(Boolean)
        .join(" · "),
      of: rules ? "rule" : "signal",
      ids: ids.filter(
        (id) =>
          !tactic || catalog.facts.get(id)?.tactics.includes(tactic) === true,
      ),
      query: null,
    };
  }
  return null;
}
