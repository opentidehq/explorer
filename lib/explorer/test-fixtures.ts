import { buildCatalog, type Catalog } from "@/lib/explorer/catalog";
import type { ObjectType, RawExplorerBundle } from "@/lib/opentide/types";
import type { VocabIndex } from "@/lib/opentide/vocab";

/** Small libraries for tests of what is listed, found and drawn. */

export interface FixtureObject {
  id: string;
  type: ObjectType;
  name?: string;
  techniques?: string[];
  actors?: string[];
  platforms?: string[];
  body: Record<string, unknown>;
}

const step = (name: string) => ({ name, stage: "Initial Foothold" });

export const FIXTURE_VOCAB: VocabIndex = {
  killchain: {
    Delivery: step("Delivery"),
    "Initial Foothold::Delivery": step("Delivery"),
    Persistence: step("Persistence"),
    "Initial Foothold::Persistence": step("Persistence"),
    Execution: step("Execution"),
  },
  actors: {
    "att&ck::G0016": { name: "[Enterprise] APT29", aliases: ["Cozy Bear"] },
  },
  "att&ck": {
    T1547: {
      name: "Autostart",
      stages: ["Privilege Escalation", "Persistence"],
    },
    T1059: { name: "Interpreter", stages: ["Execution"] },
    "T1059.001": { name: "Interpreter: PowerShell", stages: ["Execution"] },
  },
};

export function makeCatalog(
  objects: readonly FixtureObject[],
  chaining: Record<string, Record<string, string[]>> = {},
): Catalog {
  const raw = {
    version: "0.2.0",
    generatedAt: "",
    chaining,
    flatIndex: Object.fromEntries(objects.map(({ id, body }) => [id, body])),
    summaries: objects.map(({ id, type, name, ...rest }) => ({
      uuid: id,
      type,
      name: name ?? `The ${id}`,
      techniques: rest.techniques ?? [],
      actors: rest.actors ?? [],
      platforms: rest.platforms ?? [],
      relatedCount: 0,
    })),
  };
  return buildCatalog(raw as unknown as RawExplorerBundle, FIXTURE_VOCAB);
}

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const AXIOS = uuid(1);
export const POWERSHELL = uuid(2);
export const TICKET = uuid(3);
export const ZEBRA = uuid(4);
export const AXIOS_OBJECTIVE = uuid(5);
export const AXIOS_SIGNAL = uuid(6);
export const AXIOS_RULE = uuid(7);
export const POWERSHELL_OBJECTIVE = uuid(8);

/**
 * Four threats: one with a rule, one with an objective alone, one with nothing, and one that
 * states nothing about itself.
 */
export function makeLibrary(): Catalog {
  return makeCatalog(
    [
      {
        id: AXIOS,
        type: "threat",
        name: "Axios supply chain compromise",
        actors: ["att&ck::G0016"],
        body: {
          criticality: "Severe",
          metadata: { modified: "2026-04-28" },
          threat: {
            killchain: "Delivery",
            surface: ["Supply chain::npm"],
            actors: ["att&ck::G0016"],
          },
        },
      },
      {
        id: POWERSHELL,
        type: "threat",
        name: "Encoded PowerShell",
        techniques: ["T1059.001"],
        body: {
          criticality: "Medium",
          metadata: { modified: "2025-01-02" },
          threat: {
            killchain: "Execution",
            surface: ["OS::Windows"],
            "att&ck": ["T1059.001"],
          },
        },
      },
      {
        id: TICKET,
        type: "threat",
        name: "Golden ticket",
        body: {
          criticality: "High",
          metadata: { modified: "2026-04-02" },
          threat: { killchain: "Execution", surface: ["OS::Windows::Server"] },
        },
      },
      { id: ZEBRA, type: "threat", name: "Zebra", body: {} },
      {
        id: AXIOS_OBJECTIVE,
        type: "objective",
        name: "Detect the Axios compromise",
        body: {
          metadata: { created: "2026-05-01" },
          objective: { priority: "Critical", threats: [AXIOS] },
        },
      },
      {
        id: AXIOS_SIGNAL,
        type: "signal",
        name: "Install script starts a shell",
        body: { severity: "High", _objective: AXIOS_OBJECTIVE },
      },
      {
        id: AXIOS_RULE,
        type: "rule",
        name: "npm starts a shell",
        platforms: ["splunk"],
        body: {
          detection_model: AXIOS_OBJECTIVE,
          response: { alert_severity: "High" },
          configurations: { splunk: {} },
        },
      },
      {
        id: POWERSHELL_OBJECTIVE,
        type: "objective",
        name: "Detect encoded commands",
        body: { objective: { priority: "Low", threats: [POWERSHELL] } },
      },
    ],
    { [AXIOS]: { "sequence::succeeds": [TICKET] } },
  );
}
