// oxlint-disable-next-line no-control-regex -- the ASCII range, by code point
const ASCII_RE = /^[\x00-\x7f]*$/;

/**
 * Text as search compares it: lower case, without accents, any run of blank space one space.
 * `Équipe` is found by `equipe`, a decomposed `é` by a composed one, and a phrase across a
 * line break. Compatibility forms fold too (full-width letters, ligatures).
 */
export function foldText(text: string): string {
  const plain = ASCII_RE.test(text)
    ? text
    : text.normalize("NFKD").replace(/\p{M}+/gu, "");
  const lower = plain.toLowerCase();
  // Most text has no such run: looking is several times cheaper than replacing.
  return /[^\S ]| {2}/.test(lower) ? lower.replace(/\s+/g, " ") : lower;
}
