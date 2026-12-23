import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";

const description =
  "Which ATT&CK techniques this library's threats use, and which of them something detects.";

export const metadata: Metadata = { title: "ATT&CK", description };

export default function AttackRoute() {
  return <ExplorerApp title="ATT&amp;CK" lead={description} />;
}
