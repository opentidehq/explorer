#!/usr/bin/env node
/**
 * @opentide/explorer CLI. The `opentide explorer` commands run this through npx:
 *
 *   opentide-explorer build --exports-dir .opentide/exports   static site → out/explorer
 *   opentide-explorer serve --exports-dir .opentide/exports   build, then serve on localhost
 *   opentide-explorer serve --dir out/explorer                serve an existing build
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "../scripts/lib/is-main.mjs";
import { UsageError } from "./args.mjs";
import { build, parseBuildArgs } from "./build.mjs";
import { parseServeArgs, serve } from "./serve.mjs";

const PACKAGE_JSON = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "package.json",
);

const USAGE = `Usage: opentide-explorer <command> [options]

Commands:
  build      Build the static explorer for a corpus's exports
  serve      Build it, then serve it on localhost (or serve a build with --dir)
  --version  Print the version

Run opentide-explorer <command> --help for its options.
`;

/** @param {string[]} argv */
export async function run(argv) {
  const [command, ...rest] = argv;
  if (command === "--version" || command === "-v") {
    console.log(JSON.parse(fs.readFileSync(PACKAGE_JSON, "utf8")).version);
    return;
  }
  if (command === "build") {
    const options = parseBuildArgs(rest);
    if (options) await build(options);
    return;
  }
  if (command === "serve") {
    const options = parseServeArgs(rest);
    if (!options) return;
    const dir = options.build ? await build(options.build) : options.dir;
    if (dir) await serve(dir, options);
    return;
  }
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return;
  }
  throw new UsageError(
    `${command === undefined ? "No command given" : `Unknown command: ${command}`}\n\n${USAGE}`,
  );
}

if (isMain(import.meta.url)) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    // 2 for a command typed wrong, 128 + the signal when stopped, 1 for the rest.
    process.exitCode = error?.exitCode ?? 1;
  });
}
