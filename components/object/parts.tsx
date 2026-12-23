"use client";

import { useCallback, useState, type ReactNode } from "react";
import { DetectionMark } from "@/components/detection-mark";
import { Term, termLabel } from "@/components/object/term";
import { PlatformLogo } from "@/components/platform-logo";
import {
  ObjectLink,
  RouteLink,
  useCatalog,
} from "@/components/shell/explorer-state";
import { OutIcon } from "@/components/shell/icons";
import { Markdown } from "@/components/ui/markdown";
import { techniqueName } from "@/lib/explorer/catalog";
import { detectionOf } from "@/lib/explorer/detection";
import type { FieldEntry } from "@/lib/explorer/fields";
import type {
  BundleObjectSummary,
  ObjectBody,
  ObjectType,
} from "@/lib/opentide/types";
import { flattenReferences, normalizeReference } from "@/lib/opentide/vocab";

export interface ObjectProps {
  summary: BundleObjectSummary;
  body: ObjectBody;
}

/** A part of the page under a heading; `count` where the number tells something. */
export function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section className="ob-section">
      <h2>
        {title}
        {count === undefined ? null : <span className="n">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

/** The first `first` items, and a button for the rest: 70 actors do not hide what follows. */
export function Shortened<T>({
  items,
  first,
  children,
}: {
  items: readonly T[];
  first: number;
  children: (shown: readonly T[], more: ReactNode) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  // A button in place of one item would take the room of the item.
  const whole = all || items.length <= first + 1;
  return children(
    whole ? items : items.slice(0, first),
    whole ? null : (
      <button type="button" className="ob-more" onClick={() => setAll(true)}>
        {items.length - first} more
      </button>
    ),
  );
}

/** Corpus prose; the objects it names by id are links to them. */
export function Prose({ children }: { children: string }) {
  const { graph, summaries } = useCatalog();
  const isObject = useCallback(
    (id: string) => graph.resolve(id) !== null,
    [graph],
  );
  const linkObject = useCallback(
    (written: string) => {
      const id = graph.resolve(written) ?? written;
      return (
        <ObjectLink id={id}>{summaries.get(id)?.name || written}</ObjectLink>
      );
    },
    [graph, summaries],
  );
  return (
    <Markdown isObject={isObject} linkObject={linkObject}>
      {children}
    </Markdown>
  );
}

/* Facts --------------------------------------------------------------------------------- */

export interface Fact {
  label: string;
  node: ReactNode;
}

export function Facts({ facts }: { facts: Array<Fact | null> }) {
  const rows = facts.filter((fact) => fact !== null);
  if (!rows.length) return null;
  return (
    <dl className="ob-facts">
      {rows.map(({ label, node }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{node}</dd>
        </div>
      ))}
    </dl>
  );
}

const PREVIEW = 8;

/** A field's values, explained and searchable. */
function Values({
  entry: { field, values },
  type,
}: {
  entry: FieldEntry;
  type: ObjectType;
}) {
  const { vocab } = useCatalog();
  // One actor can be listed under several catalogues' ids: it reads once.
  const named = [
    ...new Map(
      values.map((value) => [termLabel(vocab, field.vocab, value), value]),
    ).values(),
  ];
  const term = (value: string) => (
    <Term value={value} vocab={field.vocab} path={field.path} type={type} />
  );
  if (named.length === 1) return term(named[0]!);
  return (
    <Shortened items={named} first={PREVIEW}>
      {(shown, more) => (
        <ul>
          {shown.map((value) => (
            <li key={value}>{term(value)}</li>
          ))}
          {more ? <li>{more}</li> : null}
        </ul>
      )}
    </Shortened>
  );
}

/** A registry field as a fact. */
export function fieldFact(
  entry: FieldEntry | undefined,
  { type }: BundleObjectSummary,
): Fact | null {
  return entry
    ? { label: entry.field.label, node: <Values entry={entry} type={type} /> }
    : null;
}

/* Rows of objects ------------------------------------------------------------------------ */

export function Platforms({ platforms }: { platforms: readonly string[] }) {
  return (
    <span className="ob-platforms">
      {platforms.map((platform) => (
        <PlatformLogo key={platform} platform={platform} size={16} />
      ))}
    </span>
  );
}

/** `PRODUCTION` → `Production`. */
export const sentence = (text: string) =>
  text.slice(0, 1).toUpperCase() +
  text.slice(1).toLowerCase().replace(/_/g, " ");

/** One object: how far detection gets for it, its name, and what helps to choose it. */
export function ObjectRow({
  id,
  note,
  self = false,
  children,
}: {
  id: string;
  /** The object being read: named, not linked. */
  self?: boolean;
  /** To the right of the name; a rule's platforms and status by default. */
  note?: ReactNode;
  /** Under the name: why it is linked. */
  children?: ReactNode;
}) {
  const { graph, summaries } = useCatalog();
  const summary = summaries.get(id);
  const name = summary?.name || id;
  return (
    <li className="ob-row" aria-current={self ? "true" : undefined}>
      <DetectionMark state={detectionOf(graph, id)} />
      <div>
        <div className="ob-row-line">
          {self ? <b>{name}</b> : <ObjectLink id={id}>{name}</ObjectLink>}
          <span className="ob-note">
            {note ??
              (summary?.type === "rule" ? (
                <>
                  <Platforms platforms={summary.platforms} />
                  {summary.status ? sentence(summary.status) : null}
                </>
              ) : null)}
          </span>
        </div>
        {children}
      </div>
    </li>
  );
}

const ROWS = 12;

/** Objects by name, nothing for none. */
export function ObjectRows({
  title,
  ids,
  none,
}: {
  title: string;
  ids: readonly string[];
  /** Said when there are none; without it the section is left out. */
  none?: string;
}) {
  if (!ids.length && !none) return null;
  return (
    <Section title={title} count={ids.length > 1 ? ids.length : undefined}>
      {ids.length ? (
        <Shortened items={ids} first={ROWS}>
          {(shown, more) => (
            <>
              <ul className="ob-rows">
                {shown.map((id) => (
                  <ObjectRow key={id} id={id} />
                ))}
              </ul>
              {more}
            </>
          )}
        </Shortened>
      ) : (
        <p className="ob-none">{none}</p>
      )}
    </Section>
  );
}

/* ATT&CK and references ------------------------------------------------------------------- */

export function Techniques({
  ids,
  via,
  first = ROWS,
}: {
  ids: readonly string[];
  first?: number;
  /** Where they come from when the object does not name them itself: `its threats`. */
  via?: string;
}) {
  const { vocab } = useCatalog();
  if (!ids.length) return null;
  return (
    <Section title={via ? `ATT&CK, from ${via}` : "ATT&CK"} count={ids.length}>
      <Shortened items={ids} first={first}>
        {(shown, more) => (
          <>
            <ul className="ob-techniques">
              {shown.map((id) => {
                const name = techniqueName(vocab, id);
                return (
                  <li key={id}>
                    <RouteLink open={{ kind: "technique", id }}>
                      <code>{id}</code> {name === id ? null : name}
                    </RouteLink>
                  </li>
                );
              })}
            </ul>
            {more}
          </>
        )}
      </Shortened>
    </Section>
  );
}

/** `…/blog/axios-npm-compromise.html` → `axios npm compromise`. */
function pageName(url: URL): string {
  const parts = url.pathname.split("/").filter(Boolean);
  // A repository is known by its owner and name, not by the branch or file at the end.
  if (url.hostname === "github.com" && parts.length > 1) {
    return parts.slice(0, 2).join("/");
  }
  const last = parts.pop() ?? "";
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // A stray `%`: as it is written.
  }
  return name
    .replace(/\.(html?|aspx?|php|md|pdf)$/i, "")
    .replace(/[-_]+/g, " ");
}

/** The pages the object cites, by site: their address says more than a number would. */
export function References({ value }: { value: unknown }) {
  const references = flattenReferences(value)
    .map(normalizeReference)
    .filter((reference) => reference !== null);
  if (!references.length) return null;
  return (
    <Section title="References" count={references.length}>
      <ol className="ob-references">
        {references.map(({ url, label }, i) => {
          const address = new URL(url);
          return (
            <li key={i}>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                title={url}
              >
                <b>{address.hostname.replace(/^www\./, "")}</b>{" "}
                {label === url ? pageName(address) : label} <OutIcon />
              </a>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
