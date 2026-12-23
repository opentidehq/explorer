import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { VISIBILITY_ATTRIBUTE, catalogDataUrl } from "@/lib/data/catalog";
import { hasVisibilitySync } from "@/lib/data/server";
import { inter, jetbrainsMono } from "@/lib/fonts";
import { VISIBILITY_FILE } from "@/lib/opentide/visibility";
import { OPEN_GRAPH } from "./open-graph";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "opentide library",
    template: "%s · opentide library",
  },
  description:
    "Explore the opentide library: threats, detection objectives, signals and rules, linked by the opentide ontology and mapped to ATT&CK.",
  applicationName: "opentide library",
  openGraph: OPEN_GRAPH,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f6fa" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0b" },
  ],
};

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
      className={`${inter.variable} ${jetbrainsMono.variable}`}
      {...(hasVisibility ? { [VISIBILITY_ATTRIBUTE]: "" } : {})}
      suppressHydrationWarning
    >
      <body className="h-dvh overflow-hidden">
        <ThemeProvider>
          <TooltipProvider delayDuration={300} skipDelayDuration={150}>
            {children}
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
