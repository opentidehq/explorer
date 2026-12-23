"use client";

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
  ObjectRows,
  Prose,
  References,
  Section,
  Shortened,
  Techniques,
  type ObjectProps,
} from "@/components/object/parts";
import { ReadLayout } from "@/components/object/read-layout";
import { Term } from "@/components/object/term";
import { ObjectLink, useCatalog } from "@/components/shell/explorer-state";
import { detectionOf } from "@/lib/explorer/detection";
import {
  fieldGroups,
  objectDescription,
  ownTechniques,
} from "@/lib/explorer/fields";
import { resolveObjectTechniques } from "@/lib/graph/attack-mapping";
import { objectiveRules } from "@/lib/opentide/coverage";
import {
  effectiveSignals,
  parents,
  signalObjective,
  type EffectiveSignal,
} from "@/lib/opentide/graph";
import { asRecord, asText } from "@/lib/opentide/json";

/** The first words of a Markdown text, without its marks: enough to tell what it is about. */
function excerpt(text: string): string {
  return (
    text
      .trim()
      // Items of a list run on as `one; two`, unless a mark ends the line before.
      .replace(/([^\s.:;,])\s*\n\s*(?:[-*+]|\d+[.)])\s+/g, "$1; ")
      .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/gm, "")
      .replace(/[*`]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400)
  );
}

/** A signal in its objective: what it is, what it needs, and whose it is when reused. */
function SignalRow({ id, reused }: EffectiveSignal) {
  const { graph, summaries } = useCatalog();
  const body = graph.flatIndex[id];
  const data = asRecord(body?.["data"]);
  const value = (path: string, vocab: string) => {
    const written = asText(body?.[path])?.trim();
    return written ? (
      <Term value={written} vocab={vocab} path={path} type="signal" />
    ) : null;
  };
  const availability = asText(data?.["availability"])?.trim();
  const requirements = asText(data?.["requirements"]);
  const owner = reused ? signalObjective(graph, id) : null;
  const effort = body?.["effort"];
  return (
    <ObjectRow id={id} note={value("severity", "alert_severity")}>
      <p className="ob-meta">
        {value("methodology", "detection.methodology")}
        {typeof effort === "number" || typeof effort === "string" ? (
          <span>effort {effort}</span>
        ) : null}
        {availability ? <span>{availability.toLowerCase()} data</span> : null}
        {owner ? (
          <span>
            from{" "}
            <ObjectLink id={owner}>
              {summaries.get(owner)?.name ?? owner}
            </ObjectLink>
          </span>
        ) : null}
      </p>
      {requirements ? (
        <p className="ob-why ob-needs">Needs: {excerpt(requirements)}</p>
      ) : null}
    </ObjectRow>
  );
}

/** What stands between this objective and full detection, as far as its files say. */
function Gaps({ signals }: { signals: readonly EffectiveSignal[] }) {
  const { graph } = useCatalog();
  const without = signals.filter(({ id }) => detectionOf(graph, id) !== "rule");
  const short = signals.filter(({ id }) => {
    const data = asRecord(graph.flatIndex[id]?.["data"]);
    const availability = asText(data?.["availability"])?.trim();
    return availability && availability.toLowerCase() !== "complete";
  });
  return (
    <>
      <ObjectRows
        title="Signals no rule looks for"
        // With no rule at all, the list of rules has already said it.
        ids={without.length < signals.length ? without.map(({ id }) => id) : []}
      />
      {short.length ? (
        <Section title="Signals short of data" count={short.length}>
          <Shortened items={short} first={8}>
            {(shown, more) => (
              <>
                <ul className="ob-rows">
                  {shown.map(({ id }) => (
                    <ObjectRow
                      key={id}
                      id={id}
                      note={`${asText(asRecord(graph.flatIndex[id]?.["data"])?.["availability"])} data`}
                    />
                  ))}
                </ul>
                {more}
              </>
            )}
          </Shortened>
        </Section>
      ) : null}
    </>
  );
}

export function ReadObjective({ summary, body }: ObjectProps) {
  const { graph } = useCatalog();
  const id = summary.uuid;
  const signals = effectiveSignals(graph, id);
  const rules = objectiveRules(graph, id);
  const fields = new FieldPicker(fieldGroups(summary, body));
  const fact = (path: string) => fieldFact(fields.take(path), summary);
  const description = objectDescription(body);
  const composition = fields.text("objective.composition.description");
  const own = ownTechniques(summary, body);
  const facts = [
    fact("objective.priority"),
    fact("objective.type"),
    fact("objective.investment"),
    fact("objective.composition.strategy"),
  ];
  return (
    <ReadLayout
      top={
        <>
          <ObjectRows
            title="For"
            ids={parents(graph, id)}
            none="It names no threat of this library."
          />
          <Section title="Signals" count={signals.length}>
            {signals.length ? (
              <ol className="ob-rows ob-signals">
                {signals.map((signal) => (
                  <SignalRow key={signal.id} {...signal} />
                ))}
              </ol>
            ) : (
              <p className="ob-none">It has no signals.</p>
            )}
          </Section>
          <ObjectRows
            title="Rules that implement it"
            ids={rules.direct}
            none="None yet."
          />
          {rules.partial.length ? (
            <>
              <ObjectRows
                title="Rules that cover part of it"
                ids={rules.partial}
              />
              <p className="ob-why">
                They are written for another objective that shares a signal with
                this one, so they catch only what that signal sees.
              </p>
            </>
          ) : null}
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
            ids={own.length ? own : resolveObjectTechniques(graph, summary)}
            via={own.length ? undefined : "its threats"}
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
      {composition ? (
        <Section title="How the signals add up">
          <Prose>{composition}</Prose>
        </Section>
      ) : null}
      <Gaps signals={signals} />
      <LogSources id={id} />
      <References value={body["references"]} />
      <OtherFields summary={summary} body={body} />
    </ReadLayout>
  );
}
