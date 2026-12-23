#!/usr/bin/env node
/**
 * Proves the npm package works as users get it: packs it, installs the tarball into an
 * empty project with npm, and with pnpm when it is on PATH (its store puts the package
 * deeper inside node_modules), and builds the fixture corpus with the installed CLI. The
 * site must name its ATT&CK techniques and carry the language server, and the project must
 * come out with nothing changed but the build output.
 *
 *   node scripts/check-package.mjs                  # needs a specifications checkout, as
 *                                                   # `npm pack` writes the vocabulary
 *   node scripts/check-package.mjs --keep <dir>     # and leaves the checked tarball there
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { expandVocab } from "./lib/slim-vocab.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Node refuses to spawn a Windows .cmd without a shell; the arguments are fixed paths.
const shell = process.platform === "win32";

/** @param {string} cmd */
function available(cmd) {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore", shell });
    return true;
  } catch {
    return false;
  }
}

/**
 * The fixture bundle as `opentide generate explorer` writes it (0.1): every object again in
 * `models`, a signal's objective in `owner`, and no vocabulary beside it.
 */
function cliBundle() {
  const fixture = JSON.parse(
    fs.readFileSync(path.join(ROOT, "scripts", "fixture-bundle.json"), "utf8"),
  );
  const bundle = fixture["explorer.bundle.json"];
  /** @type {Record<string, Record<string, unknown>>} */
  const models = { threat: {}, objective: {}, signal: {}, rule: {} };
  for (const { uuid, type } of bundle.summaries) {
    if (type === "signal") {
      const { _objective, metadata: _, ...signal } = bundle.flatIndex[uuid];
      bundle.flatIndex[uuid] = { ...signal, owner: _objective };
    }
    const bucket = models[type];
    if (bucket) bucket[uuid] = bundle.flatIndex[uuid];
  }
  return { ...bundle, version: "0.1.0", models, signals: models.signal };
}

/** Next's stylesheet is about 70 KB; twice that means Tailwind scanned node_modules. */
const MAX_CSS_BYTES = 120_000;

/**
 * Throw unless the site in `out` is whole: pages, data with names, the language server.
 * @param {string} out
 */
function checkSite(out) {
  const files = fs
    .readdirSync(out, { recursive: true })
    .map((file) => String(file).split(path.sep).join("/"));
  for (const file of [
    "index.html",
    "lsp-worker.js",
    "lsp/opentide_wasm.js",
    "lsp/opentide_wasm_bg.wasm",
    "lsp/manifest.json",
  ]) {
    if (!files.includes(file)) throw new Error(`the site has no ${file}`);
  }
  const data = files.filter((file) => file.startsWith("data/")).toSorted();
  const expected = ["data/explorer.bundle.json", "data/explorer.vocab.json"];
  if (data.join() !== expected.join()) {
    throw new Error(`the site's data is ${data.join(", ")}`);
  }

  const read = (/** @type {string} */ file) =>
    JSON.parse(fs.readFileSync(path.join(out, file), "utf8"));
  const bundle = read("data/explorer.bundle.json");
  if (bundle.models) throw new Error("the site ships every object twice");
  for (const { uuid, type } of bundle.summaries) {
    if (!files.includes(`${type}s/${uuid}/index.html`)) {
      throw new Error(`the site has no page for ${type} ${uuid}`);
    }
    if (type === "signal" && !bundle.flatIndex[uuid]._objective) {
      throw new Error(`signal ${uuid} is not linked to its objective`);
    }
  }
  const attack = expandVocab(read("data/explorer.vocab.json"))["att&ck"];
  for (const id of new Set(
    bundle.summaries.flatMap(
      (/** @type {{ techniques: string[] }} */ s) => s.techniques,
    ),
  )) {
    const name = attack?.[id]?.name;
    if (typeof name !== "string" || !name || name === id) {
      throw new Error(`technique ${id} has no name`);
    }
  }
  const css = files
    .filter((file) => file.endsWith(".css"))
    .reduce((sum, file) => sum + fs.statSync(path.join(out, file)).size, 0);
  if (css === 0 || css > MAX_CSS_BYTES) {
    throw new Error(`the site has ${css} bytes of CSS`);
  }
}

/**
 * Install the tarball into a fresh project with `manager` and build the fixture corpus.
 * @param {string} work
 * @param {string} tarball
 * @param {"npm" | "pnpm"} manager
 */
function installAndBuild(work, tarball, manager) {
  const project = path.join(work, `project-${manager}`);
  const exportsDir = path.join(project, ".opentide", "exports");
  fs.mkdirSync(exportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(exportsDir, "explorer.bundle.json"),
    JSON.stringify(cliBundle()),
  );
  fs.writeFileSync(
    path.join(project, "package.json"),
    '{"name":"project","private":true}\n',
  );

  const run = (
    /** @type {string} */ cmd,
    /** @type {string[]} */ args,
    /** @type {NodeJS.ProcessEnv} */ env = {},
  ) =>
    execFileSync(cmd, args, {
      cwd: project,
      stdio: "inherit",
      shell,
      env: { ...process.env, ...env },
    });
  if (manager === "npm")
    run("npm", ["install", "--no-audit", "--no-fund", tarball]);
  else run("pnpm", ["add", tarball]);
  // A corpus is a git repository, which changes where Tailwind looks for class names.
  run("git", ["init", "--quiet"]);
  const manifest = fs.readFileSync(path.join(project, "package.json"), "utf8");

  const [cli, ...prefix] = manager === "npm" ? ["npx"] : ["pnpm", "exec"];
  // Once installed, a build needs no network: a proxy that answers nothing proves it.
  const offline = "http://127.0.0.1:9";
  run(
    /** @type {string} */ (cli),
    [
      ...prefix,
      "opentide-explorer",
      "build",
      "--exports-dir",
      ".opentide/exports",
    ],
    {
      HTTP_PROXY: offline,
      HTTPS_PROXY: offline,
      http_proxy: offline,
      https_proxy: offline,
    },
  );

  try {
    checkSite(path.join(project, "out", "explorer"));
  } catch (error) {
    throw new Error(`${manager}: ${/** @type {Error} */ (error).message}`, {
      cause: error,
    });
  }
  if (fs.existsSync(path.join(project, ".opentide-explorer"))) {
    throw new Error(`${manager}: the build left .opentide-explorer behind`);
  }
  if (
    fs.readFileSync(path.join(project, "package.json"), "utf8") !== manifest
  ) {
    throw new Error(`${manager}: building changed the project's package.json`);
  }
  console.log(
    `Installed with ${manager}, the package builds the fixture corpus.`,
  );
}

const { values: options } = parseArgs({
  options: { keep: { type: "string" } },
});

const work = fs.mkdtempSync(path.join(os.tmpdir(), "explorer-package-"));
try {
  const packed = execFileSync(
    "npm",
    ["pack", "--silent", "--pack-destination", work],
    {
      cwd: ROOT,
      encoding: "utf8",
      shell,
    },
  )
    .trim()
    .split("\n")
    .at(-1);
  const tarball = path.join(work, /** @type {string} */ (packed));

  // `npx @opentide/explorer` names no command: npx runs the package's only bin, or the
  // one named after it, and fails when it cannot tell which.
  // A relative path: npx runs an absolute one as a command instead of installing it.
  const version = execFileSync("npx", ["--yes", `./${packed}`, "--version"], {
    cwd: work,
    encoding: "utf8",
    shell,
  }).trim();
  console.log(`npx <package> runs the CLI (${version}).`);

  installAndBuild(work, tarball, "npm");
  if (available("pnpm")) installAndBuild(work, tarball, "pnpm");
  else console.warn("pnpm is not on PATH: skipped the pnpm install.");

  if (options.keep) {
    fs.mkdirSync(options.keep, { recursive: true });
    fs.copyFileSync(
      tarball,
      path.join(options.keep, /** @type {string} */ (packed)),
    );
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
