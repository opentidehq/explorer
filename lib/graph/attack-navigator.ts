import { coverageLevel, shows } from "@/lib/graph/attack-columns";
import {
  COUNT_COLOURS,
  countFor,
  countScale,
  highestCount,
  scaleColour,
  stepLabel,
  stepOfCount,
} from "@/lib/graph/attack-overlay";
import type {
  AttackMatrixKind,
  AttackMatrixModel,
} from "@/lib/graph/attack-mapping";
import type { AttackColour, AttackShow } from "@/lib/explorer/route";

/**
 * An ATT&CK Navigator layer, in the layer file format 4.5:
 * https://github.com/mitre-attack/attack-navigator/blob/master/layers/spec/v4.5/layerformat.md
 */
export interface NavigatorLayer {
  name: string;
  versions: { attack?: string; navigator: string; layer: "4.5" };
  domain: "enterprise-attack" | "mobile-attack" | "ics-attack";
  description: string;
  sorting: 0;
  layout: {
    layout: "side";
    showID: true;
    showName: true;
    expandedSubtechniques: "annotated";
  };
  hideDisabled: false;
  techniques: NavigatorTechnique[];
  gradient: { colors: string[]; minValue: number; maxValue: number };
  legendItems: Array<{ label: string; color: string }>;
  selectTechniquesAcrossTactics: true;
}

export interface NavigatorTechnique {
  techniqueID: string;
  score: number;
  color: string;
  comment: string;
  enabled: true;
  metadata: Array<{ name: string; value: string }>;
}

const DOMAINS = {
  Enterprise: "enterprise-attack",
  Mobile: "mobile-attack",
  ICS: "ics-attack",
} as const satisfies Record<AttackMatrixKind, NavigatorLayer["domain"]>;

/** The Navigator the format's own example is written for; 4.9.0 and later read it. */
const NAVIGATOR = "5.2.0";

/** The matrix's colours (styles/attack.css), and a score that sorts and filters. */
const LEVELS = {
  gap: { color: "#f4a49c", score: 0, label: "Used, nothing detects it" },
  described: {
    color: "#ffedaa",
    score: 1,
    label: "Detection described, no rule",
  },
  rule: { color: "#ffcc00", score: 2, label: "A rule looks for it" },
} as const;

export interface LayerOptions {
  library: string;
  colour: AttackColour;
  /** The product the rules are for, when one is picked. */
  platform: string | null;
  actors: readonly string[];
  theirs: ReadonlySet<string> | null;
  actorCounts: ReadonlyMap<string, number>;
  show: AttackShow;
}

const COUNT_NAMES = {
  threats: "Threats",
  rules: "Rules",
  actors: "Actors",
} as const;

/** The techniques in sight that the library has something on, coloured as in the matrix. */
export function navigatorLayer(
  model: AttackMatrixModel,
  {
    library,
    colour,
    platform,
    actors,
    theirs,
    actorCounts,
    show,
  }: LayerOptions,
): NavigatorLayer {
  const counted = colour === "detection" ? null : colour;
  const highest = counted ? highestCount(model, counted, actorCounts) : 0;
  const scale = countScale(highest);
  const steps = scale.least.length;

  const techniques: NavigatorTechnique[] = [];
  for (const technique of model.techniqueById.values()) {
    const { techniqueId, objects } = technique;
    const level = coverageLevel(technique);
    if (level === "none" || !shows(show, technique, theirs)) continue;
    // `All` keeps what the actors do not use, and a layer has no way to dim it.
    if (theirs && !theirs.has(techniqueId)) continue;
    const count = counted ? countFor(technique, counted, actorCounts) : 0;
    if (counted && !count) continue;
    const names = (role: string) =>
      objects.flatMap((object) => (object.role === role ? object.name : []));
    techniques.push({
      techniqueID: techniqueId,
      score: counted ? count : LEVELS[level].score,
      color: counted
        ? scaleColour(stepOfCount(scale, count), steps)
        : LEVELS[level].color,
      comment: LEVELS[level].label,
      enabled: true,
      metadata: (
        [
          ["Threats", "threat"],
          ["Objectives", "objective"],
          ["Rules", "rule"],
        ] as const
      ).flatMap(([name, role]) => {
        const value = names(role).join(", ");
        return value ? { name, value } : [];
      }),
    });
  }

  const about = [
    counted ? `Coloured by ${counted}` : "Coloured by detection",
    platform ? `rules for ${platform}` : null,
    actors.length ? `techniques of ${actors.join(", ")}` : null,
  ].filter(Boolean);
  // `v20.0`: the format wants the number alone, and the Navigator knows major versions.
  const attack = /\d+/.exec(model.versionLabel ?? "")?.[0];
  return {
    name: [library, platform, ...actors].filter(Boolean).join(", "),
    versions: {
      ...(attack ? { attack } : {}),
      navigator: NAVIGATOR,
      layer: "4.5",
    },
    domain: DOMAINS[model.matrix],
    description: `${about.join(", ")}.`,
    sorting: 0,
    layout: {
      layout: "side",
      showID: true,
      showName: true,
      expandedSubtechniques: "annotated",
    },
    hideDisabled: false,
    techniques,
    gradient: counted
      ? {
          colors: [COUNT_COLOURS[0], COUNT_COLOURS.at(-1)!],
          minValue: 0,
          maxValue: Math.max(highest, 1),
        }
      : {
          colors: [LEVELS.gap.color, LEVELS.described.color, LEVELS.rule.color],
          minValue: 0,
          maxValue: 2,
        },
    legendItems: counted
      ? scale.least.map((_, i) => ({
          label: `${COUNT_NAMES[counted]}: ${stepLabel(scale, i)}`,
          color: scaleColour(i + 1, steps),
        }))
      : Object.values(LEVELS).map(({ label, color }) => ({ label, color })),
    selectTechniquesAcrossTactics: true,
  };
}
