"use client";

import { useDeferredValue, useMemo } from "react";
import { ActorMenu, ActorStrip } from "@/components/attack/actor-menu";
import {
  AttackMatrix,
  type CountColours,
  type SubTechniques,
} from "@/components/attack/attack-matrix";
import { TechniqueList } from "@/components/attack/technique-list";
import { ExportMenu, type CsvTable } from "@/components/coverage/export-menu";
import {
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { useOpenKey } from "@/components/ui/pane-parts";
import { plural } from "@/components/ui/plural";
import { usePaneSequence } from "@/components/ui/use-pane-sequence";
import { FilterBox, Segments, type Segment } from "@/components/ui/segments";
import type { Catalog } from "@/lib/explorer/catalog";
import { libraryPlatforms } from "@/lib/explorer/coverage-breakdown";
import { coverageModel, libraryActors } from "@/lib/explorer/coverage-models";
import {
  ATTACK_COLOURS,
  ATTACK_SHOWS,
  MATRICES,
  type AttackColour,
  type AttackShow,
  type AttackView as Attack,
  type Matrix,
} from "@/lib/explorer/route";
import { libraryName } from "@/lib/explorer/title";
import { useViewMemory } from "@/lib/explorer/view-memory";
import {
  findTechnique,
  MATRIX_KIND,
  orderedObjects,
  showCounts,
  sortTechniqueRows,
  techniqueRows,
  type TechniqueSort,
} from "@/lib/graph/attack-columns";
import {
  formatTacticLabel,
  resolveObjectTechniques,
  type AttackMatrixModel,
} from "@/lib/graph/attack-mapping";
import { navigatorLayer } from "@/lib/graph/attack-navigator";
import {
  actorCounts,
  countFor,
  countScale,
  highestCount,
} from "@/lib/graph/attack-overlay";
import { platformId, platformLabel } from "@/lib/opentide/platforms";

const SHOW_LABELS: Record<AttackShow, string> = {
  used: "Used",
  gaps: "Gaps",
  detected: "Detected",
  rules: "With a rule",
  all: "All",
};

const COLOUR_LABELS: Record<AttackColour, string> = {
  detection: "Detection",
  threats: "Threats",
  rules: "Rules",
  actors: "Actors",
};

const KEYS: Partial<Record<AttackShow, string>> = {
  gaps: "gap",
  detected: "described",
  rules: "rule",
};

const RANKED: TechniqueSort = { key: "threat", descending: true };
const NOTHING: ReadonlySet<string> = new Set();

/** The techniques of the object that is open, to find them in the matrix. */
function useOpenTechniques(catalog: Catalog, model: AttackMatrixModel) {
  const id = useExplorer(({ route: { open } }) =>
    open?.kind === "object" ? open.id : null,
  );
  return useMemo(() => {
    const summary = id === null ? undefined : catalog.summaries.get(id);
    const here = summary
      ? resolveObjectTechniques(catalog.graph, summary).filter((technique) =>
          model.techniqueById.has(technique),
        )
      : [];
    return here.length
      ? { marked: new Set(here), markedFor: summary!.name }
      : { marked: NOTHING, markedFor: null };
  }, [catalog, model, id]);
}

/** The numbers a colour stands for, on the whole matrix whatever is shown of it. */
function useCounts(
  model: AttackMatrixModel,
  colour: AttackColour,
  byActors: ReadonlyMap<string, number>,
): CountColours | null {
  return useMemo(() => {
    if (colour === "detection") return null;
    return {
      scale: countScale(highestCount(model, colour, byActors)),
      countOf: (technique) => countFor(technique, colour, byActors),
      says: (count) => plural(count, colour.slice(0, -1)),
    };
  }, [model, colour, byActors]);
}

/**
 * ATT&CK as this library covers it: which techniques its threats use, and which of those
 * nothing detects; on one platform, or against some actors. As the matrix, or as a list with
 * the gaps most threats share first. The address holds every choice.
 */
export function AttackView({ view }: { view: Attack }) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const [subs, setSubs] = useViewMemory<SubTechniques>(
    catalog,
    "coverage.subs",
    { all: false, turned: new Set() },
  );
  const [sort, setSort] = useViewMemory(catalog, "coverage.sort", RANKED);
  const { matrix, layout, colour, actors, text } = view;
  const shownText = useDeferredValue(text);
  const openId = useOpenKey("technique");
  usePaneSequence("attack", (open) => {
    const found =
      open.kind === "technique"
        ? findTechnique((kind) => coverageModel(catalog, kind), open.id)
        : undefined;
    return orderedObjects(found?.technique.objects ?? []).map((o) => o.id);
  });

  const platforms = libraryPlatforms(catalog);
  const platform = view.platform && platformId(view.platform);
  const model = coverageModel(catalog, MATRIX_KIND[matrix], platform);
  const byActor = libraryActors(catalog);
  const theirs = useMemo(
    () =>
      actors.length
        ? new Set(actors.flatMap((name) => [...(byActor.get(name) ?? [])]))
        : null,
    [byActor, actors],
  );
  const byActors = useMemo(
    () => actorCounts(byActor, actors.length ? actors : byActor.keys()),
    [byActor, actors],
  );
  const totals = useMemo(
    () => showCounts(model.techniqueById.values(), theirs),
    [model, theirs],
  );
  const { marked, markedFor } = useOpenTechniques(catalog, model);
  const colours = useCounts(model, colour, byActors);
  // The list opens on what there is to do, the matrix on the whole picture.
  const show = view.show ?? (layout === "matrix" ? "used" : "gaps");
  // A tactic of another matrix narrows nothing here.
  const tactic =
    layout === "list" && view.tactic && model.tactics.includes(view.tactic)
      ? view.tactic
      : null;

  const change = (next: Partial<Attack>) =>
    navigate({ view: { ...view, ...next } }, { replace: true });
  const clear = () =>
    change({ text: "", tactic: null, actors: [], show: "all" });
  const narrowed =
    shownText.trim() !== "" || tactic !== null || actors.length > 0;
  const empty = (
    <NoTechniques
      narrowed={narrowed}
      show={show}
      matrix={matrix}
      onClear={show === "all" && !narrowed ? null : clear}
    />
  );
  // The arrow keys move what is open along with them, and open nothing by themselves.
  const follow = (id: string) => {
    if (openId) {
      navigate({ open: { kind: "technique", id } }, { replace: true });
    }
  };

  const table = (): CsvTable => ({
    head: [
      "Technique",
      "Name",
      "Tactics",
      "Threats",
      "Objectives",
      "Signals",
      "Rules",
    ],
    rows: sortTechniqueRows(
      techniqueRows(model, { show, text, tactic, theirs }),
      sort,
    ).map(({ technique, tactics, counts }) => [
      technique.techniqueId,
      technique.name,
      tactics.map(formatTacticLabel).join(", "),
      counts.threat,
      counts.objective,
      counts.signal,
      counts.rule,
    ]),
  });
  const layer = () =>
    navigatorLayer(model, {
      library: libraryName(catalog.bundle.source),
      colour,
      platform: platform && platformLabel(platform),
      actors,
      theirs,
      actorCounts: byActors,
      show,
    });

  return (
    <section className="fill" aria-label="ATT&CK coverage">
      <div className="toolbar">
        <div className="toolbar-row wv-tools">
          <FilterBox
            label="Filter techniques"
            placeholder="Name or ID"
            value={text}
            onChange={(value) => change({ text: value })}
          />
          <Segments
            label="ATT&CK matrix"
            value={matrix}
            options={useMatrices(matrix)}
            onChange={(value) => change({ matrix: value })}
          />
          <Segments
            label="Techniques shown"
            value={show}
            options={ATTACK_SHOWS.map((value) => ({
              value,
              label: SHOW_LABELS[value],
              count: totals[value],
              mark: KEYS[value] ? (
                <span
                  aria-hidden="true"
                  className="cov-key"
                  data-level={KEYS[value]}
                />
              ) : undefined,
            }))}
            onChange={(value) => change({ show: value })}
          />
          <Segments
            label="Layout"
            value={layout}
            options={[
              { value: "matrix", label: "Matrix" },
              { value: "list", label: "List" },
            ]}
            onChange={(value) => change({ layout: value, show: null })}
          />
        </div>
        <div className="toolbar-row wv-tools cov-second">
          {layout === "matrix" ? (
            <>
              <label className="cov-choice">
                Colour by
                <select
                  className="input wv-select"
                  value={colour}
                  onChange={(event) =>
                    change({ colour: event.target.value as AttackColour })
                  }
                >
                  {ATTACK_COLOURS.map((value) => (
                    <option key={value} value={value}>
                      {COLOUR_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn"
                aria-pressed={subs.all}
                onClick={() => setSubs({ all: !subs.all, turned: new Set() })}
              >
                Sub-techniques
              </button>
            </>
          ) : (
            <select
              className="input wv-select"
              aria-label="Tactic"
              value={tactic ?? ""}
              onChange={(event) =>
                change({ tactic: event.target.value || null })
              }
            >
              <option value="">Every tactic</option>
              {model.tactics.map((name) => (
                <option key={name} value={name}>
                  {formatTacticLabel(name)}
                </option>
              ))}
            </select>
          )}
          {platforms.length ? (
            <label className="cov-choice">
              <span>Rules on</span>
              <select
                aria-label="Rules on"
                className="input wv-select"
                value={platform ?? ""}
                onChange={(event) =>
                  change({ platform: event.target.value || null })
                }
              >
                <option value="">every platform</option>
                {[
                  ...platforms,
                  // One a link names, and no rule here is for.
                  ...(platform && !platforms.includes(platform)
                    ? [platform]
                    : []),
                ].map((name) => (
                  <option key={name} value={name}>
                    {platformLabel(name)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <ActorMenu
            model={model}
            picked={actors}
            onPick={(names) => change({ actors: names })}
          />
          <span className="spacer" />
          <ExportMenu name={`attack-${matrix}`} table={table} layer={layer} />
        </div>
        {theirs ? (
          <ActorStrip
            model={model}
            theirs={theirs}
            picked={actors}
            show={show}
            onPick={(names) => change({ actors: names })}
            onShow={(value) => change({ show: value })}
          />
        ) : null}
      </div>
      {layout === "matrix" ? (
        <AttackMatrix
          key={matrix}
          view={view}
          model={model}
          show={show}
          text={shownText}
          theirs={theirs}
          marked={marked}
          markedFor={markedFor}
          counts={colours}
          openId={openId}
          subs={subs}
          onSubs={setSubs}
          onTactic={(name) =>
            change({ tactic: name, show: "used", layout: "list" })
          }
          onFollow={follow}
          empty={empty}
        />
      ) : (
        <TechniqueList
          model={model}
          show={show}
          text={shownText}
          tactic={tactic}
          theirs={theirs}
          sort={sort}
          onSort={setSort}
          openId={openId}
          onFollow={follow}
          empty={empty}
        />
      )}
    </section>
  );
}

/** The matrices the library names a technique of, and the one the address asks for. */
function useMatrices(current: Matrix): Array<Segment<Matrix>> {
  const catalog = useCatalog();
  return useMemo(
    () =>
      MATRICES.filter(
        (matrix) =>
          matrix === current ||
          catalog.overview.attack.some(
            (row) => row.matrix === MATRIX_KIND[matrix],
          ),
      ).map((matrix) => ({ value: matrix, label: MATRIX_KIND[matrix] })),
    [catalog, current],
  );
}

function NoTechniques({
  narrowed,
  show,
  matrix,
  onClear,
}: {
  narrowed: boolean;
  show: AttackShow;
  matrix: Matrix;
  onClear: (() => void) | null;
}) {
  const kind = MATRIX_KIND[matrix];
  const text = narrowed
    ? {
        used: "No technique in the library matches.",
        gaps: "No gap matches.",
        detected: "No detected technique matches.",
        rules: "No technique with a rule matches.",
        all: "No technique matches.",
      }[show]
    : {
        used: `This library names no ${kind} technique.`,
        gaps: `No gaps: every ${kind} technique the library's threats use is detected.`,
        detected: `Nothing in this library detects a technique of ${kind} yet.`,
        rules: `No rule here looks for a technique of ${kind} yet.`,
        all: `The vocabulary has no ${kind} techniques.`,
      }[show];
  return (
    <>
      <p>{text}</p>
      {onClear ? (
        <button type="button" className="btn" onClick={onClear}>
          Show all of ATT&CK
        </button>
      ) : null}
    </>
  );
}
