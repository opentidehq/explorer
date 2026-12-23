"use client";

import { LinksGraph } from "@/components/graph/links-graph";
import { ObjectRow, Prose, Shortened } from "@/components/object/parts";
import { useCatalog, useExplorer } from "@/components/shell/explorer-state";
import { danglingReferences, type ChainStep } from "@/lib/explorer/links";

const ROWS = 12;

/** What every link of a step says alike, to be read once: a threat's one note on its chain. */
function sharedDescription({ cards }: ChainStep): string | null {
  // The same words, wrapped at other columns in other files, are still the same.
  const texts = new Set(
    cards.map(({ description }) => description?.replace(/\s+/g, " ").trim()),
  );
  return cards.length > 1 && texts.size === 1 ? ([...texts][0] ?? null) : null;
}

/**
 * Everything around an object as one chain, read from top to bottom: what comes before it,
 * what watches for it, what comes after. Each step says where its links are written.
 */
export function ObjectLinks({
  id,
  steps,
}: {
  id: string;
  steps: readonly ChainStep[];
}) {
  const catalog = useCatalog();
  const missing = danglingReferences(catalog, id);
  // Beside the graph itself, the same in small says nothing more.
  const inGraph = useExplorer(({ route: { view } }) => view.page === "graph");
  return (
    <div className="ob-links">
      {inGraph ? null : <LinksGraph key={id} id={id} />}
      <ol className="ob-chain">
        {steps.map((step) => {
          const shared = sharedDescription(step);
          return (
            <li
              key={step.key}
              data-self={step.self ? "" : undefined}
              data-partial={step.partial ? "" : undefined}
            >
              <h2>
                {step.title}
                {step.cards.length > 1 ? (
                  <span className="n">{step.cards.length}</span>
                ) : null}
                {step.fields.map((field) => (
                  <code key={field}>{field}</code>
                ))}
              </h2>
              {step.note ? <p className="ob-why">{step.note}</p> : null}
              {shared ? <Prose>{shared}</Prose> : null}
              {step.self ? (
                <ul className="ob-rows">
                  <ObjectRow id={id} self />
                </ul>
              ) : null}
              <Shortened items={step.cards} first={ROWS}>
                {(shown, more) => (
                  <>
                    <ul className="ob-rows">
                      {shown.map((card) => (
                        <ObjectRow
                          key={card.key}
                          id={card.otherId}
                          note={
                            card.relation ? <code>{card.relation}</code> : null
                          }
                        >
                          {card.description && !shared ? (
                            <Prose>{card.description}</Prose>
                          ) : null}
                        </ObjectRow>
                      ))}
                    </ul>
                    {more}
                  </>
                )}
              </Shortened>
            </li>
          );
        })}
      </ol>
      {missing.length ? (
        <section className="ob-section">
          <h2>
            Not in this library <span className="n">{missing.length}</span>
          </h2>
          <ul className="ob-missing">
            {missing.map(({ field, reference }, i) => (
              <li key={i}>
                <code>{reference}</code> in <code>{field}</code>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
