/**
 * `opentide-explorer serve`: the static explorer on a local HTTP server. Node's own
 * `http`, no dependencies, so `npx @opentide/explorer serve` starts without a framework.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { UsageError, normalizeBasePath, parseOptions } from "./args.mjs";
import { DEFAULT_OUTPUT } from "./build.mjs";

export const DEFAULT_PORT = 4173;
export const DEFAULT_HOST = "127.0.0.1";

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  // The language server: browsers compile it while it downloads only with this type.
  ".wasm": "application/wasm",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const HELP = `Usage: opentide-explorer serve --exports-dir <path> [options]
       opentide-explorer serve --dir <path> [options]

Builds the explorer for --exports-dir, then serves it. With --dir, serves an
existing build instead, under the base path it was built for.

Options:
  --exports-dir <path>   Directory with explorer.bundle.json; builds first
  --output <path>        Where that build is written (default: ${DEFAULT_OUTPUT})
  --base-path <path>     Base path of that build (e.g. /library)
  --dir <path>           Serve this build; skips building
  --port <number>        Port to listen on (default: ${DEFAULT_PORT}; 0 picks one)
  --host <address>       Address to listen on (default: ${DEFAULT_HOST})
  -h, --help             Show this help
`;

/** @param {string | undefined} value */
function parsePort(value) {
  if (value === undefined) return DEFAULT_PORT;
  const port = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(port <= 65535)) {
    throw new UsageError(`--port must be a port number, not ${value}`);
  }
  return port;
}

/**
 * Options after the `serve` subcommand, or null for `--help`: where to listen, and either a
 * build to serve or what to build first.
 * @param {string[]} argv
 * @returns {{
 *   port: number,
 *   host: string,
 *   dir: string | null,
 *   build: import("./build.mjs").BuildOptions | null,
 * } | null}
 */
export function parseServeArgs(argv) {
  const options = parseOptions(argv, [
    "exports-dir",
    "output",
    "base-path",
    "dir",
    "port",
    "host",
  ]);
  if (options.help) {
    console.log(HELP);
    return null;
  }
  const listen = {
    port: parsePort(options.port),
    host: options.host ?? DEFAULT_HOST,
  };
  if (options.dir) {
    const extra = /** @type {const} */ ([
      "exports-dir",
      "output",
      "base-path",
    ]).find((name) => options[name] !== undefined);
    if (extra) {
      throw new UsageError(`--dir serves an existing build; drop --${extra}`);
    }
    return { ...listen, dir: options.dir, build: null };
  }
  if (!options["exports-dir"]) {
    throw new UsageError(
      "serve needs --exports-dir to build, or --dir to serve a build",
    );
  }
  return {
    ...listen,
    dir: null,
    build: {
      exportsDir: options["exports-dir"],
      output: options.output ?? DEFAULT_OUTPUT,
      basePath: normalizeBasePath(options["base-path"] ?? ""),
    },
  };
}

/**
 * The base path a build was made for, read from its own asset URLs: serving it anywhere
 * else leaves every script and stylesheet missing.
 * @param {string} root
 * @returns {string} `/library`, or empty for the root.
 */
export function builtBasePath(root) {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  return /(?:src|href)="(\/[^"]*?)?\/_next\//.exec(html)?.[1] ?? "";
}

/**
 * What a request path maps to in `root`: a file, a redirect to the slash-terminated
 * directory URL (the export uses `trailingSlash`), or nothing. Never a path outside `root`.
 * @param {string} root Absolute directory.
 * @param {string} pathname The URL path, still percent-encoded.
 * @returns {{ file: string } | { redirect: string } | null}
 */
export function resolveRequest(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;

  const target = path.resolve(root, `.${decoded}`);
  const inside = root.endsWith(path.sep) ? root : root + path.sep;
  if (target !== root && !target.startsWith(inside)) return null;

  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return null;
  }
  if (stat.isFile()) return { file: target };
  if (!stat.isDirectory()) return null;
  // Rebuilt from the path inside the export, never echoed: `//evil.com/..%2fdata` resolves
  // to data/, and a Location of `//evil.com/…` would send the browser off the server.
  if (!pathname.endsWith("/")) {
    const rel = path
      .relative(root, target)
      .split(path.sep)
      .map(encodeURIComponent);
    return { redirect: `/${rel.join("/")}/` };
  }
  const index = path.join(target, "index.html");
  return fs.existsSync(index) ? { file: index } : null;
}

/** Next names these after their content, so a copy never goes stale. */
const IMMUTABLE = /[\\/]_next[\\/]static[\\/]/;

/**
 * Stream `file` with its content type. The browser asks again each time whether it changed
 * (a rebuild replaces files in place) and gets 304 when it has not. A file that cannot be read (removed by a rebuild,
 * or unreadable) answers 500 instead of taking the server down.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {string} file
 */
function sendFile(req, res, status, file) {
  // One open file from here on: a rebuild that replaces it cannot make the headers describe
  // another file than the body.
  let fd;
  let stat;
  try {
    fd = fs.openSync(file, "r");
    stat = fs.fstatSync(fd);
  } catch {
    if (fd !== undefined) fs.closeSync(fd);
    res
      .writeHead(500, { "Content-Type": "text/plain; charset=utf-8" })
      .end("Unreadable file");
    return;
  }
  const type =
    CONTENT_TYPES[
      /** @type {keyof typeof CONTENT_TYPES} */ (path.extname(file))
    ] ?? "application/octet-stream";
  const etag = `"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;
  const caching = {
    ETag: etag,
    "Cache-Control":
      status === 200 && IMMUTABLE.test(file)
        ? "public, max-age=31536000, immutable"
        : "no-cache",
  };
  if (status === 200 && req.headers["if-none-match"] === etag) {
    fs.closeSync(fd);
    res.writeHead(304, caching).end();
    return;
  }
  const headers = {
    ...caching,
    "Content-Type": type,
    "Content-Length": stat.size,
    "X-Content-Type-Options": "nosniff",
  };
  if (req.method === "HEAD") {
    fs.closeSync(fd);
    res.writeHead(status, headers).end();
    return;
  }
  const stream = fs.createReadStream(file, { fd });
  // The status is already sent: all that is left is to cut the answer short.
  stream.once("error", () => res.destroy());
  res.once("close", () => stream.destroy());
  res.writeHead(status, headers);
  stream.pipe(res);
}

const LOOPBACK = /^(localhost|127(\.\d+){3}|\[?::1\]?)$/i;

/**
 * Whether a request reached a loopback server under a loopback name. A page on the web can
 * point its own domain at 127.0.0.1 and read what is served there; the browser still sends
 * that domain as the host.
 * @param {string | undefined} host The Host header.
 */
function isLoopbackHost(host) {
  return !host || LOOPBACK.test(host.replace(/:\d+$/, ""));
}

/**
 * A server for the static export in `dir`, not yet listening.
 * @param {string} dir
 * @param {{ basePath?: string, loopbackOnly?: boolean }} [options] `basePath`: the path the
 *   build was made for. `loopbackOnly`: answer only requests made to a loopback name.
 */
export function createStaticServer(dir, options = {}) {
  const { basePath = "", loopbackOnly = false } = options;
  const root = path.resolve(dir);
  const notFound = path.join(root, "404.html");
  /**
   * @param {http.ServerResponse} res
   * @param {number} status
   * @param {string} message
   */
  const refuse = (res, status, message) =>
    res
      .writeHead(status, { "Content-Type": "text/plain; charset=utf-8" })
      .end(message);

  return http.createServer((req, res) => {
    if (loopbackOnly && !isLoopbackHost(req.headers.host)) {
      refuse(res, 403, "Not a local request; pass --host to serve others");
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    // Split by hand: `new URL("//", …)` throws, which would stop the server.
    const [, pathname = "/", search = ""] =
      /^([^?#]*)(\?[^#]*)?/.exec(req.url ?? "/") ?? [];
    if (basePath && (pathname === "/" || pathname === basePath)) {
      res.writeHead(307, { Location: `${basePath}/${search}` }).end();
      return;
    }
    const found = pathname.startsWith(`${basePath}/`)
      ? resolveRequest(root, pathname.slice(basePath.length))
      : null;

    if (found && "redirect" in found) {
      res
        .writeHead(308, { Location: basePath + found.redirect + search })
        .end();
    } else if (found) {
      sendFile(req, res, 200, found.file);
    } else if (fs.existsSync(notFound)) {
      sendFile(req, res, 404, notFound);
    } else {
      refuse(res, 404, "Not found");
    }
  });
}

/**
 * Serve `dir` until the process is stopped.
 * @param {string} dir
 * @param {{ port: number, host: string }} options
 * @returns {Promise<http.Server>}
 */
export function serve(dir, { port, host }) {
  const root = path.resolve(dir);
  if (!fs.existsSync(path.join(root, "index.html"))) {
    return Promise.reject(
      new Error(`No explorer build in ${root} (index.html is missing)`),
    );
  }
  const basePath = builtBasePath(root);
  const server = createStaticServer(root, {
    basePath,
    loopbackOnly: LOOPBACK.test(host),
  });
  return new Promise((resolve, reject) => {
    server.once("error", (err) => {
      const code = /** @type {NodeJS.ErrnoException} */ (err).code;
      reject(
        code === "EADDRINUSE"
          ? new Error(`Port ${port} is in use; pass --port to pick another`)
          : err,
      );
    });
    server.listen(port, host, () => {
      const address = server.address();
      const bound =
        typeof address === "object" && address ? address.port : port;
      const shown = host.includes(":") ? `[${host}]` : host;
      console.log(
        `opentide explorer: http://${shown}:${bound}${basePath}/  (Ctrl+C stops it)`,
      );
      resolve(server);
    });
  });
}
