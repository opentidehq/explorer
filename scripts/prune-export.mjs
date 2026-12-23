#!/usr/bin/env node
/** Last step of `pnpm build`: drop the route payloads from `out/` (lib/site-export.mjs). */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pruneExport } from "./lib/site-export.mjs";

const OUT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "out",
);
console.log(`Removed ${pruneExport(OUT)} unused route payloads from ${OUT}`);
