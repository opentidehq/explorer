import { describe, expect, it } from "vitest";
import { UsageError, normalizeBasePath, parseOptions } from "./args.mjs";

const NAMES = /** @type {const} */ (["exports-dir", "output"]);

describe("parseOptions", () => {
  it("takes --name value and --name=value, the last one winning", () => {
    expect(
      parseOptions(["--exports-dir=a", "--output", "b", "--output=c"], NAMES),
    ).toEqual({ "exports-dir": "a", output: "c", help: false });
  });

  it.each([
    [["--exports-dri", "a"], "Unknown option '--exports-dri'"],
    [["--exports-dir"], "--exports-dir"],
    [["--exports-dir", "--output", "b"], "--exports-dir"],
    [["--output="], "--output needs a value"],
    [["--output", ""], "--output needs a value"],
    [["stray"], "stray"],
  ])("refuses %j", (argv, message) => {
    expect(() => parseOptions(argv, NAMES)).toThrow(UsageError);
    expect(() => parseOptions(argv, NAMES)).toThrow(message);
  });

  it("knows --help and -h", () => {
    expect(parseOptions(["--help"], NAMES).help).toBe(true);
    expect(parseOptions(["-h"], NAMES).help).toBe(true);
  });
});

describe("normalizeBasePath", () => {
  it.each([
    ["", ""],
    ["/", ""],
    ["/library", "/library"],
    ["library", "/library"],
    ["/library/", "/library"],
    ["/docs/library", "/docs/library"],
  ])("%j is %j", (value, path) => {
    expect(normalizeBasePath(value)).toBe(path);
  });

  it.each([
    "https://example.org/x",
    "/a b",
    "/a/../b",
    "/a?b",
    "C:/Git/library",
  ])("refuses %s", (value) => {
    expect(() => normalizeBasePath(value)).toThrow("--base-path");
  });
});
