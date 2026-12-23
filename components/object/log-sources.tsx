"use client";

import { Section } from "@/components/object/parts";
import { RouteLink, useCatalog } from "@/components/shell/explorer-state";
import { platformLabel } from "@/lib/opentide/platforms";
import {
  logSourceKey,
  logSourcesFor,
  type LogSourceUse,
} from "@/lib/opentide/visibility";

const HOW: Record<LogSourceUse, string> = {
  query: "read by its query",
  signal: "through a signal",
  objective: "named by a signal",
};

/**
 * The log sources an object uses, from the library's visibility export. One a query reads and
 * nobody declared is named too: it is what a rule may be missing. Nothing without an export.
 */
export function LogSources({ id }: { id: string }) {
  const { visibility } = useCatalog();
  if (!visibility) return null;
  const declared = logSourcesFor(visibility, id);
  const undeclared = visibility.undeclared.filter(({ rules }) =>
    rules.includes(id),
  );
  if (!declared.length && !undeclared.length) return null;
  const system = (name: string) => (name ? `${platformLabel(name)}, ` : "");
  return (
    <Section title="Log sources" count={declared.length + undeclared.length}>
      <ul className="ob-sources">
        {declared.map(({ source, how }) => (
          <li key={logSourceKey(source)}>
            <RouteLink open={{ kind: "source", key: logSourceKey(source) }}>
              <code>{source.name}</code>
            </RouteLink>
            <span className="ob-note">
              {system(source.system)}
              {HOW[how]}
            </span>
          </li>
        ))}
        {undeclared.map((source) => (
          <li key={`undeclared ${logSourceKey(source)}`}>
            <RouteLink open={{ kind: "source", key: logSourceKey(source) }}>
              <code>{source.name}</code>
            </RouteLink>
            <span className="ob-note">
              {system(source.system)}read by its query, not declared
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
