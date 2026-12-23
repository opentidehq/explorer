import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";

const description =
  "Which ATT&CK techniques this library's threats use, and which of them something detects.";

export const metadata: Metadata = { title: "Coverage", description };

export default function CoverageRoute() {
  return <ExplorerApp title="Coverage" lead={description} />;
}
