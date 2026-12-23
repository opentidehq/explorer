import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";

const description =
  "How far detection gets in this library, where it stops, and what to work on next.";

export const metadata: Metadata = { title: "Coverage", description };

export default function CoverageRoute() {
  return <ExplorerApp title="Coverage" lead={description} />;
}
