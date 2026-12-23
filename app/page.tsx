import { ExplorerApp } from "@/components/shell/explorer-app";
import { siteName } from "./open-graph";

export default function LibraryRoute() {
  return <ExplorerApp title={siteName()} />;
}
