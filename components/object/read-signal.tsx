"use client";

import { useMemo } from "react";
import { CodePanel } from "@/components/code/code-panel";
import { useQueryAnalysis } from "@/components/code/use-query-analysis";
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
  ObjectRows,
  Prose,
  References,
  Section,
  Techniques,
  type ObjectProps,
} from "@/components/object/parts";
import { ReadLayout } from "@/components/object/read-layout";
import { Term } from "@/components/object/term";
import { useCatalog } from "@/components/shell/explorer-state";
import { OutIcon } from "@/components/shell/icons";
import { fieldGroups, objectDescription } from "@/lib/explorer/fields";
import { chainSteps } from "@/lib/explorer/links";
import { resolveObjectTechniques } from "@/lib/graph/attack-mapping";
import { exampleLanguage, exampleUri } from "@/lib/lsp/languages";
import type { Position } from "@/lib/lsp/protocol";
import { asArray, asRecord, asText } from "@/lib/opentide/json";
import { safeHttpUrl } from "@/lib/opentide/safe-href";

const itself = (position: Position) => position;

/**
 * An example query. In a language the language server knows, it is opened on its own: the
 * server colours it and answers hovers, but its findings stay out (examples can be fragments).
 */
function Example({
  uuid,
  index,
  query,
  language,
}: {
  uuid: string;
  index: number;
  query: string;
  language: string | undefined;
}) {
  const languageId = exampleLanguage(language);
  const uri = exampleUri(uuid, index, languageId ?? "txt");
  const { lsp, analysis } = useQueryAnalysis(uri, languageId, query);
  const panel = useMemo(
    () => analysis && { ...analysis, toDocument: itself },
    [analysis],
  );
  return (
    <CodePanel
      code={query}
      language="query"
      label={`Example ${index + 1}`}
      title={<b>{language ?? "Query"}</b>}
      analysis={panel}
      hover={lsp && panel ? (position) => lsp.hover(uri, position) : null}
      collapseAfter={40}
    />
  );
}

function Examples({ uuid, value }: { uuid: string; value: unknown }) {
  const examples = asArray(value).flatMap((item, index) => {
    const example = asRecord(item);
    const description = asText(example?.["description"]);
    const query = asText(example?.["query"])?.trim();
    const link = safeHttpUrl(asText(example?.["link"]));
    const language = asText(example?.["language"])?.trim();
    return description || query || link
      ? [{ index, description, query, link, language }]
      : [];
  });
  if (!examples.length) return null;
  return (
    <Section title="Examples" count={examples.length}>
      {examples.map(({ index, description, query, link, language }) => (
        <div key={index} className="ob-example">
          {description ? <Prose>{description}</Prose> : null}
          {query ? (
            <Example
              uuid={uuid}
              index={index}
              query={query}
              language={language}
            />
          ) : null}
          {link ? (
            <p>
              <a href={link} target="_blank" rel="noopener noreferrer">
                {new URL(link).hostname.replace(/^www\./, "")} <OutIcon />
              </a>
            </p>
          ) : null}
        </div>
      ))}
    </Section>
  );
}

export function ReadSignal({ summary, body }: ObjectProps) {
  const catalog = useCatalog();
  const id = summary.uuid;
  const fields = new FieldPicker(fieldGroups(summary, body));
  const fact = (path: string) => fieldFact(fields.take(path), summary);
  const description = objectDescription(body);
  const steps = new Map(
    chainSteps(catalog, id).map((step) => [
      step.key,
      step.cards.map((card) => card.otherId),
    ]),
  );
  const idsOf = (key: string) => steps.get(key) ?? [];
  const availability = fields.take("data.availability")?.values[0];
  const requirements = fields.text("data.requirements");
  const facts = [
    fact("severity"),
    fact("methodology"),
    fact("effort"),
    availability
      ? {
          label: "Data",
          node: (
            <Term value={availability} path="data.availability" type="signal" />
          ),
        }
      : null,
    fact("entities"),
    fact("detectors"),
  ];
  return (
    <ReadLayout
      top={
        <>
          <ObjectRows title="Part of" ids={idsOf("objective")} />
          <ObjectRows title="Parent signal" ids={idsOf("parent")} />
          <ObjectRows
            title="Rules that look for it"
            ids={[...idsOf("rules"), ...idsOf("objective-rules")]}
            none="None yet."
          />
          <ObjectRows title="Reused by" ids={idsOf("reused-by")} />
        </>
      }
      facts={
        <>
          <Facts facts={facts} />
          <RemainingFields entries={fields.rest()} summary={summary} />
        </>
      }
      about={
        <>
          <Techniques
            ids={resolveObjectTechniques(catalog.graph, summary)}
            via="its objective"
          />
          <Section title="About this file">
            <Facts facts={provenance({ summary, body })} />
          </Section>
        </>
      }
    >
      {requirements ? (
        <Section title="The data it needs">
          <Prose>{requirements}</Prose>
        </Section>
      ) : null}
      {description ? (
        <Section title="Description">
          <Prose>{description}</Prose>
        </Section>
      ) : null}
      <Examples uuid={id} value={body["examples"]} />
      <LogSources id={id} />
      <References value={body["references"]} />
      <OtherFields summary={summary} body={body} />
    </ReadLayout>
  );
}
