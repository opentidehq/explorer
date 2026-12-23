import type { Catalog } from "@/lib/explorer/catalog";
import {
  buildAttackMatrixModel,
  type AttackMatrixKind,
  type AttackMatrixModel,
} from "@/lib/graph/attack-mapping";

const models = new WeakMap<Catalog, Map<AttackMatrixKind, AttackMatrixModel>>();

/** The whole library on one matrix, built once: the view and the technique pane share it. */
export function coverageModel(
  catalog: Catalog,
  kind: AttackMatrixKind,
): AttackMatrixModel {
  let byKind = models.get(catalog);
  if (!byKind) models.set(catalog, (byKind = new Map()));
  let model = byKind.get(kind);
  if (!model) {
    model = buildAttackMatrixModel(
      catalog.graph,
      catalog.bundle.summaries,
      new Set(catalog.summaries.keys()),
      catalog.vocab,
      kind,
    );
    byKind.set(kind, model);
  }
  return model;
}
