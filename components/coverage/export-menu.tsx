"use client";

import { useCopy } from "@/components/shell/explorer-state";
import { ExportIcon } from "@/components/shell/icons";
import { Popover } from "@/components/shell/popover";
import { toCsv, type CsvValue } from "@/lib/explorer/coverage-csv";

export interface CsvTable {
  head: readonly string[];
  rows: ReadonlyArray<readonly CsvValue[]>;
}

/** A file made in the page, saved where the browser saves downloads. */
function save(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // After the browser has begun to read it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Take the table in sight away, as it is filtered and sorted. */
export function ExportMenu({
  name,
  table,
  layer,
}: {
  /** Of the file, without its ending. */
  name: string;
  /** Made when it is asked for. */
  table: () => CsvTable;
  /** An ATT&CK Navigator layer beside the table. */
  layer?: () => object;
}) {
  const copy = useCopy();
  const csv = () => {
    const { head, rows } = table();
    return toCsv(head, rows);
  };
  return (
    <Popover
      button={
        <>
          <ExportIcon />
          <span className="lib-says">Export</span>
        </>
      }
      label="Export"
    >
      {(close) => {
        const item = (label: string, note: string, act: () => void) => (
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              act();
              close();
            }}
          >
            {label}
            <span className="note">{note}</span>
          </button>
        );
        return (
          <>
            {item("Copy the table", "CSV", () => copy(csv(), "Table copied"))}
            {item("Download the table", "CSV", () =>
              // The mark tells Excel that the names are UTF-8.
              save(`${name}.csv`, "text/csv;charset=utf-8", `\uFEFF${csv()}`),
            )}
            {layer
              ? item("Download a Navigator layer", "JSON", () =>
                  save(
                    `${name}-layer.json`,
                    "application/json",
                    JSON.stringify(layer(), null, 2),
                  ),
                )
              : null}
          </>
        );
      }}
    </Popover>
  );
}
