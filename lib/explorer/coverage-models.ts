import type { Catalog } from "@/lib/explorer/catalog";
import { rulePlatforms } from "@/lib/explorer/coverage-standing";
import {
  buildAttackMatrixModel,
  type AttackMatrixKind,
  type AttackMatrixModel,
} from "@/lib/graph/attack-mapping";
import {
  actorTechniques,
  type ActorTechniques,
} from "@/lib/graph/attack-overlay";

const actors = new WeakMap<Catalog, ActorTechniques>();

/** Every actor the threats name, with the techniques of those threats. Built once. */
export function libraryActors(catalog: Catalog): ActorTechniques {
  let built = actors.get(catalog);
  if (!built) {
    const { graph, byType, facts } = catalog;
    built = actorTechniques(
      graph,
      byType.threat,
      (id) => facts.get(id)?.actors ?? [],
    );
    actors.set(catalog, built);
  }
  return built;
}

const models = new WeakMap<Catalog, Map<string, AttackMatrixModel>>();

/**
 * The library on one matrix, built once: the view and the technique pane share it. With a
 * platform, of the rules only those that run there.
 */
export function coverageModel(
  catalog: Catalog,
  kind: AttackMatrixKind,
  platform: string | null = null,
): AttackMatrixModel {
  let kept = models.get(catalog);
  if (!kept) models.set(catalog, (kept = new Map()));
  const key = `${kind} ${platform ?? ""}`;
  let model = kept.get(key);
  if (!model) {
    model = buildAttackMatrixModel(
      catalog.graph,
      catalog.bundle.summaries,
      new Set(
        catalog.bundle.summaries.flatMap(({ uuid, type }) =>
          platform &&
          type === "rule" &&
          !rulePlatforms(catalog, uuid).includes(platform)
            ? []
            : uuid,
        ),
      ),
      catalog.vocab,
      kind,
    );
    kept.set(key, model);
  }
  return model;
}
