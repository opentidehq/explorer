import type { Catalog } from "@/lib/explorer/catalog";
import type { ObjectFacts } from "@/lib/explorer/facts";
import {
  objectiveRules,
  ruleCoverage,
  signalRules,
} from "@/lib/opentide/coverage";
import { childs, effectiveSignals } from "@/lib/opentide/graph";
import { platformId } from "@/lib/opentide/platforms";

/**
 * How far the library gets for each threat, from nothing to a rule in production. Every
 * number of the coverage view is a count of these.
 *
 * - `none`: no objective names it.
 * - `objective`: an objective says what to look for, and no rule looks for it.
 * - `partial`: the same, and a rule of another objective that shares a signal looks for some
 *   of it. Never counted as detected (specs/objects/objective-1.1, RFC 0011).
 * - `rule`: a rule on an objective that names it.
 * - `production`: such a rule runs in production.
 */
export const STANDINGS = [
  "none",
  "objective",
  "partial",
  "rule",
  "production",
] as const;
export type Standing = (typeof STANDINGS)[number];

export interface ThreatStanding {
  id: string;
  facts: ObjectFacts;
  standing: Standing;
  /** An objective that names it uses a signal. */
  signals: boolean;
  /** The rules on an objective that names it, by the platform they are for. */
  platforms: ReadonlyMap<string, "rule" | "production">;
  /** The platforms of the rules that cover part of it. */
  partly: ReadonlySet<string>;
}

const productions = new WeakMap<Catalog, ReadonlySet<string>>();

/** Rules in production on any platform: what `deploy:production` finds. */
export function rulesInProduction(catalog: Catalog): ReadonlySet<string> {
  let ids = productions.get(catalog);
  if (!ids) {
    ids = new Set(catalog.bundle.stagingIndex?.productionObjects);
    productions.set(catalog, ids);
  }
  return ids;
}

/** Whether a rule is in production on one platform. */
function inProductionOn(
  catalog: Catalog,
  rule: string,
  platform: string,
): boolean {
  const deployments = catalog.bundle.stagingIndex?.deployments[rule];
  if (!deployments) return rulesInProduction(catalog).has(rule);
  return Object.entries(deployments).some(
    ([name, status]) =>
      platformId(name) === platform && status.toUpperCase() === "PRODUCTION",
  );
}

/** The platforms a rule is for, each once. */
export function rulePlatforms(catalog: Catalog, rule: string): string[] {
  const names = catalog.summaries.get(rule)?.platforms ?? [];
  return [...new Set(names.map(platformId))];
}

const libraries = new WeakMap<Catalog, readonly string[]>();

/** The platforms the library has a rule for, the one with the most rules first. */
export function libraryPlatforms(catalog: Catalog): readonly string[] {
  let names = libraries.get(catalog);
  if (!names) {
    const rules = new Map<string, number>();
    for (const { uuid } of catalog.byType.rule) {
      for (const platform of rulePlatforms(catalog, uuid)) {
        rules.set(platform, (rules.get(platform) ?? 0) + 1);
      }
    }
    names = [...rules]
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name);
    libraries.set(catalog, names);
  }
  return names;
}

/** The status a rule has on each platform it is for; null where the export has none. */
export function ruleStatuses(
  catalog: Catalog,
  rule: string,
): Array<{ name: string; status: string | null }> {
  const deployments = Object.entries(
    catalog.bundle.stagingIndex?.deployments[rule] ?? {},
  );
  const own = catalog.summaries.get(rule)?.status ?? null;
  return rulePlatforms(catalog, rule).map((name) => ({
    name,
    status:
      deployments.find(([platform]) => platformId(platform) === name)?.[1] ??
      own,
  }));
}

const standings = new WeakMap<Catalog, readonly ThreatStanding[]>();

/** Every threat and how far detection gets for it, by name. Computed once. */
export function threatStandings(catalog: Catalog): readonly ThreatStanding[] {
  let list = standings.get(catalog);
  if (!list) {
    const { graph, facts } = catalog;
    const production = rulesInProduction(catalog);
    /** Per rule, so that threats that share one do not each read its deployments. */
    const placed = new Map<string, Array<[string, "rule" | "production"]>>();
    const placesOf = (rule: string) => {
      let places = placed.get(rule);
      if (!places) {
        places = rulePlatforms(catalog, rule).map((platform) => [
          platform,
          inProductionOn(catalog, rule, platform) ? "production" : "rule",
        ]);
        placed.set(rule, places);
      }
      return places;
    };
    list = catalog.byType.threat.map(({ uuid: id }) => {
      const objectives = childs(graph, id);
      const rules = new Set<string>();
      const partial = new Set<string>();
      for (const objective of objectives) {
        const { direct, partial: shared } = objectiveRules(graph, objective);
        for (const rule of direct) rules.add(rule);
        for (const rule of shared) partial.add(rule);
      }
      const platforms = new Map<string, "rule" | "production">();
      for (const rule of rules) {
        for (const [platform, place] of placesOf(rule)) {
          if (platforms.get(platform) !== "production") {
            platforms.set(platform, place);
          }
        }
      }
      const standing: Standing = rules.size
        ? [...rules].some((rule) => production.has(rule))
          ? "production"
          : "rule"
        : partial.size
          ? "partial"
          : objectives.length
            ? "objective"
            : "none";
      return {
        id,
        facts: facts.get(id)!,
        standing,
        signals: objectives.some(
          (objective) => effectiveSignals(graph, objective).length > 0,
        ),
        platforms,
        partly: new Set(
          [...partial].flatMap((rule) =>
            placesOf(rule).map(([platform]) => platform),
          ),
        ),
      };
    });
    standings.set(catalog, list);
  }
  return list;
}

/**
 * How a threat stands on one platform: only that platform's rules look for it there, in full
 * or in part. A rule for another platform leaves it at what its objective says.
 */
export function standingOn(threat: ThreatStanding, platform: string): Standing {
  const place = threat.platforms.get(platform);
  if (place) return place;
  if (threat.partly.has(platform)) return "partial";
  return threat.standing === "none" ? "none" : "objective";
}

/** Whether a rule looks for it. */
export function isDetected(standing: Standing): boolean {
  return standing === "rule" || standing === "production";
}

export type StandingCounts = Record<Standing, number>;

export function noCounts(): StandingCounts {
  return { none: 0, objective: 0, partial: 0, rule: 0, production: 0 };
}

/** The steps from a known threat to a rule in production. */
export const STEPS = [
  "known",
  "watched",
  "signals",
  "detected",
  "production",
] as const;
export type Step = (typeof STEPS)[number];

/** The last step a threat gets to. A rule on an objective is past its signals. */
export function stepOf({ standing, signals }: ThreatStanding): Step {
  if (standing === "production") return "production";
  if (standing === "rule") return "detected";
  if (standing === "none") return "known";
  return signals ? "signals" : "watched";
}

export interface PathStep {
  step: Step;
  /** Threats that get at least this far. */
  count: number;
  /** Those that get no further. */
  stops: number;
  /** All of them, by how they stand. */
  counts: StandingCounts;
}

/** The path from a known threat to a rule in production, and where threats stop on it. */
export function coveragePath(catalog: Catalog): PathStep[] {
  const steps = STEPS.map((step): PathStep => ({
    step,
    count: 0,
    stops: 0,
    counts: noCounts(),
  }));
  for (const threat of threatStandings(catalog)) {
    const last = STEPS.indexOf(stepOf(threat));
    steps[last]!.stops += 1;
    for (let i = 0; i <= last; i += 1) {
      steps[i]!.count += 1;
      steps[i]!.counts[threat.standing] += 1;
    }
  }
  return steps;
}

/** Objectives no rule is on; one that shares a signal with a rule's covers part of it. */
export function objectivesWithoutRule(catalog: Catalog): {
  ids: string[];
  partial: ReadonlySet<string>;
} {
  const partial = new Set<string>();
  const ids = catalog.byType.objective.flatMap(({ uuid }) => {
    const rules = objectiveRules(catalog.graph, uuid);
    if (rules.direct.length) return [];
    if (rules.partial.length) partial.add(uuid);
    return uuid;
  });
  return { ids, partial };
}

export function signalsWithoutRule(catalog: Catalog): string[] {
  return catalog.byType.signal.flatMap(({ uuid }) =>
    signalRules(catalog.graph, uuid).length ? [] : uuid,
  );
}

/** Rules whose detection model is missing, or leads to no threat. */
export function rulesWithoutThreat(catalog: Catalog): string[] {
  return catalog.byType.rule.flatMap(({ uuid }) =>
    ruleCoverage(catalog.graph, uuid)?.threats.length ? [] : uuid,
  );
}

export function rulesNotInProduction(catalog: Catalog): string[] {
  const production = rulesInProduction(catalog);
  return catalog.byType.rule.flatMap(({ uuid }) =>
    production.has(uuid) ? [] : uuid,
  );
}
