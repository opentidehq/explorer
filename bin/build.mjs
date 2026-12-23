/**
 * `opentide-explorer build`: a static explorer for a corpus's exports. Runs the same way
 * from the npm package (`npx @opentide/explorer build`) and from a git checkout: the app is
 * copied to a folder of its own, built there, and the folder removed.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { vendorLsp } from "../scripts/fetch-lsp.mjs";
import { copyExport } from "../scripts/lib/site-export.mjs";
import { slimBundle } from "../scripts/lib/slim-bundle.mjs";
import {
  collectCorpusValues,
  isSlimVocab,
  slimVocabIndex,
} from "../scripts/lib/slim-vocab.mjs";
import {
  VOCAB_PACK,
  VOCAB_PACK_FILE,
  readVocabPack,
} from "../scripts/lib/vocab-pack.mjs";
import { UsageError, normalizeBasePath, parseOptions } from "./args.mjs";

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

export const DEFAULT_OUTPUT = path.join("out", "explorer");

const HELP = `Usage: opentide-explorer build --exports-dir <path> [options]

Builds the static explorer for the exports \`opentide generate explorer\` writes.

Options:
  --exports-dir <path>   Directory with explorer.bundle.json (required)
  --output <path>        Where the site is written (default: ${DEFAULT_OUTPUT});
                         replaces an earlier build there, and nothing else
  --base-path <path>     Path the site is served under (e.g. /library)
  -h, --help             Show this help
`;

/**
 * @typedef {{ exportsDir: string, output: string, basePath: string }} BuildOptions
 */

/**
 * Options after the `build` subcommand, or null for `--help`.
 * @param {string[]} argv
 * @returns {BuildOptions | null}
 */
export function parseBuildArgs(argv) {
  const options = parseOptions(argv, ["exports-dir", "output", "base-path"]);
  if (options.help) {
    console.log(HELP);
    return null;
  }
  if (!options["exports-dir"]) {
    throw new UsageError("--exports-dir is required");
  }
  return {
    exportsDir: options["exports-dir"],
    output: options.output ?? DEFAULT_OUTPUT,
    basePath: normalizeBasePath(options["base-path"] ?? ""),
  };
}

/** The files a site's `data/` may hold. */
const BUNDLE = "explorer.bundle.json";
const SLIM_VOCAB = "explorer.vocab.json";
/** Opt-in (`opentide generate explorer --include-visibility`): only then a Visibility view. */
const VISIBILITY = "explorer.visibility.json";
/** The full index, which exports may hold in place of the slim vocabulary. */
const FULL_VOCAB = "vocab.index.json";

/** @param {string} file */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(
      `Cannot read ${file}: ${error instanceof Error ? error.message : error}`,
      { cause: error },
    );
  }
}

/**
 * The corpus's vocabulary: the exports' own when they have one, else the terms the corpus
 * uses from the pack.
 * @param {string} exportsDir
 * @param {unknown[]} objects
 * @param {string} packFile
 */
function corpusVocabulary(exportsDir, objects, packFile) {
  const slimFile = path.join(exportsDir, SLIM_VOCAB);
  if (fs.existsSync(slimFile)) {
    const slim = readJson(slimFile);
    if (!isSlimVocab(slim)) {
      throw new Error(`${slimFile} is not an explorer vocabulary`);
    }
    return slim;
  }
  const fullFile = path.join(exportsDir, FULL_VOCAB);
  const index = fs.existsSync(fullFile)
    ? readJson(fullFile)
    : readVocabPack(packFile);
  if (!index) {
    throw new Error(
      `No vocabulary: the site would show ATT&CK techniques and actors as bare ids. ` +
        `The npm package ships one (${VOCAB_PACK}); in a git checkout, set ` +
        `SPECIFICATIONS_REPO_ROOT to a checkout of opentidehq/specifications and run ` +
        `\`pnpm codegen:specs\`.`,
    );
  }
  return slimVocabIndex(index, collectCorpusValues(objects));
}

/**
 * Write the site's data for `exportsDir` into `dataDir`, which holds nothing else after.
 * @param {string} exportsDir
 * @param {string} dataDir
 * @param {string} [packFile]
 */
export function writeData(exportsDir, dataDir, packFile = VOCAB_PACK_FILE) {
  const bundleFile = path.join(exportsDir, BUNDLE);
  if (!fs.existsSync(bundleFile)) {
    throw new Error(
      `Missing ${bundleFile}: run \`opentide generate explorer\` first`,
    );
  }
  const raw = readJson(bundleFile);
  let bundle;
  try {
    bundle = slimBundle(raw);
  } catch (error) {
    throw new Error(
      `${bundleFile} is not an explorer bundle: ${error instanceof Error ? error.message : error}`,
      { cause: error },
    );
  }
  const vocab = corpusVocabulary(
    exportsDir,
    Object.values(bundle.flatIndex),
    packFile,
  );

  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, BUNDLE), JSON.stringify(bundle));
  fs.writeFileSync(path.join(dataDir, SLIM_VOCAB), JSON.stringify(vocab));
  const visibility = path.join(exportsDir, VISIBILITY);
  if (fs.existsSync(visibility)) {
    readJson(visibility);
    fs.copyFileSync(visibility, path.join(dataDir, VISIBILITY));
  }
  return { objects: bundle.summaries.length };
}

/**
 * `dir` with symlinks resolved, as far as it exists.
 * @param {string} dir
 * @returns {string}
 */
function realPath(dir) {
  const resolved = path.resolve(dir);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    const parent = path.dirname(resolved);
    return parent === resolved
      ? resolved
      : path.join(realPath(parent), path.basename(resolved));
  }
}

/**
 * Whether `inner` is `outer` or inside it.
 * @param {string} outer
 * @param {string} inner
 */
function holds(outer, inner) {
  const rel = path.relative(realPath(outer), realPath(inner));
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  );
}

/**
 * Throw unless `output` can be replaced by a build: it is missing, empty, or an earlier
 * build, and holds none of `keep`. A mistyped `--output` must never empty a folder of
 * someone's own files.
 * @param {string} output
 * @param {string[]} keep
 */
export function assertReplaceable(output, keep) {
  const target = path.resolve(output);
  const held = keep.find((dir) => holds(target, dir));
  if (held) {
    throw new Error(`Refusing to replace ${target}: it holds ${held}`);
  }
  if (!fs.existsSync(target)) return;
  if (!fs.statSync(target).isDirectory()) {
    throw new Error(`Refusing to replace ${target}: it is a file`);
  }
  const entries = fs.readdirSync(target);
  if (entries.includes(".git")) {
    throw new Error(
      `Refusing to replace ${target}: it is a git repository. Build elsewhere and copy the site in.`,
    );
  }
  if (entries.length && !entries.includes("_next")) {
    throw new Error(
      `Refusing to replace ${target}: it holds files that are not an explorer build. Pass an empty or new --output.`,
    );
  }
}

/**
 * Replace `output` with the static export in `exported`.
 * @param {string} exported
 * @param {string} output
 * @param {string[]} keep
 */
export function writeOutput(exported, output, keep) {
  assertReplaceable(output, keep);
  const target = path.resolve(output);
  fs.mkdirSync(target, { recursive: true });
  // Emptied rather than removed: it may be a mount point, or a server's working directory.
  for (const entry of fs.readdirSync(target)) {
    fs.rmSync(path.join(target, entry), { recursive: true, force: true });
  }
  copyExport(exported, target);
  // GitHub Pages drops folders that start with `_` (all of Next's) without it.
  fs.writeFileSync(path.join(target, ".nojekyll"), "");
}

const require = createRequire(import.meta.url);

/**
 * The path of a package's command-line script, run with this node: no package manager
 * needs to be on PATH, so the build works under npx as well as in a pnpm checkout.
 * @param {string} name
 */
function packageBin(name) {
  const manifestPath = require.resolve(`${name}/package.json`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const rel =
    typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.[name];
  if (!rel) throw new Error(`${name} has no ${name} command`);
  return path.join(path.dirname(manifestPath), rel);
}

/** What the app needs to build; everything else in the package stays behind. */
const APP_FILES = [
  "app",
  "components",
  "lib",
  "public",
  "next.config.ts",
  "postcss.config.mjs",
  "tsconfig.json",
];

/**
 * Link every package in `from` into `into`, keeping a name already linked: the first
 * directory given wins. Scoped packages (`@scope/name`) are linked one by one, so two
 * directories can each supply part of a scope.
 * @param {string} from
 * @param {string} into
 */
function linkPackages(from, into) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const source = path.join(from, entry.name);
    const target = path.join(into, entry.name);
    if (entry.name.startsWith("@") && entry.isDirectory()) {
      fs.mkdirSync(target, { recursive: true });
      linkPackages(source, target);
    } else if (!fs.existsSync(target)) {
      fs.symlinkSync(source, target, "junction");
    }
  }
}

/** The folder builds run in, beside the package's node_modules. */
const WORK_DIR = ".opentide-explorer";

/**
 * A fresh copy of the app to run `next build` in, never the package itself. Turbopack does
 * not compile sources inside `node_modules`, which is where npm, npx and pnpm install this
 * package, so the copy sits beside the outermost one (the project, or the npx cache). In a
 * git checkout it sits at the root, so a build leaves the checkout's own `public/data`,
 * `.next` and `out` alone. Each build has a folder of its own: two can run at once.
 *
 * The package's dependencies are linked into the copy's `node_modules`: those nested under
 * the package first, then the ones beside it (pnpm's virtual store, or the flat tree npm
 * hoists).
 * @param {string} packageRoot
 * @returns {{ app: string, root: string }} `root` holds the app and every dependency.
 */
export function stageApp(packageRoot) {
  const parts = packageRoot.split(path.sep);
  const outer = parts.indexOf("node_modules");
  const root =
    outer === -1
      ? packageRoot
      : parts.slice(0, outer).join(path.sep) + path.sep;
  const work = path.join(root, WORK_DIR);
  fs.mkdirSync(work, { recursive: true });
  // A build directory, never source: keep it out of the project's git status.
  fs.writeFileSync(path.join(work, ".gitignore"), "*\n");
  const app = fs.mkdtempSync(path.join(work, "build-"));
  // Tailwind looks for class names in whatever git does not ignore, and falls back to
  // everything, node_modules included, in a folder ignored whole: twice the stylesheet. It
  // stops looking for .gitignore files at a repository's root, so make this look like one.
  fs.mkdirSync(path.join(app, ".git"));

  // A checkout's public/data is another corpus's, from `pnpm dev`.
  const ownData = path.join(packageRoot, "public", "data");
  for (const name of APP_FILES) {
    fs.cpSync(path.join(packageRoot, name), path.join(app, name), {
      recursive: true,
      filter: (source) => source !== ownData,
    });
  }

  const modules = path.join(app, "node_modules");
  fs.mkdirSync(modules);
  const nested = path.join(packageRoot, "node_modules");
  if (fs.existsSync(nested)) linkPackages(nested, modules);
  if (outer !== -1) {
    linkPackages(
      parts.slice(0, parts.lastIndexOf("node_modules") + 1).join(path.sep),
      modules,
    );
  }
  return { app, root: path.resolve(root) };
}

/**
 * Remove a staged app, and the folder builds run in once no other build uses it.
 * @param {string} app
 */
export function removeStage(app) {
  fs.rmSync(app, { recursive: true, force: true, maxRetries: 3 });
  const work = path.dirname(app);
  if (fs.readdirSync(work).every((name) => name === ".gitignore")) {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** A command that failed, or was stopped, with the code this process should exit with. */
class CommandError extends Error {
  /**
   * @param {string} message
   * @param {number} exitCode
   */
  constructor(message, exitCode) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** @type {NodeJS.Signals[]} */
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * Run a node script to its end. Ctrl+C or a signal stops the script first, then fails with
 * the shell's code for it (130 for SIGINT), so the caller can clean up.
 * @param {string[]} args
 * @param {{ cwd: string, env: NodeJS.ProcessEnv }} options
 * @returns {Promise<void>}
 */
export function runNode(args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      ...options,
      stdio: "inherit",
    });
    /** @type {NodeJS.Signals | null} */
    let stopped = null;
    const stop = (/** @type {NodeJS.Signals} */ signal) => {
      stopped = signal;
      child.kill(signal);
    };
    for (const signal of STOP_SIGNALS) process.on(signal, stop);
    const settle = (/** @type {() => void} */ done) => {
      for (const signal of STOP_SIGNALS) process.off(signal, stop);
      done();
    };
    child.once("error", (error) => settle(() => reject(error)));
    child.once("close", (code, signal) =>
      settle(() => {
        const by = stopped ?? signal;
        if (by) {
          const exitCode = 128 + (os.constants.signals[by] ?? 0);
          reject(new CommandError(`Stopped by ${by}`, exitCode));
        } else if (code) {
          reject(new CommandError("next build failed (see above)", 1));
        } else resolve();
      }),
    );
  });
}

/**
 * Build the static explorer for `options.exportsDir` into `options.output`.
 * @param {BuildOptions} options
 * @returns {Promise<string>} The output directory.
 */
export async function build(options) {
  const exportsDir = path.resolve(options.exportsDir);
  if (!fs.existsSync(exportsDir)) {
    throw new Error(`Exports directory not found: ${exportsDir}`);
  }
  const output = path.resolve(options.output);
  const keep = [PACKAGE_ROOT, exportsDir];
  // Before the build, not after it.
  assertReplaceable(output, keep);

  // The language server for hover and checks: a checkout downloads the pinned release once;
  // an installed package ships it.
  const checkout = !PACKAGE_ROOT.split(path.sep).includes("node_modules");
  const localLsp = process.env["OPENTIDE_LSP_WASM_DIR"];
  if (checkout && !localLsp) {
    await vendorLsp(path.join(PACKAGE_ROOT, "public", "lsp"));
  }

  const { app, root } = stageApp(PACKAGE_ROOT);
  try {
    const { objects } = writeData(exportsDir, path.join(app, "public", "data"));
    // A local build replaces the server in this site only, never in the package.
    if (localLsp || !checkout) {
      await vendorLsp(path.join(app, "public", "lsp"), { download: false });
    }

    console.log(`Building the explorer for ${objects} objects...`);
    await runNode([packageBin("next"), "build"], {
      cwd: app,
      env: {
        NEXT_TELEMETRY_DISABLED: "1",
        ...process.env,
        // A shell's NODE_ENV=development breaks a production build.
        NODE_ENV: "production",
        NEXT_PUBLIC_BASE_PATH: options.basePath,
        OPENTIDE_EXPLORER_ROOT: root,
      },
    });
    writeOutput(path.join(app, "out"), output, keep);
  } finally {
    removeStage(app);
  }
  console.log(`Static site written to ${output}`);
  return output;
}
