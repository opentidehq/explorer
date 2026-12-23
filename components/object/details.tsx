"use client";

import { Fragment } from "react";
import {
  Facts,
  fieldFact,
  Prose,
  Section,
  Shortened,
  type Fact,
  type ObjectProps,
} from "@/components/object/parts";
import { Term } from "@/components/object/term";
import {
  dayText,
  otherFields,
  type FieldEntry,
  type FieldGroups,
  type RawField,
} from "@/lib/explorer/fields";
import { asRecord, asStrings, asText } from "@/lib/opentide/json";

/** An object's registry fields by path, each handed out once: what is left is still shown. */
export class FieldPicker {
  private readonly entries: Map<string, FieldEntry>;

  constructor({ facts, lists, prose }: FieldGroups) {
    this.entries = new Map(
      [...facts, ...lists, ...prose].map((entry) => [entry.field.path, entry]),
    );
  }

  take(path: string): FieldEntry | undefined {
    const entry = this.entries.get(path);
    this.entries.delete(path);
    return entry;
  }

  /** Prose written at `path`, or null. */
  text(path: string): string | null {
    return asText(this.take(path)?.value) ?? null;
  }

  rest(): FieldEntry[] {
    const left = [...this.entries.values()];
    this.entries.clear();
    return left;
  }
}

/** Fields no part of the page asked for: short ones as facts, prose under its own heading. */
export function RemainingFields({
  entries,
  summary,
}: {
  entries: readonly FieldEntry[];
} & Pick<ObjectProps, "summary">) {
  const prose = entries.filter(({ field }) => field.format === "markdown");
  return (
    <>
      <Facts
        facts={entries
          .filter(({ field }) => field.format !== "markdown")
          .map((entry) => fieldFact(entry, summary))}
      />
      {prose.map(({ field, value }) => (
        <Section key={field.path} title={field.label}>
          <Prose>{String(value)}</Prose>
        </Section>
      ))}
    </>
  );
}

const LONG = 90;

/** Settings and unknown fields as they are written, name and value. */
export function RawFields({
  fields,
  first,
}: {
  fields: readonly RawField[];
  first: number;
}) {
  return (
    <Shortened items={fields} first={first}>
      {(shown, more) => (
        <>
          <dl className="ob-raw">
            {shown.map(({ path, label, values }) => (
              <div
                key={path}
                data-long={
                  values.some((value) => value.length > LONG) ? "" : undefined
                }
              >
                <dt title={path}>{label}</dt>
                <dd>
                  {values.map((value, i) => (
                    <Fragment key={i}>
                      {i ? <br /> : null}
                      {value}
                    </Fragment>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          {more}
        </>
      )}
    </Shortened>
  );
}

export function OtherFields({ summary, body }: ObjectProps) {
  const fields = otherFields(summary.type, body);
  if (!fields.length) return null;
  return (
    <Section title="Other fields">
      <RawFields fields={fields} first={10} />
    </Section>
  );
}

const textFact = (
  label: string,
  value: string | null | undefined,
): Fact | null => (value ? { label, node: value } : null);

/** Who wrote the file, when, and how far it may travel. */
export function provenance({ summary, body }: ObjectProps): Array<Fact | null> {
  const metadata = asRecord(body["metadata"]) ?? {};
  const created = dayText(metadata["created"]);
  const modified = dayText(metadata["modified"]);
  const term = (label: string, path: string, vocab: string, value?: string) =>
    value
      ? {
          label,
          node: (
            <Term value={value} vocab={vocab} path={path} type={summary.type} />
          ),
        }
      : null;
  return [
    textFact("Changed", modified === created ? null : modified),
    textFact("Created", created),
    textFact("Author", asText(metadata["author"])),
    textFact(
      "Organisation",
      asText(asRecord(metadata["organisation"])?.["name"]),
    ),
    textFact("Contributors", asStrings(metadata["contributors"]).join(", ")),
    term("TLP", "metadata.tlp", "tlp", summary.tlp),
    textFact("Version", summary.version ? String(summary.version) : null),
    textFact("Schema", summary.schema),
  ];
}
