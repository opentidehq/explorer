"use client";

import { useState, type ReactNode } from "react";
import {
  ObjectLink,
  RouteLink,
  useCatalog,
  useCopy,
  useExplorer,
  useExplorerStore,
} from "@/components/shell/explorer-state";
import { DetectionMark } from "@/components/detection-mark";
import { CloseIcon, LinkIcon } from "@/components/shell/icons";
import { detectionOf } from "@/lib/explorer/detection";
import { hrefFor, type Open } from "@/lib/explorer/route";

/** The top of a pane: what is open, a link to it, and the way out. */
export function PaneHead({
  kind,
  title,
  mono = false,
}: {
  /** What it is, before the title: `Technique T1059`. */
  kind: ReactNode;
  title: string;
  /** The title is an identifier. */
  mono?: boolean;
}) {
  const copy = useCopy();
  const store = useExplorerStore();
  return (
    <>
      <header className="pane-head vp-head">
        <p className="cut mut">{kind}</p>
        <span className="spacer" />
        <button
          type="button"
          className="btn ghost ob-tool"
          title="Copy a link to this"
          onClick={() =>
            // Not the address bar's: it can be a moment behind while the arrow keys move.
            copy(
              new URL(hrefFor(store.get().route), window.location.href).href,
              "Link copied",
            )
          }
        >
          <LinkIcon />
          <span>Copy link</span>
        </button>
        <RouteLink
          open={null}
          className="icon"
          aria-label="Close"
          title="Close (Esc)"
        >
          <CloseIcon />
        </RouteLink>
      </header>
      <h1 className={mono ? "vp-title vp-mono" : "vp-title"}>{title}</h1>
    </>
  );
}

/** More than this and the pane is a second library: the rest waits for a click. */
const SHOWN_AT_FIRST = 30;

/**
 * Objects by name, each opening in the pane. The mark says how far detection gets for it, as
 * in the library's list. An id the corpus lacks shows as itself.
 */
export function ObjectRows({
  title,
  ids,
  none,
  detail,
}: {
  title: string;
  ids: readonly string[];
  /** Shown for an empty list; without it the section is left out. */
  none?: string;
  detail?: (id: string) => ReactNode;
}) {
  const { graph, summaries } = useCatalog();
  const [all, setAll] = useState(false);
  if (!ids.length && !none) return null;
  const shown = all ? ids : ids.slice(0, SHOWN_AT_FIRST);
  return (
    <section className="vp-section">
      <h2>
        {title} <span className="n">{ids.length}</span>
      </h2>
      {ids.length ? (
        <ul className="vp-rows">
          {shown.map((id) => {
            const summary = summaries.get(id);
            const extra = detail?.(id);
            return (
              <li key={id}>
                {summary ? (
                  <DetectionMark state={detectionOf(graph, id)} />
                ) : null}
                {summary ? (
                  <ObjectLink id={id}>{summary.name}</ObjectLink>
                ) : (
                  <code title="Not in this library">{id}</code>
                )}
                {extra ? <span className="vp-detail">{extra}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="vp-none">{none}</p>
      )}
      {shown.length < ids.length ? (
        <button type="button" className="btn" onClick={() => setAll(true)}>
          Show all {ids.length}
        </button>
      ) : null}
    </section>
  );
}

/** What is open beside the view, as a stable value: re-renders only when that changes. */
export function useOpenKey(
  kind: Exclude<Open["kind"], "object">,
): string | null {
  return useExplorer(({ route: { open } }) => {
    if (open?.kind !== kind) return null;
    return "key" in open ? open.key : open.id;
  });
}
