/**
 * Command-line parsing for `opentide-explorer`: node's own strict parser, so an unknown
 * option, a missing value or a stray argument stops the command instead of being skipped.
 */
import { parseArgs } from "node:util";

/** A mistake in how the command was typed: exits 2, without a stack. */
export class UsageError extends Error {
  exitCode = 2;
}

/**
 * The value of each option in `names`, or undefined where it was not given. `--name value`
 * and `--name=value` both work, and the last one wins.
 * @template {string} Name
 * @param {string[]} argv
 * @param {readonly Name[]} names
 * @returns {{ [K in Name]?: string } & { help: boolean }}
 */
export function parseOptions(argv, names) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        help: { type: "boolean", short: "h" },
        ...Object.fromEntries(
          names.map((name) => [
            name,
            { type: /** @type {const} */ ("string") },
          ]),
        ),
      },
    }));
  } catch (error) {
    // node adds advice on `--` and dashes after the first sentence.
    const message = error instanceof Error ? error.message : String(error);
    throw new UsageError(message.split(/\. |\n/)[0] ?? message);
  }
  const { help, ...options } = values;
  for (const [name, value] of Object.entries(options)) {
    if (value === "") throw new UsageError(`--${name} needs a value`);
  }
  return /** @type {{ [K in Name]?: string } & { help: boolean }} */ ({
    ...options,
    help: help === true,
  });
}

/**
 * The base path as Next.js takes it: `/library`, or empty for the root. `library`,
 * `/library/` and `/` are accepted.
 * @param {string} value
 */
export function normalizeBasePath(value) {
  const segments = value.split("/").filter(Boolean);
  // Git Bash on Windows rewrites `/library` to `C:/Program Files/Git/library`.
  if (/^[A-Za-z]:/.test(value)) {
    throw new UsageError(
      `--base-path must be a URL path such as /library, not ${value} (in Git Bash, write library without the slash)`,
    );
  }
  if (segments.some((s) => !/^[\w.~-]+$/.test(s) || s === "." || s === "..")) {
    throw new UsageError(
      `--base-path must be a URL path such as /library, not ${value}`,
    );
  }
  return segments.length ? `/${segments.join("/")}` : "";
}
