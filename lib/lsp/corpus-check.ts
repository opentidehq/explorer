/**
 * Every object of a corpus through the language server: opened in small batches, each
 * released once its findings are in (closed, unless the reader opened it meanwhile), so the
 * server's memory stays flat. Findings are kept by
 * object, with their field path, since the YAML the server reads is the explorer's own
 * re-serialisation, not the corpus file: its line numbers would point nowhere.
 */
import { asRecord, emptyIndex } from "@/lib/opentide/json";
import type { LspClient } from "./client";
import {
  readerDiagnostics,
  severityOf,
  type Diagnostic,
  type Severity,
} from "./protocol";

/** One object to check: its document. */
export interface CheckTarget {
  uuid: string;
  uri: string;
  /** Its YAML, written when its batch is checked: a whole corpus at once blocks the page. */
  text: () => string;
  /** Whether `uri` is the object's real file (a made-up one has no name to check). */
  knownPath: boolean;
}

/** A finding, as the corpus view shows it. */
export interface CorpusFinding {
  code: string;
  severity: Severity;
  message: string;
  /** Where in the object (`configurations.sentinel.query`), when the server says. */
  field: string | null;
}

/** What a run found, for one bundle. */
export interface CorpusResult {
  /** The bundle's `generatedAt`: a result is reused only for the bundle it was made from. */
  generatedAt: string;
  /** The engine that checked it. */
  engine: string | null;
  /** How many objects were checked. */
  checked: number;
  /** Objects the server did not answer for. */
  unchecked: string[];
  /** Findings by object; objects without findings are left out. */
  findings: Record<string, CorpusFinding[]>;
}

/** A finding's field path (`a.b[0].c`), when the server gives one. */
export function fieldPath(diagnostic: Diagnostic): string | null {
  const path = diagnostic.data?.field_path;
  if (!Array.isArray(path) || !path.length) return null;
  return path
    .map((part, i) =>
      typeof part === "number" ? `[${part}]` : i === 0 ? part : `.${part}`,
    )
    .join("");
}

export function corpusFinding(diagnostic: Diagnostic): CorpusFinding {
  return {
    code: String(diagnostic.code ?? "unknown"),
    severity: severityOf(diagnostic),
    message: diagnostic.message,
    field: fieldPath(diagnostic),
  };
}

/** Waits for the browser to be idle (or a tick, where there is no idle callback). */
export function idle(): Promise<void> {
  return new Promise((resolve) => {
    const scope = globalThis as typeof globalThis & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
    };
    if (typeof scope.requestIdleCallback === "function") {
      scope.requestIdleCallback(() => resolve(), { timeout: 500 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export class CheckCancelled extends Error {
  constructor() {
    super("the check was cancelled");
    this.name = "CheckCancelled";
  }
}

/**
 * Check `targets` in batches of `batchSize`, calling `onProgress` after each. Rejects with
 * `CheckCancelled` once `signal` aborts (after closing the batch in flight).
 */
export async function checkCorpus(
  lsp: Pick<LspClient, "analyse" | "release" | "engine" | "failed">,
  targets: CheckTarget[],
  options: {
    generatedAt: string;
    languageId: string;
    batchSize?: number;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    wait?: () => Promise<void>;
  },
): Promise<CorpusResult> {
  const batchSize = options.batchSize ?? 8;
  const wait = options.wait ?? idle;
  const findings = emptyIndex<CorpusFinding[]>();
  const unchecked: string[] = [];
  const cancelled = () => {
    if (options.signal?.aborted) throw new CheckCancelled();
  };
  let done = 0;
  options.onProgress?.(0, targets.length);
  for (let i = 0; i < targets.length; i += batchSize) {
    cancelled();
    await wait();
    cancelled();
    const batch = targets.slice(i, i + batchSize);
    try {
      // One object the server cannot answer (a timeout) is left unchecked; the run goes on.
      const settled = await Promise.allSettled(
        batch.map(async (target) =>
          lsp.analyse(target.uri, options.languageId, target.text(), {
            transient: true,
          }),
        ),
      );
      settled.forEach((outcome, k) => {
        const target = batch[k]!;
        if (outcome.status === "rejected") {
          unchecked.push(target.uuid);
          return;
        }
        const found = readerDiagnostics(
          outcome.value.diagnostics,
          target.knownPath,
        ).map(corpusFinding);
        if (found.length) findings[target.uuid] = found;
      });
    } finally {
      // A document the reader opened meanwhile (the inspector's) stays open.
      for (const target of batch) lsp.release(target.uri);
    }
    if (lsp.failed) throw lsp.failed;
    done += batch.length;
    options.onProgress?.(done, targets.length);
  }
  cancelled();
  return {
    generatedAt: options.generatedAt,
    engine: lsp.engine,
    checked: targets.length - unchecked.length,
    unchecked,
    findings,
  };
}

/** A code's findings across the corpus. */
export interface CodeSummary {
  code: string;
  severity: Severity;
  /** The objects with it, each with the fields it is on. */
  objects: Array<{ uuid: string; fields: string[]; message: string }>;
  count: number;
}

/** Findings grouped by code, most severe first, then the most frequent. */
export function summariseByCode(result: CorpusResult): CodeSummary[] {
  const codes = new Map<string, CodeSummary>();
  for (const [uuid, found] of Object.entries(result.findings)) {
    for (const finding of found) {
      let summary = codes.get(finding.code);
      if (!summary) {
        summary = {
          code: finding.code,
          severity: finding.severity,
          objects: [],
          count: 0,
        };
        codes.set(finding.code, summary);
      }
      summary.severity = Math.min(
        summary.severity,
        finding.severity,
      ) as Severity;
      summary.count++;
      // Objects come one after another, so this one is last if it is there at all.
      let object = summary.objects.at(-1);
      if (object?.uuid !== uuid) {
        object = { uuid, fields: [], message: finding.message };
        summary.objects.push(object);
      }
      if (finding.field && !object.fields.includes(finding.field)) {
        object.fields.push(finding.field);
      }
    }
  }
  return [...codes.values()].toSorted(
    (a, b) =>
      a.severity - b.severity ||
      b.count - a.count ||
      a.code.localeCompare(b.code),
  );
}

/** The objects with at least one finding of `severity` or worse. */
export function objectsAtLeast(
  result: CorpusResult,
  severity: Severity,
): string[] {
  return Object.entries(result.findings)
    .filter(([, found]) => found.some((f) => f.severity <= severity))
    .map(([uuid]) => uuid);
}

const STORAGE_KEY = "opentide.explorer.checks";

/** The stored result for the bundle made at `generatedAt`, or null. */
export function loadResult(
  generatedAt: string,
  storage: Pick<Storage, "getItem"> | null = safeStorage(),
): CorpusResult | null {
  try {
    // A bundle without a date cannot tell one build from another: nothing is reused.
    const raw = generatedAt ? storage?.getItem(STORAGE_KEY) : null;
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isResult(parsed) && parsed.generatedAt === generatedAt
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/** Whether stored JSON is a result: another version of the explorer may have written it. */
function isResult(value: unknown): value is CorpusResult {
  const result = asRecord(value);
  const findings = asRecord(result?.["findings"]);
  return (
    findings !== undefined &&
    typeof result!["checked"] === "number" &&
    Array.isArray(result!["unchecked"]) &&
    Object.values(findings).every(
      (found) =>
        Array.isArray(found) &&
        found.every((item) => {
          const finding = asRecord(item);
          return (
            typeof finding?.["code"] === "string" &&
            typeof finding["message"] === "string" &&
            [1, 2, 3, 4].includes(finding["severity"] as number)
          );
        }),
    )
  );
}

/** Keep `result` for a revisit; one corpus at a time. */
export function saveResult(
  result: CorpusResult,
  storage: Pick<Storage, "setItem" | "removeItem"> | null = safeStorage(),
): void {
  if (!result.generatedAt) return;
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(result));
  } catch {
    // Private mode or storage full: the next visit checks again, rather than show the run
    // before this one.
    try {
      storage?.removeItem(STORAGE_KEY);
    } catch {
      // Storage is off altogether.
    }
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
