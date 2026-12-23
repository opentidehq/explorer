import { buildCatalog, type Catalog } from "@/lib/explorer/catalog";
import { FIXTURE_VOCAB } from "@/lib/explorer/test-fixtures";
import type { ObjectType, RawExplorerBundle } from "@/lib/opentide/types";
import { normalizeVisibility } from "@/lib/opentide/visibility";

/**
 * A library small enough to count by hand, with one threat at each step to a rule in production:
 *
 *   ALPHA    objective, signal, rule in production on Splunk
 *   BRAVO    objective, signal, rule in development on Splunk and Sentinel
 *   CHARLIE  objective, two signals (complete, partial), no rule
 *   DELTA    nothing
 *   ECHO     objective without a signal
 *   FOXTROT  objective that reuses ALPHA's signal: partly covered
 *
 * CHARLIE is chained to ALPHA and DELTA. LONE_RULE's objective names no threat.
 */

const uuid = (n: number) =>
  `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

export const [ALPHA, BRAVO, CHARLIE, DELTA, ECHO, FOXTROT] = [
  uuid(1),
  uuid(2),
  uuid(3),
  uuid(4),
  uuid(5),
  uuid(6),
] as const;
export const objectiveOf = (id: string) =>
  id.replace("0000-4000-9", "0001-4000-9");
export const signalOf = (id: string) =>
  id.replace("0000-4000-9", "0002-4000-9");
export const SECOND_SIGNAL = uuid(33);
export const LONE_OBJECTIVE = uuid(70);
export const ALPHA_RULE = uuid(81);
export const BRAVO_RULE = uuid(82);
export const LONE_RULE = uuid(83);

type Entry = [
  id: string,
  type: ObjectType,
  name: string,
  body: Record<string, unknown>,
  more?: { techniques?: string[]; actors?: string[]; platforms?: string[] },
];

const APT29 = "att&ck::G0016";

function threat(
  id: string,
  name: string,
  criticality: string | null,
  killchain: string | null,
  techniques: string[] = [],
  actors: string[] = [],
  surface: string[] = [],
): Entry {
  return [
    id,
    "threat",
    name,
    {
      ...(criticality ? { criticality } : {}),
      threat: {
        ...(killchain ? { killchain } : {}),
        "att&ck": techniques,
        actors,
        surface,
      },
    },
    { techniques, actors },
  ];
}

function objective(
  id: string,
  name: string,
  threats: string[],
  signals: unknown[],
  techniques: string[] = [],
): Entry {
  return [
    id,
    "objective",
    name,
    {
      metadata: { schema: "objective::1.1" },
      objective: { threats, signals, "att&ck": techniques },
    },
    { techniques },
  ];
}

const signal = (
  id: string,
  name: string,
  owner: string,
  data: Record<string, unknown>,
): Entry => [id, "signal", name, { _objective: owner, data }];

const rule = (
  id: string,
  name: string,
  model: string,
  modified: string,
  platforms: string[],
): Entry => [
  id,
  "rule",
  name,
  { detection_model: model, metadata: { modified } },
  { platforms },
];

const defined = (id: string) => ({ uuid: id });

const ENTRIES: Entry[] = [
  threat(
    ALPHA,
    "Alpha",
    "Emergency",
    "Delivery",
    ["T1547"],
    [APT29],
    ["OS::Windows"],
  ),
  threat(
    BRAVO,
    "Bravo",
    "Medium",
    "Execution",
    ["T1059.001"],
    [],
    ["OS::Windows::Server"],
  ),
  threat(
    CHARLIE,
    "Charlie",
    "High",
    "Execution",
    ["T1059"],
    [APT29],
    ["OS::Linux"],
  ),
  threat(DELTA, "Delta", "Severe", "Persistence", ["T1547", "T1566"]),
  threat(ECHO, "Echo", null, null),
  threat(FOXTROT, "Foxtrot", "Low", "Execution"),
  objective(
    objectiveOf(ALPHA),
    "Detect Alpha",
    [ALPHA],
    [defined(signalOf(ALPHA))],
  ),
  objective(
    objectiveOf(BRAVO),
    "Detect Bravo",
    [BRAVO],
    [defined(signalOf(BRAVO))],
  ),
  objective(
    objectiveOf(CHARLIE),
    "Detect Charlie",
    [CHARLIE],
    [defined(signalOf(CHARLIE)), defined(SECOND_SIGNAL)],
  ),
  objective(objectiveOf(ECHO), "Detect Echo", [ECHO], []),
  objective(
    objectiveOf(FOXTROT),
    "Detect Foxtrot",
    [FOXTROT],
    [{ reuse: signalOf(ALPHA) }, defined(signalOf(FOXTROT))],
  ),
  objective(LONE_OBJECTIVE, "Detect something", [], []),
  signal(signalOf(ALPHA), "Alpha runs", objectiveOf(ALPHA), {
    availability: "Complete",
    logsources: ["ProxyLogs"],
  }),
  signal(signalOf(BRAVO), "Bravo runs", objectiveOf(BRAVO), {}),
  signal(signalOf(CHARLIE), "Charlie runs", objectiveOf(CHARLIE), {
    availability: "Complete",
    requirements: "Process events",
  }),
  signal(SECOND_SIGNAL, "Charlie calls home", objectiveOf(CHARLIE), {
    availability: "Partial",
    logsources: ["DnsLogs"],
  }),
  signal(signalOf(FOXTROT), "Foxtrot runs", objectiveOf(FOXTROT), {
    availability: "Not Available",
  }),
  rule(ALPHA_RULE, "Alpha rule", objectiveOf(ALPHA), "2026-05-01", ["splunk"]),
  rule(BRAVO_RULE, "Bravo rule", objectiveOf(BRAVO), "2024-01-01", [
    "splunk",
    "sentinel",
  ]),
  rule(LONE_RULE, "Lone rule", LONE_OBJECTIVE, "2025-01-01", ["sentinel"]),
];

export function makeCoverageLibrary(
  visibility: Record<string, unknown> | null = null,
): Catalog {
  const raw = {
    version: "0.2.0",
    generatedAt: "",
    chaining: {
      [CHARLIE]: { "sequence::succeeds": [ALPHA] },
      [DELTA]: { "sequence::succeeds": [CHARLIE] },
    },
    flatIndex: Object.fromEntries(ENTRIES.map(([id, , , body]) => [id, body])),
    summaries: ENTRIES.map(([uuidOf, type, name, , more]) => ({
      uuid: uuidOf,
      type,
      name,
      techniques: more?.techniques ?? [],
      actors: more?.actors ?? [],
      platforms: more?.platforms ?? [],
      relatedCount: 0,
    })),
    stagingIndex: {
      deployments: {
        [ALPHA_RULE]: { splunk: "PRODUCTION" },
        [BRAVO_RULE]: { splunk: "DEVELOPMENT", sentinel: "STAGING" },
      },
      stagingObjects: [BRAVO_RULE],
      productionObjects: [ALPHA_RULE],
    },
  };
  return buildCatalog(
    raw as unknown as RawExplorerBundle,
    {
      ...FIXTURE_VOCAB,
      "att&ck": {
        ...FIXTURE_VOCAB["att&ck"],
        T1566: { name: "Phishing", stages: ["Initial Access"] },
      },
    },
    visibility
      ? normalizeVisibility({
          version: "1.0",
          present: true,
          tlp: "amber",
          ...visibility,
        })
      : null,
  );
}
