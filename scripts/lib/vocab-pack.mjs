/**
 * The vocabulary pack, `vocab/vocab.json.br`: every term of the specifications' vocabularies,
 * each once, brotli-compressed. `codegen-from-specs.mjs` writes it, the npm package ships it,
 * and a build derives a corpus's `explorer.vocab.json` from it, so technique, actor and
 * surface names are there without a specifications checkout. It sits outside `public/`, so
 * it never becomes part of a site.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { expandVocab, isSlimVocab, slimVocabIndex } from "./slim-vocab.mjs";

/** @typedef {import("./slim-vocab.mjs").VocabIndex} VocabIndex */

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

/** The pack's path inside the package. */
export const VOCAB_PACK = "vocab/vocab.json.br";
export const VOCAB_PACK_FILE = path.join(ROOT, ...VOCAB_PACK.split("/"));

/**
 * Buckets the explorer names things from, and the fewest keys that make each one whole. A
 * pack below them came from a partial specifications checkout, or a layout this code no
 * longer reads: refuse it, rather than ship sites that show ids for names.
 */
const EXPECTED = { "att&ck": 1000, actors: 1000, surface: 100, killchain: 10 };

/** @param {VocabIndex} index */
export function assertWholeVocabulary(index) {
  for (const [bucket, least] of Object.entries(EXPECTED)) {
    const keys = Object.keys(index[bucket] ?? {}).length;
    if (keys < least) {
      throw new Error(
        `The vocabulary is incomplete: ${bucket} has ${keys} keys, expected at least ${least}`,
      );
    }
  }
}

/**
 * @param {VocabIndex} index
 * @param {string} [file]
 * @returns {number} The pack's size in bytes.
 */
export function writeVocabPack(index, file = VOCAB_PACK_FILE) {
  assertWholeVocabulary(index);
  const pack = brotliCompressSync(JSON.stringify(slimVocabIndex(index, null)));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, pack);
  return pack.length;
}

/**
 * The pack's vocabulary as a keyed index, or null when there is no pack.
 * @param {string} [file]
 * @returns {VocabIndex | null}
 */
export function readVocabPack(file = VOCAB_PACK_FILE) {
  if (!fs.existsSync(file)) return null;
  const slim = JSON.parse(
    brotliDecompressSync(fs.readFileSync(file)).toString("utf8"),
  );
  if (!isSlimVocab(slim)) throw new Error(`${file} is not a vocabulary pack`);
  return expandVocab(slim);
}
