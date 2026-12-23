import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isRoutePayload, pruneExport } from "./site-export.mjs";

describe("isRoutePayload", () => {
  it("is Next's payload files and nothing else", () => {
    for (const name of [
      "index.txt",
      "__next._tree.txt",
      "__next.$d$type.$d$uuid.__PAGE__.txt",
    ]) {
      expect(isRoutePayload(name)).toBe(true);
    }
    for (const name of ["index.html", "robots.txt", "THIRD-PARTY.txt"]) {
      expect(isRoutePayload(name)).toBe(false);
    }
  });
});

describe("pruneExport", () => {
  it("removes them at every depth", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explorer-prune-"));
    try {
      fs.mkdirSync(path.join(dir, "rules", "a"), { recursive: true });
      for (const at of ["", "rules/a"]) {
        fs.writeFileSync(path.join(dir, at, "index.txt"), "");
        fs.writeFileSync(path.join(dir, at, "index.html"), "");
      }
      expect(pruneExport(dir)).toBe(2);
      expect(fs.readdirSync(path.join(dir, "rules", "a"))).toEqual([
        "index.html",
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
