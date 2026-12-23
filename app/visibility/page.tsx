import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";

const description =
  "The log sources this library's rules read, and the ones it declares.";

export const metadata: Metadata = { title: "Visibility", description };

export default function VisibilityRoute() {
  return <ExplorerApp title="Visibility" lead={description} />;
}
