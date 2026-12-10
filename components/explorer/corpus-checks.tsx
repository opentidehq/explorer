"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  useCatalog,
  useExplorer,
  useExplorerActions,
} from "@/components/explorer/explorer-state";
import { SectionLabel } from "@/components/ui/tide";
import { languageServer } from "@/lib/lsp/browser";
import {
  CheckCancelled,
  checkCorpus,
  loadResult,
  objectsAtLeast,
  saveResult,
  summariseByCode,
  type CodeSummary,
  type CorpusResult,
} from "@/lib/lsp/corpus-check";
import { SEVERITY_LABEL, type Severity } from "@/lib/lsp/protocol";
import { OBJECT_LANGUAGE } from "@/lib/lsp/uri";
import { uuidClauses, withReach, withUuids } from "@/lib/search/filters";
import { cn } from "@/lib/utils";

type RunState =
  | { kind: "idle" }
  | { kind: "running"; done: number; total: number }
  | { kind: "unavailable" }
  | { kind: "failed"; message: string };

const SEVERITY_DOT: Record<Severity, string> = {
  1: "bg-[#ff6b6b]",
  2: "bg-[#f2a65a]",
  3: "bg-accent",
  4: "bg-subtle",
};

/** More objects than this would make a search (and its address) too long to share. */
export const MAX_NARROW = 100;

/** Whether the search is exactly this set of objects. */
function sameSet(query: string, uuids: readonly string[]): boolean {
  const current = uuidClauses(query);
  if (current.length !== uuids.length) return false;
  const wanted = new Set(uuids);
  return current.every((uuid) => wanted.has(uuid));
}

/**
 * The rail's corpus check: every object through the opentide language server, as `opentide
 * validate` checks a repository, with the findings by code. A code narrows the graph and the
 * catalogue to the objects with it; an object opens on its checks.
 */
export function CorpusChecks({ n }: { n: number }) {
  const catalog = useCatalog();
  const actions = useExplorerActions();
  const query = useExplorer((s) => s.query);
  const { bundle } = catalog;
  const generatedAt = bundle.generatedAt ?? "";
  const ids = useId();
  const [result, setResult] = useState<CorpusResult | null>(null);
  const [run, setRun] = useState<RunState>({ kind: "idle" });
  const [openCode, setOpenCode] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  // The search before a code narrowed it, to put back when the narrowing is turned off.
  const before = useRef<string | null>(null);

  // A stored result for this bundle comes back on a revisit; the storage is read after
  // hydration, so the server's render and the first client render agree.
  useEffect(() => {
    const stored = loadResult(generatedAt);
    // oxlint-disable-next-line react/set-state-in-effect -- reads storage once, after hydration
    if (stored) setResult(stored);
    return () => controller.current?.abort();
  }, [generatedAt]);

  const codes = useMemo(
    () => (result ? summariseByCode(result) : []),
    [result],
  );
  const failing = useMemo(
    () => (result ? objectsAtLeast(result, 1) : []),
    [result],
  );
  const flagged = result ? Object.keys(result.findings).length : 0;

  async function start() {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    // A run that was replaced or cancelled leaves the state to the one after it.
    const current = () => controller.current === abort && !abort.signal.aborted;
    setRun({ kind: "running", done: 0, total: 0 });
    try {
      const lsp = await languageServer(bundle.summaries);
      if (!current()) return;
      if (!lsp) {
        setRun({ kind: "unavailable" });
        return;
      }
      await lsp.ready;
      const { corpusTargets } = await import("@/lib/lsp/object-document");
      if (!current()) return;
      const targets = corpusTargets(
        bundle.summaries,
        bundle.flatIndex,
        (id) => catalog.summaries.get(id)?.type === "objective",
      );
      const checked = await checkCorpus(lsp, targets, {
        generatedAt,
        languageId: OBJECT_LANGUAGE,
        signal: abort.signal,
        onProgress: (done, total) => {
          if (current()) setRun({ kind: "running", done, total });
        },
      });
      if (!current()) return;
      saveResult(checked);
      setResult(checked);
      setOpenCode(null);
      setRun({ kind: "idle" });
    } catch (error) {
      if (controller.current !== abort) return;
      setRun(
        error instanceof CheckCancelled
          ? { kind: "idle" }
          : {
              kind: "failed",
              message: error instanceof Error ? error.message : String(error),
            },
      );
    } finally {
      if (controller.current === abort) controller.current = null;
    }
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setRun({ kind: "idle" });
  }

  function narrow(uuids: readonly string[]) {
    if (sameSet(query, uuids)) {
      actions.setQuery(before.current ?? withUuids(query, []));
      before.current = null;
      return;
    }
    // Moving from one code to another keeps the search from before the first.
    const base = before.current ?? query;
    before.current = base;
    // Matches only: the default reach would add each object's neighbours.
    actions.setQuery(withReach(withUuids(base, uuids), "match-only"));
  }

  const running = run.kind === "running" ? run : null;
  const status = running
    ? running.total
      ? `Checking ${running.done} of ${running.total} objects.`
      : "Starting the language server."
    : run.kind === "unavailable"
      ? "This build of the explorer has no language server."
      : run.kind === "failed"
        ? `The check stopped: ${run.message}`
        : result
          ? [
              flagged
                ? `${flagged} of ${result.checked} objects have findings.`
                : `No findings in ${result.checked} objects.`,
              result.unchecked.length
                ? `${result.unchecked.length} could not be checked.`
                : "",
            ]
              .filter(Boolean)
              .join(" ")
          : null;

  return (
    <section aria-labelledby="rail-checks">
      <SectionLabel
        n={n}
        aside={
          running
            ? running.total
              ? `${running.done}/${running.total}`
              : "starting"
            : result
              ? `${result.checked} checked`
              : null
        }
      >
        <span id="rail-checks">checks</span>
      </SectionLabel>

      <div className="mt-3 space-y-3">
        {!result && !running ? (
          <p className="text-xs text-subtle">
            Check every object with the opentide language server: schemas,
            references and queries, as <code>opentide validate</code> checks a
            repository.
          </p>
        ) : null}

        {running ? (
          <div
            role="progressbar"
            aria-label="Checking the corpus"
            aria-valuemin={0}
            aria-valuemax={running.total || 1}
            aria-valuenow={running.done}
            className="h-1 overflow-hidden rounded-full bg-ink/6"
          >
            <span
              className="block h-full rounded-full bg-accent transition-[width] duration-300"
              style={{
                width: `${running.total ? (running.done / running.total) * 100 : 2}%`,
              }}
            />
          </div>
        ) : null}

        <p aria-live="polite" className="text-xs text-subtle empty:hidden">
          {status}
        </p>

        {result && !running ? (
          <>
            {failing.length ? (
              <CountRow
                label="objects with errors"
                severity={1}
                count={failing.length}
                on={sameSet(query, failing)}
                onClick={() => narrow(failing)}
              />
            ) : null}
            {codes.length ? (
              <ul className="space-y-1" aria-label="Findings by code">
                {codes.map((code, i) => (
                  <CodeRow
                    key={code.code}
                    id={`${ids}-${i}`}
                    code={code}
                    open={openCode === code.code}
                    on={sameSet(
                      query,
                      code.objects.map((o) => o.uuid),
                    )}
                    onToggle={() =>
                      setOpenCode((current) =>
                        current === code.code ? null : code.code,
                      )
                    }
                    onNarrow={() => narrow(code.objects.map((o) => o.uuid))}
                    onSelect={(uuid) => actions.select(uuid, { tab: "checks" })}
                    name={(uuid) => catalog.summaries.get(uuid)?.name ?? uuid}
                  />
                ))}
              </ul>
            ) : null}
          </>
        ) : null}

        <p className="flex items-center gap-2 font-mono text-[11px] text-subtle">
          {result?.engine && !running ? (
            <span>engine {result.engine}</span>
          ) : null}
          <RunButton onClick={running ? cancel : start} quiet={Boolean(result)}>
            {running ? "Cancel" : result ? "Check again" : "Check the corpus"}
          </RunButton>
        </p>
      </div>
    </section>
  );
}

function RunButton({
  onClick,
  children,
  quiet = false,
}: {
  onClick: () => void;
  children: React.ReactNode;
  quiet?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "font-mono text-[11px] transition-colors",
        quiet
          ? "ml-auto text-subtle hover:text-ink"
          : "rounded-full border border-line px-2.5 py-1 text-ink hover:border-accent/45",
      )}
    >
      {children}
    </button>
  );
}

function CountRow({
  label,
  severity,
  count,
  on,
  onClick,
}: {
  label: string;
  severity: Severity;
  count: number;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={count > MAX_NARROW}
      title={
        count > MAX_NARROW
          ? `Too many objects to search for (${count})`
          : "Show only these objects"
      }
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left font-mono text-[11px] transition-colors disabled:cursor-default disabled:opacity-60",
        on ? "bg-accent/8 text-ink" : "text-muted hover:bg-hover",
      )}
    >
      <span
        aria-hidden
        className={cn("size-1.5 shrink-0 rounded-full", SEVERITY_DOT[severity])}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="tabular-nums text-subtle">{count}</span>
    </button>
  );
}

function CodeRow({
  id,
  code,
  open,
  on,
  onToggle,
  onNarrow,
  onSelect,
  name,
}: {
  id: string;
  code: CodeSummary;
  open: boolean;
  on: boolean;
  onToggle: () => void;
  onNarrow: () => void;
  onSelect: (uuid: string) => void;
  name: (uuid: string) => string;
}) {
  const objects = code.objects.length;
  return (
    <li>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left font-mono text-[11px] text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              SEVERITY_DOT[code.severity],
            )}
          />
          <span className="sr-only">{SEVERITY_LABEL[code.severity]}: </span>
          <span className="min-w-0 flex-1 truncate">{code.code}</span>
          <span className="tabular-nums text-subtle">
            {objects} {objects === 1 ? "object" : "objects"}
          </span>
        </button>
        <button
          type="button"
          aria-pressed={on}
          onClick={onNarrow}
          disabled={objects > MAX_NARROW}
          aria-label={`Show only the objects with ${code.code}`}
          title={
            objects > MAX_NARROW
              ? `Too many objects to search for (${objects}): open the code to browse them`
              : "Show only these objects"
          }
          className={cn(
            "rounded-full border px-1.5 font-mono text-[10px] leading-4 transition-colors disabled:cursor-default disabled:opacity-50",
            on
              ? "border-transparent bg-accent text-accent-fg"
              : "border-line text-subtle hover:text-ink",
          )}
        >
          show
        </button>
      </div>
      {open ? (
        <ul
          id={id}
          className="mt-1 mb-2 ml-5 space-y-0.5 border-l border-line pl-2"
        >
          {code.objects.map((object) => (
            <li key={object.uuid}>
              <button
                type="button"
                onClick={() => onSelect(object.uuid)}
                title={object.message}
                className="block w-full truncate rounded px-1 py-0.5 text-left text-xs text-muted transition-colors hover:bg-hover hover:text-ink"
              >
                {name(object.uuid)}
                {object.fields.length ? (
                  <span className="ml-1.5 font-mono text-[10px] text-subtle">
                    {object.fields.join(", ")}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
