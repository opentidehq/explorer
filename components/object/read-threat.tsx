"use client";

import {
  FieldPicker,
  OtherFields,
  provenance,
  RemainingFields,
} from "@/components/object/details";
import {
  Facts,
  fieldFact,
  ObjectRow,
  Prose,
  References,
  Section,
  Shortened,
  Techniques,
  type ObjectProps,
} from "@/components/object/parts";
import { ReadLayout } from "@/components/object/read-layout";
import { useCatalog } from "@/components/shell/explorer-state";
import {
  fieldGroups,
  objectDescription,
  ownTechniques,
} from "@/lib/explorer/fields";
import { objectiveRules } from "@/lib/opentide/coverage";
import { childs, effectiveSignals } from "@/lib/opentide/graph";
import { asRecord, asText } from "@/lib/opentide/json";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const RULES = 8;

/** The objectives that name a threat, and under each the rules that do its work. */
function ThreatDetection({ id }: { id: string }) {
  const { graph } = useCatalog();
  const objectives = childs(graph, id);
  if (!objectives.length) return null;
  return (
    <Section title="What detects it">
      <ul className="ob-rows ob-tree">
        {objectives.map((objective) => {
          const { direct, partial } = objectiveRules(graph, objective);
          const rules = [
            ...direct,
            // Partial cover only matters where there is none of its own.
            ...(direct.length ? [] : partial),
          ];
          return (
            <ObjectRow
              key={objective}
              id={objective}
              note={plural(effectiveSignals(graph, objective).length, "signal")}
            >
              {rules.length ? (
                <Shortened items={rules} first={RULES}>
                  {(shown, more) => (
                    <>
                      <ul className="ob-rows">
                        {shown.map((rule) => (
                          <ObjectRow key={rule} id={rule}>
                            {direct.length ? null : (
                              <p className="ob-why">
                                Partial: it is another objective&apos;s rule,
                                and shares a signal with this one.
                              </p>
                            )}
                          </ObjectRow>
                        ))}
                      </ul>
                      {more}
                    </>
                  )}
                </Shortened>
              ) : (
                <p className="ob-why">No rule implements it yet.</p>
              )}
            </ObjectRow>
          );
        })}
      </ul>
    </Section>
  );
}

export function ReadThreat({ summary, body }: ObjectProps) {
  const fields = new FieldPicker(fieldGroups(summary, body));
  const fact = (path: string) => fieldFact(fields.take(path), summary);
  // The registry leaves surface and actors to the page.
  const threat = asRecord(body["threat"]);
  const description = objectDescription(body);
  const terrain = asText(threat?.["terrain"]);
  const facts = [
    fact("criticality"),
    fact("threat.severity"),
    fact("threat.killchain"),
    fact("threat.viability"),
    fact("threat.surface"),
    fact("threat.actors.name"),
    fact("threat.leverage"),
    fact("threat.impact"),
  ];
  return (
    <ReadLayout
      top={<ThreatDetection id={summary.uuid} />}
      facts={
        <>
          <Facts facts={facts} />
          <RemainingFields entries={fields.rest()} summary={summary} />
          <Techniques ids={ownTechniques(summary, body)} first={8} />
        </>
      }
      about={
        <Section title="About this file">
          <Facts facts={provenance({ summary, body })} />
        </Section>
      }
    >
      {description ? (
        <Section title="Description">
          <Prose>{description}</Prose>
        </Section>
      ) : (
        <p className="ob-none">It has no description.</p>
      )}
      {terrain ? (
        <Section title="Terrain">
          <Prose>{terrain}</Prose>
        </Section>
      ) : null}
      <References value={body["references"]} />
      <OtherFields summary={summary} body={body} />
    </ReadLayout>
  );
}
