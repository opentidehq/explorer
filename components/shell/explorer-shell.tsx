"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { PageBoundary } from "@/components/shell/page-boundary";
import { Header } from "@/components/shell/header";
import { Menu } from "@/components/shell/menu";
import {
  useCatalog,
  useExplorer,
  useExplorerActions,
  useExplorerStore,
} from "@/components/shell/explorer-state";
import { Missing } from "@/components/shell/missing";
import type { Open, View } from "@/lib/explorer/route";
import { pageTitle } from "@/lib/explorer/title";

const LibraryView = dynamic(() =>
  import("@/components/library/library-view").then((m) => m.LibraryView),
);
const CoverageView = dynamic(() =>
  import("@/components/coverage/coverage-view").then((m) => m.CoverageView),
);
const TelemetryView = dynamic(() =>
  import("@/components/telemetry/telemetry-view").then((m) => m.TelemetryView),
);
const ChecksView = dynamic(() =>
  import("@/components/checks/checks-view").then((m) => m.ChecksView),
);
const ObjectPane = dynamic(() =>
  import("@/components/object/object-pane").then((m) => m.ObjectPane),
);
const TechniquePane = dynamic(() =>
  import("@/components/coverage/technique-pane").then((m) => m.TechniquePane),
);
const SourcePane = dynamic(() =>
  import("@/components/telemetry/source-pane").then((m) => m.SourcePane),
);
const Palette = dynamic(() =>
  import("@/components/shell/palette").then((m) => m.Palette),
);

function ViewOf({ view }: { view: View }) {
  switch (view.page) {
    case "library":
      return <LibraryView view={view} />;
    case "coverage":
      return <CoverageView view={view} />;
    case "telemetry":
      return <TelemetryView />;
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
  }
}

function openKey(open: Open | null): string {
  if (!open) return "";
  return `${open.kind}:${open.kind === "source" ? open.key : open.id}`;
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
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
  const actions = useExplorerActions();
  const store = useExplorerStore();
  const viewRef = useRef<HTMLElement>(null);
  const { view, open } = route;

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

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        actions.setOverlay(
          store.get().overlay === "palette" ? null : "palette",
        );
        return;
      }
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        store.get().overlay ||
        isTyping(event.target)
      ) {
        return;
      }
      const { route: now, sequence } = store.get();
      switch (event.key) {
        case "/": {
          // The view's own search box, or the palette where there is none.
          const box = document.querySelector<HTMLInputElement>("[data-search]");
          if (box) box.focus();
          else actions.setOverlay("palette");
          break;
        }
        case "Escape":
          if (!now.open) return;
          actions.navigate({ open: null });
          break;
        case "j":
        case "k": {
          const at =
            now.open?.kind === "object" ? sequence.indexOf(now.open.id) : -1;
          const id = sequence[event.key === "j" ? at + 1 : at - 1];
          if (!id) return;
          actions.openObject(id, { replace: at >= 0 });
          break;
        }
        case "f":
          if (now.open?.kind !== "object") return;
          actions.navigate({
            open: {
              ...now.open,
              tab: now.open.tab === "file" ? "read" : "file",
              line: null,
            },
          });
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, store]);

  return (
    <div className="app">
      <a className="skip" href="#view">
        Skip to the content
      </a>
      <Header />
      <div className="window" data-open={open ? "" : undefined}>
        <main className="view" id="view" ref={viewRef} tabIndex={-1}>
          <PageBoundary resetKey={view.page}>
            <ViewOf view={view} />
          </PageBoundary>
        </main>
        {open ? (
          <aside className="pane" aria-label="Details">
            <PageBoundary resetKey={openKey(open)}>
              <PaneOf open={open} />
            </PageBoundary>
          </aside>
        ) : null}
      </div>
      {overlay === "palette" ? <Palette /> : null}
      {overlay === "menu" ? <Menu /> : null}
      <Toast />
    </div>
  );
}
