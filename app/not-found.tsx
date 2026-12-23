import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";
import { siteName } from "./open-graph";

export const metadata: Metadata = { title: "Not found" };

/** `404.html`: the app says so itself, or finds the object a differently written address meant. */
export default function NotFound() {
  return <ExplorerApp title={siteName()} />;
}
