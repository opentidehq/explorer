import type { CorpusFinding, CorpusResult } from "./corpus-check";
import { SEVERITY_LABEL, type Severity } from "./protocol";
import { foldText } from "@/lib/search/text";

/** The findings of a corpus as rows of a table: filtered, and grouped by code or by object. */

export interface FindingRow extends CorpusFinding {
  kind: "finding";
  key: string;
  uuid: string;
  name: string;
}

export interface FindingGroup {
  kind: "group";
  key: string;
  /** The code, or the object's name. */
  label: string;
  /** The object, when grouped by object. */
  uuid: string | null;
  /** The worst of its findings. */
  severity: Severity;
  count: number;
  /** The objects its findings are in, each once. */
  objects: string[];
}

export type FindingGrouping = "code" | "object";

export interface FindingFilter {
  /** Only this code. */
  code: string | null;
  severity: Severity | null;
  text: string;
}

export function findingRows(
  findings: CorpusResult["findings"],
  nameOf: (uuid: string) => string,
): FindingRow[] {
  return Object.entries(findings).flatMap(([uuid, found]) =>
    found.map((finding, i) => ({
      ...finding,
      kind: "finding" as const,
      key: `${uuid}#${i}`,
      uuid,
      name: nameOf(uuid),
    })),
  );
}

/** Every word in the code, the message, the field or the object's name. */
export function filterFindings(
  rows: readonly FindingRow[],
  { code, severity, text }: FindingFilter,
): FindingRow[] {
  const words = foldText(text).split(" ").filter(Boolean);
  return rows.filter((row) => {
    if (code && row.code !== code) return false;
    if (severity && row.severity !== severity) return false;
    if (!words.length) return true;
    const haystack = foldText(
      `${row.code} ${row.message} ${row.field ?? ""} ${row.name}`,
    );
    return words.every((word) => haystack.includes(word));
  });
}

/** How many findings have each severity, the severities found only, worst first. */
export function severityCounts(
  rows: readonly FindingRow[],
): Array<{ severity: Severity; count: number }> {
  return ([1, 2, 3, 4] as const).flatMap((severity) => {
    const count = rows.filter((row) => row.severity === severity).length;
    return count ? { severity, count } : [];
  });
}

/** Groups most severe first, then the most frequent; in one, worst first, by name and line. */
export function groupFindings(
  rows: readonly FindingRow[],
  by: FindingGrouping,
  closed: ReadonlySet<string> = new Set(),
): Array<FindingGroup | FindingRow> {
  const groups = new Map<string, { group: FindingGroup; rows: FindingRow[] }>();
  for (const row of rows) {
    const id = by === "code" ? row.code : row.uuid;
    let entry = groups.get(id);
    if (!entry) {
      entry = {
        group: {
          kind: "group",
          key: `${by}:${id}`,
          label: by === "code" ? row.code : row.name,
          uuid: by === "code" ? null : row.uuid,
          severity: row.severity,
          count: 0,
          objects: [],
        },
        rows: [],
      };
      groups.set(id, entry);
    }
    const { group } = entry;
    group.severity = Math.min(group.severity, row.severity) as Severity;
    group.count += 1;
    // An object's findings come one after another.
    if (group.objects.at(-1) !== row.uuid) group.objects.push(row.uuid);
    entry.rows.push(row);
  }
  return [...groups.values()]
    .toSorted(
      (a, b) =>
        a.group.severity - b.group.severity ||
        b.group.count - a.group.count ||
        a.group.label.localeCompare(b.group.label),
    )
    .flatMap(({ group, rows: found }) =>
      closed.has(group.key)
        ? [group]
        : [
            group,
            ...found.toSorted(
              (a, b) =>
                a.severity - b.severity ||
                a.name.localeCompare(b.name) ||
                (a.line ?? 0) - (b.line ?? 0),
            ),
          ],
    );
}

const PLURALS: Record<Severity, string> = {
  1: "errors",
  2: "warnings",
  3: "info",
  4: "hints",
};

export function severityWord(severity: Severity, count: number): string {
  return count === 1 ? SEVERITY_LABEL[severity] : PLURALS[severity];
}
