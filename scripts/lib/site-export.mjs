/**
 * What of Next's static export a site needs.
 *
 * Beside each page's `index.html`, `next build` writes the page's React payload four more
 * times, as `index.txt` and `__next.*.txt`: what `next/link` fetches to prefetch and to move
 * between routes. The explorer has one client app and moves with `history`, so nothing ever
 * asks for them, and they are most of the files of a large site.
 */
import fs from "node:fs";
import path from "node:path";

/** @param {string} name A file's name. */
export function isRoutePayload(name) {
  return name === "index.txt" || /^__next\..*\.txt$/.test(name);
}

/**
 * Copy the export in `from` into the existing folder `to`, without the route payloads.
 * `_next` goes first: it marks a folder as a build, even one a stopped copy left unfinished.
 * @param {string} from
 * @param {string} to
 */
export function copyExport(from, to) {
  const first = path.join(from, "_next");
  const filter = (/** @type {string} */ source) =>
    !isRoutePayload(path.basename(source));
  if (fs.existsSync(first)) {
    fs.cpSync(first, path.join(to, "_next"), { recursive: true });
  }
  fs.cpSync(from, to, {
    recursive: true,
    filter: (source) => source !== first && filter(source),
  });
}

/**
 * Remove the route payloads from an export in place.
 * @param {string} dir
 * @returns {number} How many files went.
 */
export function pruneExport(dir) {
  let removed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "_next") removed += pruneExport(full);
    } else if (isRoutePayload(entry.name)) {
      fs.rmSync(full);
      removed += 1;
    }
  }
  return removed;
}
