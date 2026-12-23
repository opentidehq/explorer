/**
 * A table as CSV (RFC 4180). A text a spreadsheet would run as a formula gets a quote before
 * it: names come from other people's files.
 */
export type CsvValue = string | number | null;

function field(value: CsvValue): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(
  head: readonly string[],
  rows: ReadonlyArray<readonly CsvValue[]>,
): string {
  return `${[head, ...rows].map((row) => row.map(field).join(",")).join("\r\n")}\r\n`;
}

/** A share as a number a spreadsheet can compute with: `0.125`. */
export function csvShare(part: number, whole: number): number | null {
  return whole ? Math.round((part / whole) * 10_000) / 10_000 : null;
}
