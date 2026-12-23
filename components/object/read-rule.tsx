"use client";

import { useMemo } from "react";
import type { ObjectAnalysis } from "@/components/code/use-object-analysis";
import {
  FieldPicker,
  OtherFields,
  provenance,
  RemainingFields,
} from "@/components/object/details";
import { LogSources } from "@/components/object/log-sources";
import {
  Facts,
  fieldFact,
  ObjectRow,
  Prose,
  References,
  Section,
  Shortened,
  Techniques,
  type Fact,
  type ObjectProps,
} from "@/components/object/parts";
import { QueryBox } from "@/components/object/query-box";
import { ReadLayout } from "@/components/object/read-layout";
import { RuleQueries } from "@/components/object/rule-queries";
import { PlatformLogo } from "@/components/platform-logo";
import { useCatalog } from "@/components/shell/explorer-state";
import {
  fieldGroups,
  objectDescription,
  ownTechniques,
} from "@/lib/explorer/fields";
import { chainSteps } from "@/lib/explorer/links";
import { huntSearches } from "@/lib/explorer/queries";
import { resolveObjectTechniques } from "@/lib/graph/attack-mapping";
import { platformLabel } from "@/lib/opentide/platforms";

const LINKED: Record<string, string> = {
  objective: "objective",
  signal: "signal",
  threats: "threat",
  "partial-threats": "threat, in part",
};

/** The objective and signal a rule implements, and the threats that makes it detect. */
function Detects({ id }: { id: string }) {
  const catalog = useCatalog();
  const steps = new Map(
    chainSteps(catalog, id).map((step) => [step.key, step]),
  );
  const rows = Object.entries(LINKED).flatMap(([key, note]) =>
    (steps.get(key)?.cards ?? []).map((card) => ({ id: card.otherId, note })),
  );
  return (
    <Section title="What it detects">
      {rows.length ? (
        <Shortened items={rows} first={10}>
          {(shown, more) => (
            <>
              <ul className="ob-rows">
                {shown.map((row) => (
                  <ObjectRow key={row.id} id={row.id} note={row.note} />
                ))}
              </ul>
              {more}
            </>
          )}
        </Shortened>
      ) : (
        <p className="ob-none">
          It names no objective or signal of this library.
        </p>
      )}
      {steps.get("partial-threats")?.cards.length ? (
        <p className="ob-why">
          In part: through a signal that another objective shares, not its own.
        </p>
      ) : null}
    </Section>
  );
}

/** What to do about an alert: how to read it, what to search next, how to contain it. */
function Response({
  summary,
  body,
  document,
  facts,
  analysis,
  containment,
}: ObjectProps & {
  document: ObjectAnalysis;
  facts: Array<Fact | null>;
  analysis: string | null;
  containment: string | null;
}) {
  const searches = useMemo(() => huntSearches(body), [body]);
  const known = facts.some((fact) => fact !== null);
  if (!analysis && !containment && !searches.length && !known) return null;
  return (
    <Section title="When it fires">
      <Facts facts={facts} />
      {analysis ? <Prose>{analysis}</Prose> : null}
      {searches.map((search) => {
        const system = platformLabel(search.system);
        return (
          <div key={search.name} className="ob-example">
            {search.purpose ? <Prose>{search.purpose}</Prose> : null}
            <QueryBox
              id={summary.uuid}
              query={search}
              document={document}
              label={[system, search.name].filter(Boolean).join(", ")}
              title={
                <span className="ob-platform">
                  <PlatformLogo platform={search.system} size={20} decorative />
                  <b>{system || "Search"}</b>
                </span>
              }
              note={search.language ? <span>{search.language}</span> : null}
            />
          </div>
        );
      })}
      {containment ? (
        <>
          <h3>Containment</h3>
          <Prose>{containment}</Prose>
        </>
      ) : null}
    </Section>
  );
}

export function ReadRule({
  summary,
  body,
  document,
}: ObjectProps & { document: ObjectAnalysis }) {
  const { graph } = useCatalog();
  const fields = new FieldPicker(fieldGroups(summary, body));
  const fact = (path: string) => fieldFact(fields.take(path), summary);
  const description = objectDescription(body);
  // The head says it.
  fields.take("status");
  const facts = [
    fact("response.alert_severity"),
    fact("severity"),
    fact("metadata.reviewed"),
  ];
  const response = {
    facts: [fact("response.responders"), fact("response.playbook")],
    analysis: fields.text("response.procedure.analysis"),
    containment: fields.text("response.procedure.containment"),
  };
  const own = ownTechniques(summary, body);
  const techniques = resolveObjectTechniques(graph, summary);
  return (
    <ReadLayout
      top={<RuleQueries summary={summary} body={body} document={document} />}
      facts={
        <>
          <Detects id={summary.uuid} />
          <Facts facts={facts} />
          <RemainingFields entries={fields.rest()} summary={summary} />
        </>
      }
      about={
        <>
          <Techniques
            ids={techniques}
            via={own.length ? undefined : "its objective"}
          />
          <Section title="About this file">
            <Facts facts={provenance({ summary, body })} />
          </Section>
        </>
      }
    >
      {description ? (
        <Section title="Description">
          <Prose>{description}</Prose>
        </Section>
      ) : null}
      <Response
        summary={summary}
        body={body}
        document={document}
        {...response}
      />
      <LogSources id={summary.uuid} />
      <References value={body["references"]} />
      <OtherFields summary={summary} body={body} />
    </ReadLayout>
  );
}
