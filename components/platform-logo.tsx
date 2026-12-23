import { basePath } from "@/lib/explorer/route";
import { platformId, platformLabel } from "@/lib/opentide/platforms";

/** Files of public/platforms, as on opentide.org. */
const LOGOS = new Map([
  ["sentinel", "sentinel.svg"],
  ["microsoft_defender", "defender.svg"],
  ["defender_for_endpoint", "defender.svg"],
  ["splunk", "splunk.svg"],
  ["sentinel_one", "sentinelone.svg"],
  ["crowdstrike", "crowdstrike.svg"],
  ["harfanglab", "harfanglab.png"],
  ["carbon_black_cloud", "carbon-black.svg"],
  ["elastic", "elastic.svg"],
  ["sysdig", "falco.svg"],
  ["bitdefender", "bitdefender.svg"],
  ["graylog", "graylog.svg"],
  ["exabeam", "exabeam.png"],
  ["google_secops", "google-secops.svg"],
  ["datadog", "datadog.svg"],
]);

/** A platform's logo, or its name when it has none. `decorative` where the name is beside it. */
export function PlatformLogo({
  platform,
  size = 24,
  decorative = false,
}: {
  platform: string;
  size?: number;
  decorative?: boolean;
}) {
  const file = LOGOS.get(platformId(platform));
  const label = platformLabel(platform);
  if (!file) return decorative ? null : <span className="nologo">{label}</span>;
  return (
    // A static export has no image optimizer, and these are a few kilobytes.
    // oxlint-disable-next-line nextjs/no-img-element
    <img
      className="logo"
      src={`${basePath()}/platforms/${file}`}
      width={size}
      height={size}
      alt={decorative ? "" : label}
      title={decorative ? undefined : label}
    />
  );
}
