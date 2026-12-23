"use client";

import { useDeferredValue, useMemo } from "react";
import {
  CoverageMatrix,
  type SubTechniques,
} from "@/components/coverage/coverage-matrix";
import { TechniqueList } from "@/components/coverage/technique-list";
import {
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { useOpenKey } from "@/components/ui/pane-parts";
import { usePaneSequence } from "@/components/ui/use-pane-sequence";
import { FilterBox, Segments, type Segment } from "@/components/ui/segments";
import { coverageModel } from "@/lib/explorer/coverage-models";
import { MATRICES, type Matrix, type View } from "@/lib/explorer/route";
import { useViewMemory } from "@/lib/explorer/view-memory";
import {
  COVERAGE_SHOWS,
  findTechnique,
  MATRIX_KIND,
  orderedObjects,
  standingOf,
  type CoverageShow,
  type TechniqueSort,
} from "@/lib/graph/attack-columns";
import { formatTacticLabel } from "@/lib/graph/attack-mapping";

const SHOW_LABELS: Record<CoverageShow, string> = {
  used: "Used",
  gaps: "Gaps",
  detected: "Detected",
  all: "All",
};

const RANKED: TechniqueSort = { key: "threat", descending: true };

/**
 * ATT&CK as this library covers it: which techniques its threats use, and which of those
 * nothing detects. As the matrix, or as a list with the gaps most threats share first.
 */
export function CoverageView({
  view,
}: {
  view: Extract<View, { page: "coverage" }>;
}) {
  const catalog = useCatalog();
  const { navigate } = useExplorerActions();
  const [layout, setLayout] = useViewMemory<"matrix" | "list">(
    catalog,
    "coverage.layout",
    "matrix",
  );
  // Each layout answers its own question, so each keeps its own choice.
  const [matrixShow, setMatrixShow] = useViewMemory<CoverageShow>(
    catalog,
    "coverage.matrix.show",
    "used",
  );
  const [listShow, setListShow] = useViewMemory<CoverageShow>(
    catalog,
    "coverage.list.show",
    "gaps",
  );
  const [subs, setSubs] = useViewMemory<SubTechniques>(
    catalog,
    "coverage.subs",
    { all: false, turned: new Set() },
  );
  const [tactic, setTactic] = useViewMemory<string | null>(
    catalog,
    "coverage.tactic",
    null,
  );
  const [sort, setSort] = useViewMemory(catalog, "coverage.sort", RANKED);
  const [text, setText] = useViewMemory(catalog, "coverage.text", "");
  const shownText = useDeferredValue(text);
  const openId = useOpenKey("technique");
  usePaneSequence("coverage", (open) => {
    const found =
      open.kind === "technique"
        ? findTechnique((kind) => coverageModel(catalog, kind), open.id)
        : undefined;
    return orderedObjects(found?.technique.objects ?? []).map((o) => o.id);
  });

  const model = coverageModel(catalog, MATRIX_KIND[view.matrix]);
  const standing = useMemo(
    () => standingOf(model.techniqueById.values()),
    [model],
  );
  const counts: Record<CoverageShow, number> = {
    used: standing.used,
    gaps: standing.gaps,
    detected: standing.detected,
    all: standing.total,
  };
  const show = layout === "matrix" ? matrixShow : listShow;
  const setShow = layout === "matrix" ? setMatrixShow : setListShow;
  // A tactic of another matrix narrows nothing here.
  const inTactic = tactic && model.tactics.includes(tactic) ? tactic : null;

  const clear = () => {
    setText("");
    setTactic(null);
    setShow("all");
  };
  const empty = (
    <NoTechniques
      narrowed={shownText.trim() !== "" || inTactic !== null}
      show={show}
      matrix={view.matrix}
      onClear={show === "all" && !shownText && !inTactic ? null : clear}
    />
  );
  // The arrow keys move what is open along with them, and open nothing by themselves.
  const follow = (id: string) => {
    if (openId) {
      navigate({ open: { kind: "technique", id } }, { replace: true });
    }
  };

  return (
    <section className="fill" aria-label="ATT&CK coverage">
      <div className="toolbar">
        <div className="toolbar-row wv-tools">
          <FilterBox
            label="Filter techniques"
            placeholder="Name or ID"
            value={text}
            onChange={setText}
          />
          <Segments
            label="ATT&CK matrix"
            value={view.matrix}
            options={useMatrices(view.matrix)}
            onChange={(matrix) =>
              navigate(
                { view: { page: "coverage", matrix } },
                { replace: true },
              )
            }
          />
          <Segments
            label="Layout"
            value={layout}
            options={[
              { value: "matrix", label: "Matrix" },
              { value: "list", label: "List" },
            ]}
            onChange={setLayout}
          />
          {layout === "matrix" ? (
            <button
              type="button"
              className="btn"
              aria-pressed={subs.all}
              onClick={() => setSubs({ all: !subs.all, turned: new Set() })}
            >
              Sub-techniques
            </button>
          ) : (
            <select
              className="input wv-select"
              aria-label="Tactic"
              value={inTactic ?? ""}
              onChange={(event) => setTactic(event.target.value || null)}
            >
              <option value="">Every tactic</option>
              {model.tactics.map((name) => (
                <option key={name} value={name}>
                  {formatTacticLabel(name)}
                </option>
              ))}
            </select>
          )}
          <Segments
            label="Techniques shown"
            value={show}
            options={COVERAGE_SHOWS.map((value) => ({
              value,
              label: SHOW_LABELS[value],
              count: counts[value],
              mark:
                value === "gaps" || value === "detected" ? (
                  <span
                    aria-hidden="true"
                    className="cov-key"
                    data-level={value === "gaps" ? "gap" : "described"}
                  />
                ) : undefined,
            }))}
            onChange={setShow}
          />
        </div>
      </div>
      {layout === "matrix" ? (
        <CoverageMatrix
          key={view.matrix}
          matrix={view.matrix}
          model={model}
          show={show}
          text={shownText}
          openId={openId}
          subs={subs}
          onSubs={setSubs}
          onTactic={(name) => {
            setTactic(name);
            setListShow("used");
            setLayout("list");
          }}
          onFollow={follow}
          empty={empty}
        />
      ) : (
        <TechniqueList
          model={model}
          show={show}
          text={shownText}
          tactic={inTactic}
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
  show: CoverageShow;
  matrix: Matrix;
  onClear: (() => void) | null;
}) {
  const kind = MATRIX_KIND[matrix];
  const text = narrowed
    ? {
        used: "No technique in the library matches.",
        gaps: "No gap matches.",
        detected: "No detected technique matches.",
        all: "No technique matches.",
      }[show]
    : {
        used: `This library names no ${kind} technique.`,
        gaps: `No gaps: every ${kind} technique the library's threats use is detected.`,
        detected: `Nothing in this library detects a technique of ${kind} yet.`,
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
