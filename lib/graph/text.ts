/** How many lines a text takes in a width: it breaks where a browser would. */
export function linesOf(
  text: string,
  width: number,
  measure: (text: string) => number,
): number {
  // A word can break after its hyphens, and anywhere when it is longer than a line.
  const words = text.trim().split(/(?<=\s|-(?=\w))/);
  let lines = 1;
  let line = "";
  for (const word of words) {
    // A line is measured whole: its words are set closer together than each by itself.
    if (line && measure(line + word.trimEnd()) > width) {
      lines += 1;
      line = "";
    }
    if (line) {
      line += word;
      continue;
    }
    line = word;
    const letters = word.trimEnd();
    const length = measure(letters);
    if (length > width) {
      const more = Math.ceil(length / width) - 1;
      lines += more;
      // What is left of the word on its last line, as near as makes no difference.
      line = word.slice(Math.ceil((letters.length * more * width) / length));
    }
  }
  return lines;
}
