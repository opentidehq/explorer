import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  builtBasePath,
  createStaticServer,
  parseServeArgs,
  resolveRequest,
} from "./serve.mjs";

/** @type {string[]} */
const dirs = [];
/** @type {import("node:http").Server[]} */
const servers = [];

/** A static export: a home page, one permalink, data, and a 404 page. */
function exportDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explorer-serve-"));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, "threats", "abc"), { recursive: true });
  fs.mkdirSync(path.join(dir, "data"));
  fs.writeFileSync(path.join(dir, "index.html"), "<p>home</p>");
  fs.writeFileSync(
    path.join(dir, "threats", "abc", "index.html"),
    "<p>abc</p>",
  );
  fs.writeFileSync(path.join(dir, "data", "explorer.bundle.json"), "{}");
  fs.writeFileSync(path.join(dir, "404.html"), "<p>missing</p>");
  return dir;
}

/**
 * @param {string} dir
 * @param {Parameters<typeof createStaticServer>[1]} [options]
 */
async function listen(dir, options) {
  const server = createStaticServer(dir, options);
  servers.push(server);
  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(null)),
  );
  const address = /** @type {import("node:net").AddressInfo} */ (
    server.address()
  );
  return `http://127.0.0.1:${address.port}`;
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  for (const dir of dirs.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

describe("parseServeArgs", () => {
  it("builds the exports, then serves them on a loopback port", () => {
    expect(parseServeArgs(["--exports-dir", "e", "--base-path=x"])).toEqual({
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      dir: null,
      build: {
        exportsDir: "e",
        output: path.join("out", "explorer"),
        basePath: "/x",
      },
    });
  });

  it("serves an existing build where it is told to", () => {
    expect(
      parseServeArgs(["--dir=site", "--port", "0", "--host", "0.0.0.0"]),
    ).toEqual({ port: 0, host: "0.0.0.0", dir: "site", build: null });
  });

  it("needs one of them, not both", () => {
    expect(() => parseServeArgs([])).toThrow("--exports-dir");
    expect(() => parseServeArgs(["--dir=a", "--exports-dir=b"])).toThrow(
      "drop --exports-dir",
    );
  });

  it("refuses a port that is not one", () => {
    for (const port of ["http", "70000", "1e3", "-1", "0x50"]) {
      expect(() => parseServeArgs(["--dir=a", `--port=${port}`])).toThrow(
        /--port must be/,
      );
    }
  });
});

describe("builtBasePath", () => {
  it.each([
    ['<script src="/_next/static/a.js">', ""],
    ['<link href="/library/_next/static/a.css">', "/library"],
    ['<a href="/x">x</a><script src="/a/b/_next/a.js">', "/a/b"],
    ["<p>home</p>", ""],
  ])("%s", (html, basePath) => {
    const dir = exportDir();
    fs.writeFileSync(path.join(dir, "index.html"), html);
    expect(builtBasePath(dir)).toBe(basePath);
  });
});

describe("resolveRequest", () => {
  it("serves a directory's index.html at its slash-terminated URL", () => {
    const dir = exportDir();
    expect(resolveRequest(dir, "/")).toEqual({
      file: path.join(dir, "index.html"),
    });
    expect(resolveRequest(dir, "/threats/abc/")).toEqual({
      file: path.join(dir, "threats", "abc", "index.html"),
    });
  });

  it("redirects a directory URL without its trailing slash", () => {
    expect(resolveRequest(exportDir(), "/threats/abc")).toEqual({
      redirect: "/threats/abc/",
    });
  });

  it("redirects to the path inside the export, never another host", () => {
    expect(resolveRequest(exportDir(), "//evil.com/..%2fdata")).toEqual({
      redirect: "/data/",
    });
  });

  it("serves files as they are", () => {
    const dir = exportDir();
    expect(resolveRequest(dir, "/data/explorer.bundle.json")).toEqual({
      file: path.join(dir, "data", "explorer.bundle.json"),
    });
  });

  it("never leaves the export", () => {
    const dir = exportDir();
    expect(resolveRequest(dir, "/../outside")).toBeNull();
    expect(resolveRequest(dir, "/..%2f..%2fetc%2fpasswd")).toBeNull();
    expect(resolveRequest(dir, "/%00")).toBeNull();
    expect(resolveRequest(dir, "/%E0%A4%A")).toBeNull();
  });

  it("finds nothing for a missing path", () => {
    expect(resolveRequest(exportDir(), "/rules/none/")).toBeNull();
  });
});

describe("createStaticServer", () => {
  it("serves pages with their content type", async () => {
    const base = await listen(exportDir());
    const res = await fetch(`${base}/threats/abc/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await res.text()).toBe("<p>abc</p>");
  });

  it("serves the language server's module as WebAssembly", async () => {
    const dir = exportDir();
    fs.mkdirSync(path.join(dir, "lsp"));
    fs.writeFileSync(path.join(dir, "lsp", "opentide_wasm_bg.wasm"), "\0asm");
    const base = await listen(dir);
    const res = await fetch(`${base}/lsp/opentide_wasm_bg.wasm`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/wasm");
  });

  it("redirects to the trailing slash, keeping the query", async () => {
    const base = await listen(exportDir());
    const res = await fetch(`${base}/threats/abc?view=graph`, {
      redirect: "manual",
    });
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("/threats/abc/?view=graph");
  });

  it("answers a missing path with the export's 404 page", async () => {
    const base = await listen(exportDir());
    const res = await fetch(`${base}/rules/none/`);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("<p>missing</p>");
  });

  it("answers 500 for a file it cannot read, and keeps serving", async () => {
    const dir = exportDir();
    const base = await listen(dir);
    const file = path.join(dir, "data", "explorer.bundle.json");
    fs.chmodSync(file, 0o000);
    try {
      // Root reads any file regardless of mode; the check only means something otherwise.
      const readable = process.getuid?.() === 0;
      const res = await fetch(`${base}/data/explorer.bundle.json`);
      expect(res.status).toBe(readable ? 200 : 500);
    } finally {
      fs.chmodSync(file, 0o644);
    }
    expect((await fetch(`${base}/`)).status).toBe(200);
  });

  it("only reads", async () => {
    const base = await listen(exportDir());
    const res = await fetch(`${base}/`, { method: "POST" });
    expect(res.status).toBe(405);
  });

  it("survives a request target that is not a URL", async () => {
    const base = await listen(exportDir());
    const { port } = new URL(base);
    // fetch normalises the target; write it raw.
    const reply = await new Promise((resolve, reject) => {
      const socket = net.connect(Number(port), "127.0.0.1", () =>
        socket.write("GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"),
      );
      let text = "";
      socket.on("data", (chunk) => (text += chunk));
      socket.on("end", () => resolve(text));
      socket.on("error", reject);
    });
    expect(reply).toMatch(/^HTTP\/1\.1 \d{3}/);
    expect((await fetch(`${base}/`)).status).toBe(200);
  });

  it("serves a build made for a base path under that path", async () => {
    const base = await listen(exportDir(), { basePath: "/library" });
    const page = await fetch(`${base}/library/threats/abc/`);
    expect(await page.text()).toBe("<p>abc</p>");
    expect((await fetch(`${base}/threats/abc/`)).status).toBe(404);
    expect((await fetch(`${base}/libraryx/`)).status).toBe(404);
    for (const [from, to] of [
      ["/", "/library/"],
      ["/library?q=a", "/library/?q=a"],
      ["/library/threats/abc", "/library/threats/abc/"],
    ]) {
      const res = await fetch(base + from, { redirect: "manual" });
      expect(res.headers.get("location")).toBe(to);
    }
  });

  it("lets the browser keep what cannot change, and revalidates the rest", async () => {
    const dir = exportDir();
    fs.mkdirSync(path.join(dir, "_next", "static"), { recursive: true });
    fs.writeFileSync(path.join(dir, "_next", "static", "a1.js"), "1");
    const base = await listen(dir);
    const asset = await fetch(`${base}/_next/static/a1.js`);
    expect(asset.headers.get("cache-control")).toContain("immutable");

    const page = await fetch(`${base}/`);
    expect(page.headers.get("cache-control")).toBe("no-cache");
    const headers = { "If-None-Match": page.headers.get("etag") ?? "" };
    expect((await fetch(`${base}/`, { headers })).status).toBe(304);
    fs.writeFileSync(path.join(dir, "index.html"), "<p>rebuilt</p>");
    expect((await fetch(`${base}/`, { headers })).status).toBe(200);
  });

  it("answers only local names on a loopback address", async () => {
    const base = await listen(exportDir(), { loopbackOnly: true });
    /** @param {string} host */
    const status = (host) =>
      new Promise((resolve, reject) => {
        http
          .get(
            `${base}/data/explorer.bundle.json`,
            { headers: { host } },
            (r) => resolve(r.resume().statusCode),
          )
          .on("error", reject);
      });
    expect(await status("localhost:4173")).toBe(200);
    expect(await status("127.0.0.1")).toBe(200);
    expect(await status("[::1]:4173")).toBe(200);
    expect(await status("rebound.example:4173")).toBe(403);
  });
});
