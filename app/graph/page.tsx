import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";

const description =
  "How this library's threats lead to one another, and what detects them on the way.";

export const metadata: Metadata = { title: "Graph", description };

export default function GraphRoute() {
  return <ExplorerApp title="Graph" lead={description} />;
}
