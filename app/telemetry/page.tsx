import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";

const description =
  "The log sources this library's rules read, and the ones it declares.";

export const metadata: Metadata = { title: "Telemetry", description };

export default function TelemetryRoute() {
  return <ExplorerApp title="Telemetry" lead={description} />;
}
