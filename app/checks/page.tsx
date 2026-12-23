import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";

const description =
  "What opentide's language server finds in this library's files.";

export const metadata: Metadata = { title: "Checks", description };

export default function ChecksRoute() {
  return <ExplorerApp title="Checks" lead={description} />;
}
