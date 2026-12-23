"use client";

import dynamic from "next/dynamic";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ObjectList } from "@/components/library/object-list";
import { LibraryToolbar, tabLabel } from "@/components/library/toolbar";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { libraryResult, type LibraryResult } from "@/lib/explorer/library";
import type { LibraryView as LibraryViewState } from "@/lib/explorer/route";
import { OBJECT_TYPES } from "@/lib/opentide/types";

const ObjectMap = dynamic(() =>
  import("@/components/library/object-map").then((m) => m.ObjectMap),
);

const BY_NAME = { key: "name", descending: false } as const;

/** Nothing to list: say why, and lead to what there is. */
function Empty({
  view,
  counts,
}: {
  view: LibraryViewState;
  counts: LibraryResult["counts"];
}) {
  const { navigate, setSequence } = useExplorerActions();
  useEffect(() => setSequence([]), [setSequence]);
  const { query, show } = view;
  const kind = show === "all" ? "objects" : tabLabel(show).toLowerCase();
  const elsewhere = OBJECT_TYPES.filter((type) => counts[type] > 0);
  return (
    <div className="empty scroll" role="status">
      <p>
        {query.trim() ? (
          <>
            No {kind} match <b>{query.trim()}</b>.
          </>
        ) : (
          `This library has no ${kind} yet.`
        )}
      </p>
      <p className="empty-actions">
        {elsewhere.map((type) => (
          <RouteLink key={type} className="btn" view={{ ...view, show: type }}>
            {tabLabel(type)}
            <span className="n">{counts[type]}</span>
          </RouteLink>
        ))}
        {query.trim() ? (
          <button
            type="button"
            className="btn"
            onClick={() => navigate({ view: { ...view, query: "" } })}
          >
            Clear the search
          </button>
        ) : null}
      </p>
    </div>
  );
}

/** The library: its objects as a list or on the map, under one set of filters. */
export function LibraryView({ view: asked }: { view: LibraryViewState }) {
  const catalog = useCatalog();
  // Typing is never held up by the list it changes.
  const view = useDeferredValue(asked);
  const result = useMemo(
    () =>
      libraryResult(
        catalog,
        // The map has no first and last: it keeps its columns while words are searched.
        view.layout === "map" ? { ...view, sort: BY_NAME } : view,
      ),
    [catalog, view],
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const { groups } = result;

  const onCollapse = (key: string) => {
    const next = new Set(collapsed);
    if (!next.delete(key)) next.add(key);
    setCollapsed(next);
  };

  return (
    <div className="fill lib">
      <h1 className="vh">Library</h1>
      <LibraryToolbar view={asked} counts={result.counts} />
      {!groups.length ? (
        <Empty view={view} counts={result.counts} />
      ) : view.layout === "map" ? (
        <ObjectMap view={view} groups={groups} />
      ) : (
        <ObjectList
          view={view}
          groups={groups}
          collapsed={collapsed}
          onCollapse={onCollapse}
        />
      )}
    </div>
  );
}
