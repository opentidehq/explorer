import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { brotliCompressSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expandVocab, slimVocabIndex } from "../scripts/lib/slim-vocab.mjs";
import {
  parseBuildArgs,
  removeStage,
  runNode,
  stageApp,
  writeData,
  writeOutput,
} from "./build.mjs";

const technique = {
  name: "Valid Accounts",
  description: "Adversaries may obtain…",
};
const bundle = {
  version: "0.1.0",
  flatIndex: {
    a: { name: "Threat", threat: { "att&ck": ["T1078"], actors: ["APT29"] } },
  },
  summaries: [],
};
const fullIndex = {
  "att&ck": { T1078: technique },
  actors: { APT29: { name: "APT29" }, FIN7: { name: "FIN7" } },
};

/** @type {string[]} */
const dirs = [];
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explorer-build-"));
  dirs.push(dir);
  return dir;
}
/**
 * @param {string} dir
 * @param {string} file
 * @param {unknown} data
 */
const write = (dir, file, data) =>
  fs.writeFileSync(path.join(dir, file), JSON.stringify(data));

afterEach(() => {
  for (const dir of dirs.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * @param {string} dir
 * @param {string} file
 */
const readJson = (dir, file) =>
  JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));

describe("parseBuildArgs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the options, with defaults", () => {
    expect(parseBuildArgs(["--exports-dir", "exports"])).toEqual({
      exportsDir: "exports",
      output: path.join("out", "explorer"),
      basePath: "",
    });
    expect(
      parseBuildArgs(["--exports-dir=e", "--output=site", "--base-path=lib"]),
    ).toEqual({ exportsDir: "e", output: "site", basePath: "/lib" });
  });

  it("requires the exports", () => {
    expect(() => parseBuildArgs([])).toThrow("--exports-dir is required");
  });

  it("prints its options for --help, and builds nothing", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(parseBuildArgs(["--output", "site", "--help"])).toBeNull();
    for (const option of ["--exports-dir", "--output", "--base-path"]) {
      expect(log.mock.calls[0]?.[0]).toContain(option);
    }
  });
});

describe("writeData", () => {
  const noPack = path.join(os.tmpdir(), "no-such-pack");

  /** A pack with `fullIndex`: writeVocabPack refuses one this small. */
  function packFile() {
    const file = path.join(tempDir(), "vocab.json.br");
    fs.writeFileSync(
      file,
      brotliCompressSync(JSON.stringify(slimVocabIndex(fullIndex, null))),
    );
    return file;
  }

  it("names techniques and actors from the pack when the exports have no vocabulary", () => {
    const exports = tempDir();
    const data = path.join(tempDir(), "data");
    write(exports, "explorer.bundle.json", bundle);

    writeData(exports, data, packFile());

    const vocab = expandVocab(readJson(data, "explorer.vocab.json"));
    expect(vocab["att&ck"]?.T1078?.name).toBe("Valid Accounts");
    expect(vocab.actors?.APT29?.name).toBe("APT29");
  });

  it("fails without a vocabulary rather than building a site of bare ids", () => {
    const exports = tempDir();
    write(exports, "explorer.bundle.json", bundle);
    expect(() => writeData(exports, tempDir(), noPack)).toThrow(
      "No vocabulary",
    );
  });

  it("prefers the exports' own vocabulary, and never ships the full index", () => {
    const exports = tempDir();
    const data = path.join(tempDir(), "data");
    write(exports, "explorer.bundle.json", bundle);
    write(exports, "vocab.index.json", fullIndex);
    writeData(exports, data, noPack);
    expect(fs.readdirSync(data).toSorted()).toEqual([
      "explorer.bundle.json",
      "explorer.vocab.json",
    ]);
    expect(
      fs.readFileSync(path.join(data, "explorer.vocab.json"), "utf8"),
    ).toContain("Valid Accounts");

    const slim = { version: 1, vocabs: {} };
    write(exports, "explorer.vocab.json", slim);
    writeData(exports, data, noPack);
    expect(readJson(data, "explorer.vocab.json")).toEqual(slim);
  });

  it("writes the slim layout of the CLI's bundle", () => {
    const exports = tempDir();
    const data = path.join(tempDir(), "data");
    write(exports, "explorer.bundle.json", {
      ...bundle,
      models: { threat: bundle.flatIndex },
      signals: {},
    });
    writeData(exports, data, packFile());
    const written = readJson(data, "explorer.bundle.json");
    expect(written).not.toHaveProperty("models");
    expect(written.flatIndex).toEqual(bundle.flatIndex);
  });

  it("holds exactly this corpus's files", () => {
    const exports = tempDir();
    const data = tempDir();
    write(exports, "explorer.bundle.json", bundle);
    write(exports, "explorer.search.json", { documents: [] });
    write(exports, "explorer.visibility.json", { tlp: "amber" });
    write(data, "explorer.coverage.json", {});
    writeData(exports, data, packFile());
    expect(fs.readdirSync(data).toSorted()).toEqual([
      "explorer.bundle.json",
      "explorer.visibility.json",
      "explorer.vocab.json",
    ]);

    // The corpus stopped exporting visibility (it is opt-in): the site stops publishing it.
    fs.rmSync(path.join(exports, "explorer.visibility.json"));
    writeData(exports, data, packFile());
    expect(fs.readdirSync(data)).not.toContain("explorer.visibility.json");
  });

  it("names the file that is missing or broken", () => {
    const exports = tempDir();
    expect(() => writeData(exports, tempDir(), noPack)).toThrow(
      "opentide generate explorer",
    );
    fs.writeFileSync(path.join(exports, "explorer.bundle.json"), "{ not json");
    expect(() => writeData(exports, tempDir(), noPack)).toThrow(
      /Cannot read .*explorer\.bundle\.json/,
    );
    write(exports, "explorer.bundle.json", { hello: "world" });
    expect(() => writeData(exports, tempDir(), noPack)).toThrow(
      "is not an explorer bundle",
    );
  });
});

describe("writeOutput", () => {
  /** A static export, as `next build` leaves it. */
  function nextExport() {
    const out = path.join(tempDir(), "out");
    for (const dir of ["", "threats"]) {
      fs.mkdirSync(path.join(out, dir), { recursive: true });
      for (const file of [
        "index.html",
        "index.txt",
        "__next._tree.txt",
        "__next.$d$type.__PAGE__.txt",
      ]) {
        fs.writeFileSync(path.join(out, dir, file), file);
      }
    }
    fs.mkdirSync(path.join(out, "_next"));
    fs.writeFileSync(path.join(out, "_next", "app.js"), "");
    fs.mkdirSync(path.join(out, "lsp"));
    fs.writeFileSync(path.join(out, "lsp", "LICENSES.txt"), "kept");
    return out;
  }

  it("replaces an earlier build, without the route payloads nothing loads", () => {
    const output = path.join(tempDir(), "site");
    fs.mkdirSync(path.join(output, "_next"), { recursive: true });
    fs.writeFileSync(path.join(output, "old.html"), "stale");

    writeOutput(nextExport(), output, []);

    expect(
      fs.readdirSync(output, { recursive: true }).map(String).toSorted(),
    ).toEqual(
      [
        ".nojekyll",
        "_next",
        path.join("_next", "app.js"),
        "index.html",
        "lsp",
        path.join("lsp", "LICENSES.txt"),
        "threats",
        path.join("threats", "index.html"),
      ].toSorted(),
    );
  });

  it("refuses a folder of someone's own files, a repository or a file", () => {
    const own = tempDir();
    fs.writeFileSync(path.join(own, "notes.md"), "mine");
    expect(() => writeOutput(nextExport(), own, [])).toThrow(
      "not an explorer build",
    );
    expect(fs.readFileSync(path.join(own, "notes.md"), "utf8")).toBe("mine");

    const pages = tempDir();
    fs.mkdirSync(path.join(pages, ".git"));
    fs.mkdirSync(path.join(pages, "_next"));
    expect(() => writeOutput(nextExport(), pages, [])).toThrow(
      "git repository",
    );
    expect(() =>
      writeOutput(nextExport(), path.join(own, "notes.md"), []),
    ).toThrow("it is a file");
  });

  it("refuses a folder that holds the exports, also through a symlink", () => {
    const corpus = tempDir();
    const exportsDir = path.join(corpus, "_next", "exports");
    fs.mkdirSync(exportsDir, { recursive: true });
    const link = path.join(tempDir(), "link");
    fs.symlinkSync(corpus, link, "junction");
    for (const output of [corpus, link, exportsDir]) {
      expect(() => writeOutput(nextExport(), output, [exportsDir])).toThrow(
        "it holds",
      );
    }
    expect(fs.existsSync(exportsDir)).toBe(true);
    // Beside them is fine.
    writeOutput(nextExport(), path.join(corpus, "_next-site"), [exportsDir]);
  });
});

describe("runNode", () => {
  const options = { cwd: os.tmpdir(), env: process.env };

  it("fails with 1 when the script does", async () => {
    await runNode(["-e", ""], options);
    await expect(
      runNode(["-e", "process.exit(3)"], options),
    ).rejects.toMatchObject({ exitCode: 1 });
  });

  it.skipIf(process.platform === "win32")(
    "stops the script on a signal, and fails with the shell's code for it",
    async () => {
      const before = process.listenerCount("SIGTERM");
      const running = runNode(["-e", "setInterval(() => {}, 1000)"], options);
      process.emit("SIGTERM");
      await expect(running).rejects.toMatchObject({ exitCode: 143 });
      expect(process.listenerCount("SIGTERM")).toBe(before);
    },
  );
});

describe("stageApp", () => {
  const appFiles = ["app", "components", "lib", "public"];
  const configFiles = ["next.config.ts", "postcss.config.mjs", "tsconfig.json"];

  /** @param {string} root */
  function fakePackage(root) {
    for (const dir of appFiles) {
      fs.mkdirSync(path.join(root, dir), { recursive: true });
      fs.writeFileSync(path.join(root, dir, "file.txt"), dir);
    }
    for (const file of configFiles)
      fs.writeFileSync(path.join(root, file), file);
    fs.mkdirSync(path.join(root, "bin"));
    return root;
  }

  it("copies a git checkout too, without the corpus in its public/data", () => {
    const checkout = fakePackage(tempDir());
    fs.mkdirSync(path.join(checkout, "public", "data"));
    write(path.join(checkout, "public", "data"), "explorer.bundle.json", {});
    fs.mkdirSync(path.join(checkout, "node_modules", "next"), {
      recursive: true,
    });
    const { app, root } = stageApp(checkout);
    expect(root).toBe(checkout);
    expect(path.dirname(app)).toBe(path.join(checkout, ".opentide-explorer"));
    expect(fs.existsSync(path.join(app, "public", "file.txt"))).toBe(true);
    expect(fs.existsSync(path.join(app, "public", "data"))).toBe(false);
    expect(fs.existsSync(path.join(app, "node_modules", "next"))).toBe(true);
  });

  it("gives each build its own folder, and leaves nothing behind", () => {
    const checkout = fakePackage(tempDir());
    const [first, second] = [stageApp(checkout), stageApp(checkout)];
    expect(first.app).not.toBe(second.app);
    removeStage(first.app);
    expect(fs.existsSync(second.app)).toBe(true);
    removeStage(second.app);
    expect(fs.existsSync(path.join(checkout, ".opentide-explorer"))).toBe(
      false,
    );
  });

  it("is a repository root to Tailwind, which would else scan node_modules", () => {
    const { app } = stageApp(fakePackage(tempDir()));
    expect(fs.existsSync(path.join(app, ".git"))).toBe(true);
  });

  it("copies an installed package's app beside its node_modules", () => {
    const install = tempDir();
    const pkg = fakePackage(
      path.join(install, "node_modules", "@opentide", "explorer"),
    );
    const { app: work, root } = stageApp(pkg);
    expect(root).toBe(install);
    expect(path.dirname(work)).toBe(path.join(install, ".opentide-explorer"));
    for (const dir of appFiles) {
      expect(fs.readFileSync(path.join(work, dir, "file.txt"), "utf8")).toBe(
        dir,
      );
    }
    for (const file of configFiles)
      expect(fs.existsSync(path.join(work, file))).toBe(true);
    expect(fs.existsSync(path.join(work, "bin"))).toBe(false);
  });

  it("stages outside pnpm's store and links the package's dependencies", () => {
    const install = tempDir();
    const store = path.join(
      install,
      "node_modules",
      ".pnpm",
      "@opentide+explorer@0.5.0",
      "node_modules",
    );
    const pkg = fakePackage(path.join(store, "@opentide", "explorer"));
    fs.mkdirSync(path.join(store, "next"));
    fs.mkdirSync(path.join(store, "@types", "react"), { recursive: true });
    const { app: work, root } = stageApp(pkg);
    expect(root).toBe(install);
    expect(path.dirname(work)).toBe(path.join(install, ".opentide-explorer"));
    expect(fs.realpathSync(path.join(work, "node_modules", "next"))).toBe(
      fs.realpathSync(path.join(store, "next")),
    );
    expect(
      fs.existsSync(path.join(work, "node_modules", "@types", "react")),
    ).toBe(true);
  });

  it("prefers dependencies npm nested under the package", () => {
    const install = tempDir();
    const pkg = fakePackage(
      path.join(install, "node_modules", "@opentide", "explorer"),
    );
    fs.mkdirSync(path.join(install, "node_modules", "next"));
    fs.mkdirSync(path.join(pkg, "node_modules", "next"), { recursive: true });
    const { app: work } = stageApp(pkg);
    expect(fs.realpathSync(path.join(work, "node_modules", "next"))).toBe(
      fs.realpathSync(path.join(pkg, "node_modules", "next")),
    );
  });
});
