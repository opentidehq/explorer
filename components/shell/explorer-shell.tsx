"use client";

import dynamic from "next/dynamic";
import { useDeferredValue, useEffect, useRef, type CSSProperties } from "react";
import { useCatalog, useExplorer } from "@/components/shell/explorer-state";
import { Header, ViewLinks } from "@/components/shell/header";
import { Missing } from "@/components/shell/missing";
// Not loaded on demand: what is typed right after ⌘K would be lost.
import { Palette } from "@/components/shell/palette";
import { VIEW_LABELS } from "@/components/shell/nav";
import { PageBoundary } from "@/components/shell/page-boundary";
import { Shortcuts } from "@/components/shell/shortcuts";
import { Splitter, usePaneShare } from "@/components/shell/splitter";
import { NARROW, useMedia } from "@/components/shell/use-media";
import { useShortcuts } from "@/components/shell/use-shortcuts";
import type { Open, View } from "@/lib/explorer/route";
import { pageTitle } from "@/lib/explorer/title";

const LibraryView = dynamic(() =>
  import("@/components/library/library-view").then((m) => m.LibraryView),
);
const GraphView = dynamic(() =>
  import("@/components/graph/graph-view").then((m) => m.GraphView),
);
const CoverageView = dynamic(() =>
  import("@/components/coverage/coverage-view").then((m) => m.CoverageView),
);
const AttackView = dynamic(() =>
  import("@/components/attack/attack-view").then((m) => m.AttackView),
);
const VisibilityView = dynamic(() =>
  import("@/components/visibility/visibility-view").then(
    (m) => m.VisibilityView,
  ),
);
const ChecksView = dynamic(() =>
  import("@/components/checks/checks-view").then((m) => m.ChecksView),
);
const ObjectPane = dynamic(() =>
  import("@/components/object/object-pane").then((m) => m.ObjectPane),
);
const TechniquePane = dynamic(() =>
  import("@/components/attack/technique-pane").then((m) => m.TechniquePane),
);
const SourcePane = dynamic(() =>
  import("@/components/visibility/source-pane").then((m) => m.SourcePane),
);
const ListPane = dynamic(() =>
  import("@/components/coverage/list-pane").then((m) => m.ListPane),
);

function ViewOf({ view }: { view: View }) {
  switch (view.page) {
    case "library":
      return <LibraryView view={view} />;
    case "graph":
      return <GraphView view={view} />;
    case "coverage":
      return <CoverageView view={view} />;
    case "attack":
      return <AttackView view={view} />;
    case "visibility":
      return <VisibilityView view={view} />;
    case "checks":
      return <ChecksView view={view} />;
    case "missing":
      return <Missing />;
  }
}

function PaneOf({ open }: { open: Open }) {
  switch (open.kind) {
    case "object":
      return <ObjectPane key={open.id} open={open} />;
    case "technique":
      return <TechniquePane key={open.id} id={open.id} />;
    case "source":
      return <SourcePane key={open.key} sourceKey={open.key} />;
    case "list":
      return <ListPane key={open.key} listKey={open.key} />;
  }
}

function openKey(open: Open | null): string {
  if (!open) return "";
  return `${open.kind}:${"key" in open ? open.key : open.id}`;
}

function Toast() {
  const toast = useExplorer((s) => s.toast);
  return (
    // The text is announced as it changes; the nonce restarts the animation.
    <div role="status">
      {toast ? (
        <p className="toast" key={toast.nonce}>
          {toast.text}
        </p>
      ) : null}
    </div>
  );
}

export function ExplorerShell() {
  const catalog = useCatalog();
  const route = useExplorer((s) => s.route);
  const overlay = useExplorer((s) => s.overlay);
  const windowRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const { view } = route;
  const { share, setShare } = usePaneShare(
    view.page === "graph" ? "drawing" : "page",
  );
  // The list answers a held arrow key at once; the pane draws what the reader stops at.
  const open = useDeferredValue(route.open);
  const narrow = useMedia(NARROW);
  useShortcuts();

  useEffect(() => {
    document.title = pageTitle(catalog, route);
  }, [catalog, route]);

  // A new view takes the focus, as a page load would, so the keyboard and a screen reader
  // start at its top. The first one leaves it where the browser put it.
  const shown = useRef(view.page);
  useEffect(() => {
    if (shown.current === view.page) return;
    shown.current = view.page;
    viewRef.current?.focus({ preventScroll: true });
  }, [view.page]);

  // What is open changed under a reader who was in the pane: they stay there, at its top. When
  // it closed, they are back in the view, unless the view has already put them on a row.
  const paneKey = openKey(open);
  const inPane = useRef(false);
  useEffect(() => {
    if (!inPane.current || document.activeElement !== document.body) return;
    (paneRef.current ?? viewRef.current)?.focus({ preventScroll: true });
  }, [paneKey]);
  useEffect(() => {
    const onFocus = () => {
      inPane.current =
        paneRef.current?.contains(document.activeElement) ?? false;
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);

  return (
    <div className="app">
      <a className="skip" href={narrow && open ? "#pane" : "#view"}>
        Skip to the content
      </a>
      <Header />
      <div
        className="window"
        ref={windowRef}
        data-open={open ? "" : undefined}
        style={{ "--pane": `${share}%` } as CSSProperties}
      >
        <main className="view" id="view" ref={viewRef} tabIndex={-1}>
          {view.page === "missing" ? null : (
            <h1 className="vh">{VIEW_LABELS[view.page]}</h1>
          )}
          <PageBoundary resetKey={view.page}>
            <ViewOf view={view} />
          </PageBoundary>
        </main>
        {open ? (
          // Where it covers the view, it is the page.
          <div
            className="details"
            role={narrow ? "main" : "complementary"}
            aria-label="Details"
          >
            <Splitter share={share} onShare={setShare} frame={windowRef} />
            <div className="pane" id="pane" ref={paneRef} tabIndex={-1}>
              <PageBoundary resetKey={paneKey}>
                <PaneOf open={open} />
              </PageBoundary>
            </div>
          </div>
        ) : null}
      </div>
      <ViewLinks className="tabbar" />
      {overlay === "palette" ? <Palette /> : null}
      {overlay === "shortcuts" ? <Shortcuts /> : null}
      <Toast />
    </div>
  );
}
