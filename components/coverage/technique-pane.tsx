"use client";

import { LevelMark } from "@/components/coverage/level-mark";
import { RouteLink, useCatalog } from "@/components/shell/explorer-state";
import { OutIcon } from "@/components/shell/icons";
import { Markdown } from "@/components/ui/markdown";
import { ObjectRows, PaneHead } from "@/components/ui/pane-parts";
import { plural } from "@/components/ui/plural";
import { techniqueUrl } from "@/lib/explorer/catalog";
import { coverageModel } from "@/lib/explorer/coverage-models";
import { searchView } from "@/lib/explorer/route";
import {
  countOf,
  coverageLevel,
  findTechnique,
  orderedObjects,
  parentTechnique,
  subTechniqueName,
  type CoverageLevel,
} from "@/lib/graph/attack-columns";
import {
  formatTacticLabel,
  type AttackMatrixModel,
  type AttackObject,
  type AttackTechniqueMapping,
} from "@/lib/graph/attack-mapping";
import { TYPE_PLURALS } from "@/lib/opentide/type-names";
import { OBJECT_TYPES } from "@/lib/opentide/types";

const HEADINGS = {
  threat: "Threats that use it",
  objective: "Objectives",
  signal: "Signals",
  rule: "Rules",
} as const;

/** One technique: what it is, and what the library has for it. */
export function TechniquePane({ id }: { id: string }) {
  const catalog = useCatalog();
  const found = findTechnique((kind) => coverageModel(catalog, kind), id);

  if (!found) {
    return (
      <article className="vp">
        <PaneHead kind="Technique" title={id} mono />
        <p className="vp-verdict">
          This library&apos;s vocabulary has no such technique.
        </p>
      </article>
    );
  }

  const { model, technique } = found;
  const { techniqueId, name, description, objects } = technique;
  const parentId = parentTechnique(techniqueId);
  const parent = parentId ? model.techniqueById.get(parentId) : undefined;
  const ordered = orderedObjects(objects);
  const tactics = model.techniques.flatMap((placed) =>
    placed.techniqueId === techniqueId ? formatTacticLabel(placed.tactic) : [],
  );
  const idsOf = (role: AttackObject["role"]) =>
    ordered.flatMap((object) => (object.role === role ? object.id : []));

  return (
    <article className="vp">
      <PaneHead
        kind={
          <>
            Technique <code>{techniqueId}</code>
          </>
        }
        title={name}
      />
      <div className="vp-body">
        <p className="vp-verdict">
          <LevelMark level={coverageLevel(technique)} />
          {verdict(technique)}
        </p>
        <dl className="vp-facts">
          <div>
            <dt>{tactics.length === 1 ? "Tactic" : "Tactics"}</dt>
            <dd>{tactics.join(", ")}</dd>
          </div>
          <div>
            <dt>Matrix</dt>
            <dd>
              {[model.matrix, model.versionLabel].filter(Boolean).join(" ")}
            </dd>
          </div>
          {parent ? (
            <div>
              <dt>Technique</dt>
              <dd>
                <RouteLink open={{ kind: "technique", id: parent.techniqueId }}>
                  {parent.name}
                </RouteLink>
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="vp-links">
          <a
            className="out"
            href={techniqueUrl(techniqueId)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {techniqueId} on attack.mitre.org <OutIcon />
          </a>
          {objects.length ? (
            <RouteLink view={searchView(`technique:${techniqueId}`)}>
              Show in the library
            </RouteLink>
          ) : null}
        </p>
        {description ? (
          <Markdown className="vp-prose">{description}</Markdown>
        ) : null}
        {OBJECT_TYPES.map((role) => (
          <ObjectRows key={role} title={HEADINGS[role]} ids={idsOf(role)} />
        ))}
        <SubTechniqueRows model={model} technique={technique} />
      </div>
    </article>
  );
}

const DETECTED: Record<CoverageLevel, string> = {
  gap: "Nothing detects it.",
  described: "Its detection is described, and no rule looks for it.",
  rule: "",
  none: "",
};

function verdict(technique: AttackTechniqueMapping): string {
  const { objects } = technique;
  if (!objects.length) return "Nothing in this library names it.";
  const threats = countOf(objects, "threat");
  const rules = countOf(objects, "rule");
  const level = coverageLevel(technique);
  return [
    threats
      ? `${plural(threats, "threat uses", "threats use")} it.`
      : "No threat here uses it.",
    level === "rule"
      ? `${plural(rules, "rule looks", "rules look")} for it.`
      : DETECTED[level],
  ].join(" ");
}

function SubTechniqueRows({
  model,
  technique,
}: {
  model: AttackMatrixModel;
  technique: AttackTechniqueMapping;
}) {
  const subs = [...model.techniqueById.values()]
    .filter((sub) => parentTechnique(sub.techniqueId) === technique.techniqueId)
    .toSorted((a, b) => (a.techniqueId < b.techniqueId ? -1 : 1));
  if (!subs.length) return null;
  return (
    <section className="vp-section">
      <h2>
        Sub-techniques <span className="n">{subs.length}</span>
      </h2>
      <ul className="vp-rows">
        {subs.map((sub) => (
          <li key={sub.techniqueId}>
            <LevelMark level={coverageLevel(sub)} />
            <RouteLink open={{ kind: "technique", id: sub.techniqueId }}>
              <code>{sub.techniqueId}</code> {subTechniqueName(sub, technique)}
            </RouteLink>
            <span className="vp-detail">{countsOf(sub.objects)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** `3 threats, 1 rule`, leaving out what there is none of. */
function countsOf(objects: readonly AttackObject[]): string {
  return OBJECT_TYPES.flatMap((role) => {
    const count = countOf(objects, role);
    return count ? plural(count, role, TYPE_PLURALS[role]) : [];
  }).join(", ");
}
