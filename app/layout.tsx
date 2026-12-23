import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";
import { VISIBILITY_ATTRIBUTE, catalogDataUrl } from "@/lib/data/catalog";
import { hasVisibilitySync } from "@/lib/data/server";
import { geist, jetbrainsMono } from "@/lib/fonts";
import { VISIBILITY_FILE } from "@/lib/opentide/visibility";
import { openGraph, siteName } from "./open-graph";
import "@/styles/base.css";
import "@/styles/shell.css";
import "@/styles/code.css";
import "@/styles/library.css";
import "@/styles/object.css";
import "@/styles/graph.css";
import "@/styles/attack.css";
import "@/styles/coverage.css";
import "@/styles/visibility.css";
import "@/styles/checks.css";

export function generateMetadata(): Metadata {
  const name = siteName();
  return {
    title: { default: name, template: `%s · ${name}` },
    description:
      "Threats, the objectives and signals that describe how to detect them, and the rules that do, mapped to ATT&CK.",
    applicationName: name,
    openGraph: openGraph(),
  };
}

export const viewport: Viewport = { themeColor: "#001489" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const hasVisibility = hasVisibilitySync();
  // Start the catalogue's requests with the HTML, in parallel with the scripts.
  for (const file of [
    "explorer.bundle.json",
    "explorer.vocab.json",
    ...(hasVisibility ? [VISIBILITY_FILE] : []),
  ]) {
    preload(catalogDataUrl(file), { as: "fetch", crossOrigin: "anonymous" });
  }

  return (
    <html
      lang="en"
      className={`${geist.variable} ${jetbrainsMono.variable}`}
      {...(hasVisibility ? { [VISIBILITY_ATTRIBUTE]: "" } : {})}
    >
      <body>{children}</body>
    </html>
  );
}
