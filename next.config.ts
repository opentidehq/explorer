import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

// `opentide-explorer build` runs on a copy of the app and names the folder that holds the
// copy and its dependencies: a lockfile further up would make Next guess another.
const root = process.env.OPENTIDE_EXPLORER_ROOT || undefined;

const nextConfig: NextConfig = {
  output: "export",
  basePath: basePath || undefined,
  trailingSlash: true,
  turbopack: { root },
  outputFileTracingRoot: root,
  images: { unoptimized: true },
  // tsrs is the type checker (`pnpm typecheck`, which `pnpm build` and CI run
  // first); skip Next's own `tsc` pass so the project is not checked twice.
  // Next still needs the `typescript` package to write next-env.d.ts.
  typescript: { ignoreBuildErrors: true },
};

export default nextConfig;
