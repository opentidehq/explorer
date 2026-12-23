/** What NFKD leaves alone: ASCII, and the dashes, quotes and bullets of English prose. */
// oxlint-disable-next-line no-control-regex -- the ASCII range, by code point
const PLAIN_RE = /^[\x00-\x7f\u2012-\u2023]*$/;

/** Combining accents, as NFKD splits them off their letters. */
const ACCENTS_RE = /[\u0300-\u036f]+/g;

/** Blank space that is not one space already, so most of a text is not touched. */
const BLANK_RE = /\s{2,}|[^\S ]/g;

/**
 * Text as search compares it: lower case, without accents, any run of blank space one space.
 * `Équipe` is found by `equipe`, a decomposed `é` by a composed one, and a phrase across a
 * line break. Compatibility forms fold too (full-width letters, ligatures).
 */
export function foldText(text: string): string {
  const plain = PLAIN_RE.test(text)
    ? text
    : text.normalize("NFKD").replace(ACCENTS_RE, "");
  return plain.toLowerCase().replace(BLANK_RE, " ");
}
