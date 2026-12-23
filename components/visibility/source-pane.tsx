"use client";

import { useCatalog } from "@/components/shell/explorer-state";
import { SystemName } from "@/components/visibility/visibility-view";
import { TlpBadge } from "@/components/visibility/tlp-badge";
import { ObjectRows, PaneHead } from "@/components/ui/pane-parts";
import { plural } from "@/components/ui/plural";
import { platformLabel } from "@/lib/opentide/platforms";
import {
  telemetryRows,
  type TelemetryRow,
  type VisibilityColumn,
  type VisibilityExport,
} from "@/lib/opentide/visibility";

/** One log source: what depends on it, and what the export says of it. */
export function SourcePane({ sourceKey }: { sourceKey: string }) {
  const { visibility } = useCatalog();
  const row =
    visibility &&
    telemetryRows(visibility).find(({ key }) => key === sourceKey);
  return (
    <article className="vp">
      <PaneHead
        kind="Log source"
        title={row ? row.name : sourceKey.replace(/^[^:]*:/, "")}
        mono
      />
      <div className="vp-body">
        {row ? (
          <Source row={row} visibility={visibility} />
        ) : (
          <p>
            Nothing in this library declares or reads a log source of this name.
          </p>
        )}
      </div>
    </article>
  );
}

function Source({
  row,
  visibility,
}: {
  row: TelemetryRow;
  visibility: VisibilityExport;
}) {
  const { source, status, system } = row;
  /** Where in each rule its query is, as the export writes it. */
  const fields = new Map<string, string[]>();
  for (const read of visibility.reads) {
    if (read.name !== row.name || read.system !== system || !read.field_path) {
      continue;
    }
    fields.set(read.rule, [...(fields.get(read.rule) ?? []), read.field_path]);
  }
  const fieldOf = (id: string) =>
    fields.has(id) ? (
      <code title={fields.get(id)!.join("\n")}>
        {fields.get(id)!.join(", ")}
      </code>
    ) : null;
  const readers = source ? source.read_by : row.rules;
  const bySignal = source
    ? row.rules.filter((id) => !source.read_by.includes(id))
    : [];

  return (
    <>
      <p className="tel-verdict" data-status={status}>
        {verdict(row)}
      </p>
      {source?.description ? (
        <p className="vp-prose">{source.description}</p>
      ) : null}
      <dl className="vp-facts">
        <div>
          <dt>System</dt>
          <dd>
            <SystemName system={system} />
          </dd>
        </div>
        {source?.tenants.length ? (
          <div>
            <dt>Tenants</dt>
            <dd>{source.tenants.join(", ")}</dd>
          </div>
        ) : null}
        <div>
          <dt>Sharing</dt>
          <dd>
            <TlpBadge tlp={visibility.tlp} />
          </dd>
        </div>
      </dl>
      <ObjectRows
        title="Rules whose queries read it"
        ids={readers}
        none={
          visibility.reads_unavailable
            ? "Not known: the export has no reads."
            : "None."
        }
        detail={fieldOf}
      />
      <ObjectRows title="Rules through a signal that names it" ids={bySignal} />
      <ObjectRows title="Signals that name it" ids={row.signals} />
      <ObjectRows
        title={
          status === "named"
            ? "Objectives whose signals name it"
            : "Objectives that need it"
        }
        ids={row.objectives}
      />
      {source ? <Columns columns={source.columns} /> : null}
    </>
  );
}

function verdict({
  status,
  system,
  systemDeclares,
  rules,
  objectives,
}: TelemetryRow): string {
  if (status === "named") {
    return "Signals name it, and no log source of that name is declared.";
  }
  const read = `${plural(rules.length, "rule")} ${rules.length === 1 ? "depends" : "depend"} on it`;
  if (status === "undeclared") {
    const quiet = systemDeclares
      ? ""
      : system
        ? ` ${platformLabel(system)} declares no log source here, so opentide does not warn about it.`
        : "";
    return `${read}, and nobody declared it.${quiet}`;
  }
  if (rules.length) return `${read}.`;
  return objectives.length
    ? "Declared and named by a signal. No rule uses it yet."
    : "Declared, and used by nothing.";
}

function Columns({ columns }: { columns: readonly VisibilityColumn[] }) {
  return (
    <section className="vp-section">
      <h2>
        Columns <span className="n">{columns.length}</span>
      </h2>
      {columns.length ? (
        <table className="tel-columns">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Type</th>
              <th scope="col">Description</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((column, i) => (
              <tr key={i}>
                <td>
                  <code>{column.name}</code>
                </td>
                <td>
                  <code>{column.type}</code>
                </td>
                <td>{column.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="vp-none">
          None declared, so the columns its queries name are not checked.
        </p>
      )}
    </section>
  );
}
