import type { Tlp } from "@/lib/opentide/visibility";

const MEANING: Record<Tlp, string> = {
  clear: "May be shared with anyone",
  green: "May be shared within the community, not publicly",
  amber: "For the organisation and its clients, on a need-to-know basis",
  "amber+strict": "For the organisation only, on a need-to-know basis",
  red: "For its named recipients only",
};

/** How far the export may travel, in the colours FIRST gives the label. */
export function TlpBadge({ tlp }: { tlp: Tlp }) {
  return (
    <span className="tlp" data-tlp={tlp} title={MEANING[tlp]}>
      TLP:{tlp.toUpperCase()}
    </span>
  );
}
