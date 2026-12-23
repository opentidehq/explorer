import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectCorpusValues,
  expandVocab,
  slimVocabIndex,
} from "./slim-vocab.mjs";
import {
  assertWholeVocabulary,
  readVocabPack,
  writeVocabPack,
} from "./vocab-pack.mjs";

/**
 * @param {string} prefix
 * @param {number} count
 */
const bucket = (prefix, count) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => {
      const term = {
        name: `${prefix} ${i}`,
        // Longer than any limit, with no sentence to stop at.
        description: "word ".repeat(200),
      };
      return [
        [`${prefix}${i}`, term],
        [`alias::${prefix}${i}`, term],
      ];
    }).flat(),
  );

const whole = {
  "att&ck": bucket("T", 600),
  actors: bucket("G", 600),
  surface: bucket("S", 120),
  killchain: bucket("K", 12),
};

/** @type {string[]} */
const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

describe("the vocabulary pack", () => {
  it("gives a corpus the same vocabulary as the full index", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explorer-pack-"));
    dirs.push(dir);
    const file = path.join(dir, "vocab", "vocab.json.br");
    writeVocabPack(whole, file);
    const packed = readVocabPack(file);
    const values = collectCorpusValues([{ actors: ["G3", "alias::G7"] }]);

    const slim = slimVocabIndex(/** @type {any} */ (packed), values);

    expect(slim).toEqual(slimVocabIndex(whole, values));
    expect(slim.vocabs.actors?.terms.map((term) => term.name)).toEqual([
      "G 3",
      "G 7",
    ]);
    expect(expandVocab(slim)["att&ck"]?.["alias::T5"]?.name).toBe("T 5");
  });

  it("is null when there is no pack", () => {
    expect(readVocabPack(path.join(os.tmpdir(), "no-such-pack"))).toBeNull();
  });

  it("refuses a partial vocabulary instead of packing it", () => {
    expect(() => assertWholeVocabulary(whole)).not.toThrow();
    expect(() => assertWholeVocabulary({ ...whole, actors: {} })).toThrow(
      "actors has 0 keys",
    );
    expect(() => assertWholeVocabulary({})).toThrow("att&ck has 0 keys");
  });
});
