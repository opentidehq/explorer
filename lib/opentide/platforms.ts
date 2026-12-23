/**
 * The platforms opentide deploys to, named as its registry names them
 * (crates/opentide-schema/src/platforms.rs, `PLATFORMS`).
 */
const PLATFORM_LABELS = new Map([
  ["sentinel", "Microsoft Sentinel"],
  ["microsoft_defender", "Microsoft Defender"],
  ["splunk", "Splunk Enterprise Security"],
  ["sentinel_one", "SentinelOne"],
  ["crowdstrike", "CrowdStrike Falcon"],
  ["harfanglab", "HarfangLab"],
  ["carbon_black_cloud", "Carbon Black Cloud"],
  ["elastic", "Elastic Security"],
  ["sysdig", "Sysdig Secure"],
  ["bitdefender", "Bitdefender GravityZone"],
  ["graylog", "Graylog"],
  ["exabeam", "Exabeam New-Scale SIEM"],
  ["google_secops", "Google Security Operations"],
  ["datadog", "Datadog Cloud SIEM"],
  // Replaced by microsoft_defender (RFC 0021); older corpora still have it.
  ["defender_for_endpoint", "Microsoft Defender for Endpoint"],
]);

const IDS_BY_LABEL = new Map(
  [...PLATFORM_LABELS].map(([id, label]) => [foldPlatform(label), id]),
);

function foldPlatform(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "_");
}

/**
 * The identifier of a platform, however it is written: `google_secops` in a rule, `google
 * secops` in an export's summaries, `Google Security Operations` in a search.
 */
export function platformId(name: string): string {
  const id = foldPlatform(name);
  return IDS_BY_LABEL.get(id) ?? id;
}

/** The product's name; a platform the registry does not have keeps its own, spaced. */
export function platformLabel(name: string): string {
  const id = platformId(name);
  return PLATFORM_LABELS.get(id) ?? name.trim().replace(/_/g, " ");
}
