#!/usr/bin/env node
/**
 * Vendors the opentide language server for the browser into `public/lsp/`: the
 * `opentide-wasm-web` release artifact (wasm-bindgen `--target web` glue, the module, and its
 * licences), checked against a pinned sha256. The explorer loads it lazily, in a worker
 * (`public/lsp-worker.js`), when an object with code is opened; a build without it still
 * works, with the regex highlighter and no hover or checks.
 *
 *   node scripts/fetch-lsp.mjs            # download the pinned release unless present
 *   OPENTIDE_LSP_WASM_DIR=<dir> node scripts/fetch-lsp.mjs   # copy a local build instead
 *
 * The npm package ships `public/lsp/`, so `npx @opentide/explorer build` works offline.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { isMain } from "./lib/is-main.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The opentide release the explorer runs, and its artifact's sha256 (from `SHA256SUMS`). */
export const LSP_PIN = {
  version: "1.2.0",
  sha256: "1122d4724d39efcb760f251f9c7e684cad0fcd66a9911c6c45da2b28033ab8b6",
};

/** @param {string} version */
export function artifactUrl(version) {
  return `https://github.com/opentidehq/opentide/releases/download/v${version}/opentide-wasm-web-v${version}.zip`;
}

/** What the explorer needs from the artifact: the glue and the module. */
export const REQUIRED = ["opentide_wasm.js", "opentide_wasm_bg.wasm"];
/** Written last; the client reads it to know the language server is there. */
export const MANIFEST = "manifest.json";

/** @param {Uint8Array} bytes */
export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * The files of a zip archive, stored or deflated. No dependency: the release zips are plain
 * (no zip64, no encryption), and anything else is refused rather than half-read.
 * @param {Buffer} zip
 * @returns {Map<string, Buffer>}
 */
export function unzip(zip) {
  // The end-of-central-directory record: the last 22 bytes, or earlier when there is a comment.
  let end = -1;
  for (
    let i = zip.length - 22;
    i >= Math.max(0, zip.length - 22 - 0xffff);
    i--
  ) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0)
    throw new Error("not a zip archive: no end of central directory");
  const count = zip.readUInt16LE(end + 10);
  let offset = zip.readUInt32LE(end + 16);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error("corrupt zip archive: bad central directory entry");
    }
    const flags = zip.readUInt16LE(offset + 8);
    const method = zip.readUInt16LE(offset + 10);
    const compressed = zip.readUInt32LE(offset + 20);
    const size = zip.readUInt32LE(offset + 24);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const local = zip.readUInt32LE(offset + 42);
    const name = zip.toString("utf8", offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue;
    if (flags & 1)
      throw new Error(`${name}: encrypted zip entries are not supported`);
    if (zip.readUInt32LE(local) !== 0x04034b50) {
      throw new Error(`${name}: corrupt zip archive: bad local header`);
    }
    const start =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + compressed);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = inflateRawSync(raw);
    else
      throw new Error(`${name}: unsupported zip compression method ${method}`);
    if (data.length !== size)
      throw new Error(`${name}: size mismatch after inflating`);
    files.set(name, data);
  }
  return files;
}

/**
 * A path inside `dir`, or an error for one that would leave it (`../`, absolute).
 * @param {string} dir
 * @param {string} name
 */
export function safeJoin(dir, name) {
  const target = path.resolve(dir, name);
  const rel = path.relative(dir, target);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`refusing to write ${JSON.stringify(name)} outside ${dir}`);
  }
  return target;
}

/**
 * Replace `dest` with `files`, then write the manifest.
 * @param {Map<string, Buffer>} files
 * @param {string} dest
 * @param {{ version: string; sha256: string | null; source: string }} manifest
 */
export function install(files, dest, manifest) {
  for (const name of REQUIRED) {
    if (!files.has(name))
      throw new Error(`the language server artifact has no ${name}`);
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const [name, data] of files) {
    // Type declarations are for bundlers; the page never loads them.
    if (name.endsWith(".d.ts")) continue;
    const target = safeJoin(dest, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  fs.writeFileSync(
    path.join(dest, MANIFEST),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

/**
 * Every file under `dir`, by its path relative to `dir` with `/` separators.
 * @param {string} dir
 * @returns {Map<string, Buffer>}
 */
export function readDir(dir) {
  const files = new Map();
  const walk = (/** @type {string} */ at) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        files.set(
          path.relative(dir, full).split(path.sep).join("/"),
          fs.readFileSync(full),
        );
      }
    }
  };
  walk(dir);
  return files;
}

/**
 * The manifest in `dest`, or null when there is none (or it cannot be read).
 * @param {string} dest
 */
export function readManifest(dest) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dest, MANIFEST), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Make sure `dest` holds the pinned language server, or the local build `localDir` names.
 * Returns what it did; throws when the download or the checksum fails.
 * @param {{
 *   dest?: string;
 *   localDir?: string | undefined;
 *   pin?: { version: string; sha256: string };
 *   fetchImpl?: typeof fetch;
 * }} [options]
 * @returns {Promise<"present" | "downloaded" | "copied">}
 */
export async function ensureLsp(options = {}) {
  const dest = options.dest ?? path.join(ROOT, "public", "lsp");
  const pin = options.pin ?? LSP_PIN;
  if (options.localDir) {
    const local = path.resolve(options.localDir);
    install(readDir(local), dest, {
      version: "local",
      sha256: null,
      source: local,
    });
    return "copied";
  }
  const current = readManifest(dest);
  if (
    current?.version === pin.version &&
    current?.sha256 === pin.sha256 &&
    REQUIRED.every((name) => fs.existsSync(path.join(dest, name)))
  ) {
    return "present";
  }
  const url = artifactUrl(pin.version);
  const response = await (options.fetchImpl ?? fetch)(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const zip = Buffer.from(await response.arrayBuffer());
  const digest = sha256(zip);
  if (digest !== pin.sha256) {
    throw new Error(
      `${url}: sha256 ${digest} does not match the pinned ${pin.sha256}`,
    );
  }
  install(unzip(zip), dest, {
    version: pin.version,
    sha256: pin.sha256,
    source: url,
  });
  return "downloaded";
}

/**
 * Vendor the language server into `dest` as a build does: the local build
 * `OPENTIDE_LSP_WASM_DIR` names, else (when `download` is on) the pinned release. A failure
 * is a warning, since the explorer builds without it, unless `OPENTIDE_LSP_REQUIRED=1`
 * (CI, publishing), when it throws.
 * @param {string} dest
 * @param {{ download?: boolean; env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<boolean>} Whether `dest` holds a language server.
 */
export async function vendorLsp(dest, options = {}) {
  const env = options.env ?? process.env;
  const localDir = env["OPENTIDE_LSP_WASM_DIR"] || undefined;
  try {
    if (!localDir && options.download === false) {
      return readManifest(dest) !== null;
    }
    const done = await ensureLsp({
      dest,
      localDir,
      fetchImpl: options.fetchImpl,
    });
    console.log(
      {
        present: `The language server ${LSP_PIN.version} is in ${dest}.`,
        downloaded: `Vendored the language server ${LSP_PIN.version} into ${dest}.`,
        copied: `Copied the language server from ${localDir} into ${dest}.`,
      }[done],
    );
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (env["OPENTIDE_LSP_REQUIRED"] === "1") {
      throw new Error(`Could not vendor the language server: ${message}`, {
        cause: error,
      });
    }
    console.warn(
      `Warning: could not vendor the language server (${message}); the explorer builds without hover, semantic highlighting or checks.`,
    );
    return false;
  }
}

async function main() {
  try {
    await vendorLsp(path.join(ROOT, "public", "lsp"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (isMain(import.meta.url)) await main();
