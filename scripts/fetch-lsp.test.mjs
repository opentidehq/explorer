import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  artifactUrl,
  ensureLsp,
  LSP_PIN,
  readManifest,
  safeJoin,
  sha256,
  unzip,
  vendorLsp,
} from "./fetch-lsp.mjs";

/** @type {string[]} */
const dirs = [];
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explorer-lsp-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/**
 * A zip archive of `files`: each deflated, or stored when `store` names it.
 * @param {Record<string, string>} files
 * @param {{ store?: string[]; method?: number; comment?: string }} [options]
 */
function zip(files, options = {}) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const stored = options.store?.includes(name) || name.endsWith("/");
    const method = options.method ?? (stored ? 0 : 8);
    const body = method === 8 ? deflateRawSync(data) : data;
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(central);
  const comment = Buffer.from(options.comment ?? "");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...locals, directory, end, comment]);
}

const ARTIFACT = {
  "opentide_wasm.js": "export default async function init() {}",
  "opentide_wasm_bg.wasm": "\0asm",
  "opentide_wasm.d.ts": "export {};",
  "licenses/": "",
  "licenses/wasi-libc/LICENSE": "MIT",
  LICENSE: "Apache-2.0",
};

/** @param {Buffer} body */
function fetchOf(body, status = 200) {
  return vi.fn(
    async () =>
      new Response(status === 200 ? new Uint8Array(body) : null, { status }),
  );
}

describe("unzip", () => {
  it("reads stored and deflated entries, skipping folders", () => {
    const files = unzip(
      zip(ARTIFACT, { store: ["LICENSE"], comment: "release" }),
    );
    expect([...files.keys()].toSorted()).toEqual([
      "LICENSE",
      "licenses/wasi-libc/LICENSE",
      "opentide_wasm.d.ts",
      "opentide_wasm.js",
      "opentide_wasm_bg.wasm",
    ]);
    expect(files.get("opentide_wasm.js")?.toString()).toBe(
      ARTIFACT["opentide_wasm.js"],
    );
    expect(files.get("LICENSE")?.toString()).toBe("Apache-2.0");
  });

  it("refuses what is not a plain zip", () => {
    expect(() =>
      unzip(Buffer.from("not a zip at all, not even close")),
    ).toThrow("not a zip archive");
    expect(() => unzip(zip({ a: "x" }, { method: 12 }))).toThrow(
      "unsupported zip compression",
    );
  });
});

describe("safeJoin", () => {
  it("keeps paths inside the folder", () => {
    expect(safeJoin("/a/b", "c/d.txt")).toBe(path.resolve("/a/b/c/d.txt"));
    expect(() => safeJoin("/a/b", "../c")).toThrow("outside");
    expect(() => safeJoin("/a/b", "/etc/passwd")).toThrow("outside");
    expect(() => safeJoin("/a/b", ".")).toThrow("outside");
  });
});

describe("ensureLsp", () => {
  it("downloads the pinned release, checks it, and installs it without type declarations", async () => {
    const dest = path.join(tempDir(), "lsp");
    const archive = zip(ARTIFACT);
    const pin = { version: "9.9.9", sha256: sha256(archive) };
    const fetchImpl = fetchOf(archive);

    expect(await ensureLsp({ dest, pin, fetchImpl })).toBe("downloaded");
    expect(fetchImpl).toHaveBeenCalledWith(artifactUrl("9.9.9"));
    expect(
      fs.readFileSync(path.join(dest, "opentide_wasm_bg.wasm"), "utf8"),
    ).toBe("\0asm");
    expect(
      fs.existsSync(path.join(dest, "licenses", "wasi-libc", "LICENSE")),
    ).toBe(true);
    expect(fs.existsSync(path.join(dest, "opentide_wasm.d.ts"))).toBe(false);
    expect(readManifest(dest)).toEqual({
      version: "9.9.9",
      sha256: pin.sha256,
      source: artifactUrl("9.9.9"),
    });

    // Present: nothing is fetched again.
    expect(await ensureLsp({ dest, pin, fetchImpl })).toBe("present");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refuses an artifact whose checksum does not match, leaving the folder as it was", async () => {
    const dest = path.join(tempDir(), "lsp");
    const pin = { version: "9.9.9", sha256: "0".repeat(64) };
    await expect(
      ensureLsp({ dest, pin, fetchImpl: fetchOf(zip(ARTIFACT)) }),
    ).rejects.toThrow("does not match the pinned");
    expect(fs.existsSync(dest)).toBe(false);
  });

  it("fails on an HTTP error and on an artifact without the module", async () => {
    const dest = path.join(tempDir(), "lsp");
    await expect(
      ensureLsp({
        dest,
        pin: LSP_PIN,
        fetchImpl: fetchOf(Buffer.alloc(0), 404),
      }),
    ).rejects.toThrow("HTTP 404");
    const partial = zip({ "opentide_wasm.js": "x" });
    await expect(
      ensureLsp({
        dest,
        pin: { version: "1", sha256: sha256(partial) },
        fetchImpl: fetchOf(partial),
      }),
    ).rejects.toThrow("has no opentide_wasm_bg.wasm");
  });

  it("copies a local build, replacing an earlier download", async () => {
    const local = tempDir();
    fs.writeFileSync(path.join(local, "opentide_wasm.js"), "local glue");
    fs.writeFileSync(path.join(local, "opentide_wasm_bg.wasm"), "local wasm");
    const dest = path.join(tempDir(), "lsp");
    fs.mkdirSync(dest);
    fs.writeFileSync(path.join(dest, "stale.txt"), "old");

    expect(await ensureLsp({ dest, localDir: local })).toBe("copied");
    expect(fs.readFileSync(path.join(dest, "opentide_wasm.js"), "utf8")).toBe(
      "local glue",
    );
    expect(fs.existsSync(path.join(dest, "stale.txt"))).toBe(false);
    expect(readManifest(dest)?.version).toBe("local");
  });
});

describe("vendorLsp", () => {
  it("warns and goes on without the language server, unless it is required", async () => {
    const dest = path.join(tempDir(), "lsp");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing = fetchOf(Buffer.alloc(0), 500);
    expect(await vendorLsp(dest, { env: {}, fetchImpl: failing })).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("HTTP 500"));
    await expect(
      vendorLsp(dest, {
        env: { OPENTIDE_LSP_REQUIRED: "1" },
        fetchImpl: failing,
      }),
    ).rejects.toThrow("Could not vendor the language server");
  });

  it("only reports what an installed package ships when it may not download", async () => {
    const dest = path.join(tempDir(), "lsp");
    const fetchImpl = fetchOf(Buffer.alloc(0));
    expect(await vendorLsp(dest, { download: false, env: {}, fetchImpl })).toBe(
      false,
    );
    fs.mkdirSync(dest);
    fs.writeFileSync(path.join(dest, "manifest.json"), "{}");
    expect(await vendorLsp(dest, { download: false, env: {}, fetchImpl })).toBe(
      true,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("copies OPENTIDE_LSP_WASM_DIR even into an installed package", async () => {
    const local = tempDir();
    fs.writeFileSync(path.join(local, "opentide_wasm.js"), "glue");
    fs.writeFileSync(path.join(local, "opentide_wasm_bg.wasm"), "wasm");
    const dest = path.join(tempDir(), "lsp");
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(
      await vendorLsp(dest, {
        download: false,
        env: { OPENTIDE_LSP_WASM_DIR: local },
      }),
    ).toBe(true);
    expect(
      fs.readFileSync(path.join(dest, "opentide_wasm_bg.wasm"), "utf8"),
    ).toBe("wasm");
  });
});

describe("the pin", () => {
  it("names a release and a sha256", () => {
    expect(LSP_PIN.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(LSP_PIN.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
