"use client";

import { LevelMark } from "@/components/attack/level-mark";
import { ExportMenu } from "@/components/coverage/export-menu";
import { RouteLink, useCatalog } from "@/components/shell/explorer-state";
import { ObjectRows, PaneHead } from "@/components/ui/pane-parts";
import { techniqueName } from "@/lib/explorer/catalog";
import { objectList, type ObjectList } from "@/lib/explorer/coverage-lists";
import { coverageModel } from "@/lib/explorer/coverage-models";
import { searchView } from "@/lib/explorer/route";
import { coverageLevel, findTechnique } from "@/lib/graph/attack-columns";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";

/** The objects a number counts, each opening in its place; Back leads here again. */
export function ListPane({ listKey }: { listKey: string }) {
  const catalog = useCatalog();
  const list = objectList(catalog, listKey);
  if (!list) {
    return (
      <article className="vp">
        <PaneHead kind="List" title="Nothing here" />
        <div className="vp-body">
          <p>This library has no list of that name.</p>
        </div>
      </article>
    );
  }
  const { title, within, of, ids, query } = list;
  return (
    <article className="vp">
      <PaneHead kind={within ?? "The whole library"} title={title} />
      <div className="vp-body">
        <p className="vp-links cvg-list-tools">
          {query !== null && of !== "technique" ? (
            <RouteLink className="btn" view={searchView(query, of)} open={null}>
              Open in the library
            </RouteLink>
          ) : null}
          <ExportMenu
            name="coverage-list"
            table={() => ({
              head: ["id", "name"],
              rows: ids.map((id) => [
                id,
                catalog.summaries.get(id)?.name ??
                  techniqueName(catalog.vocab, id),
              ]),
            })}
          />
        </p>
        {of === "technique" ? (
          <Techniques list={list} />
        ) : (
          <ObjectRows
            title={TYPE_PLURALS[of].replace(/^./, (c) => c.toUpperCase())}
            ids={ids}
            none="None."
          />
        )}
      </div>
    </article>
  );
}

function Techniques({ list: { ids } }: { list: ObjectList }) {
  const catalog = useCatalog();
  return (
    <section className="vp-section">
      <h2>
        Techniques <span className="n">{ids.length}</span>
      </h2>
      <ul className="vp-rows">
        {ids.map((id) => {
          const found = findTechnique(
            (kind) => coverageModel(catalog, kind),
            id,
          );
          return (
            <li key={id}>
              {found ? (
                <LevelMark level={coverageLevel(found.technique)} />
              ) : null}
              <RouteLink open={{ kind: "technique", id }}>
                <code>{id}</code> {techniqueName(catalog.vocab, id)}
              </RouteLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
