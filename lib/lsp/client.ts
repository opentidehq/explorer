/**
 * A small client for the opentide language server running in a worker: JSON-RPC over
 * `postMessage`, one message per post as JSON text. It opens documents, collects the
 * diagnostics the server publishes, and asks for semantic tokens and hovers, caching what a
 * document's text has already been answered with.
 *
 * The server handles one message at a time, in order, and publishes a document's
 * diagnostics while it handles `didOpen`/`didChange`: so by the time the semantic tokens
 * requested next come back, that text's diagnostics have arrived.
 */
import {
  decodeSemanticTokens,
  hoverMarkdown,
  type Analysis,
  type Diagnostic,
  type Position,
} from "./protocol";

/** The worker, or anything that speaks like it (tests use a fake). */
export interface LspPort {
  postMessage(message: string): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  terminate?(): void;
}

/** An object the server knows by its metadata, so references to it resolve and hover names it. */
export interface WorkspaceObject {
  uuid: string;
  schema: string;
  name?: string;
}

export interface LspClientOptions {
  objects?: WorkspaceObject[];
  /**
   * How long the worker may stay silent while a request waits. It handles one message at a
   * time, so a longer silence means it is stuck in one, and the client gives it up.
   */
  timeoutMs?: number;
}

/** The error a worker posts when its module cannot load or the server panics. */
export const WORKER_ERROR = "opentide/workerError";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | undefined;
}

interface OpenDocument {
  version: number;
  /** The text the server has; null when an analysis failed, so the next one sends it again. */
  text: string | null;
  analysis: Promise<Analysis>;
  /** Opened by a pass over many documents (the corpus check), which closes it after. */
  transient: boolean;
}

/**
 * Documents a reader opened that the server keeps, for hovers and a quick way back. Each one
 * holds its text, tree and findings in the worker, so the least recent is closed past this.
 */
const MAX_READER_DOCUMENTS = 32;

export class LspClient {
  private readonly port: LspPort;
  private readonly timeoutMs: number;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly documents = new Map<string, OpenDocument>();
  private readonly diagnostics = new Map<string, Diagnostic[]>();
  private failure: Error | null = null;
  /** When the worker last posted anything. */
  private lastHeard = 0;
  /** Resolves with the semantic token legend once `initialize` is answered. */
  readonly ready: Promise<readonly string[]>;
  /** The engine version the server reports, once ready. */
  engine: string | null = null;

  constructor(port: LspPort, options: LspClientOptions = {}) {
    this.port = port;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    port.onmessage = (event) => this.receive(event.data);
    // The worker downloads and compiles the module before it answers: a slow connection
    // takes as long as it takes, so `initialize` has no timeout.
    this.ready = this.request(
      "initialize",
      {
        processId: null,
        rootUri: null,
        clientInfo: { name: "opentide-explorer" },
        capabilities: {
          general: { positionEncodings: ["utf-16"] },
          textDocument: {
            hover: { contentFormat: ["markdown", "plaintext"] },
            publishDiagnostics: {},
            semanticTokens: {
              requests: { full: true },
              tokenTypes: [],
              tokenModifiers: [],
              formats: ["relative"],
            },
          },
        },
        initializationOptions: {
          workspace: { objects: options.objects ?? [] },
        },
      },
      null,
    ).then((result) => {
      const capabilities = (
        result as { capabilities?: Record<string, unknown> }
      )?.capabilities;
      const provider = capabilities?.["semanticTokensProvider"] as
        | { legend?: { tokenTypes?: string[] } }
        | undefined;
      const experimental = capabilities?.["experimental"] as
        | { opentide?: { engine?: string } }
        | undefined;
      this.engine = experimental?.opentide?.engine ?? null;
      this.notify("initialized", {});
      return provider?.legend?.tokenTypes ?? [];
    });
    // A caller that does not wait for it must not make its failure an unhandled rejection.
    this.ready.catch(() => {});
  }

  /** Whether the worker has failed: every call then rejects. */
  get failed(): Error | null {
    return this.failure;
  }

  /**
   * Open `uri` with `text` (or change it to `text`) and return its tokens and diagnostics.
   * The same text is answered from the cache. A `transient` document is one a pass over many
   * documents opens and `release`s once read; any other call on it makes it the reader's.
   */
  analyse(
    uri: string,
    languageId: string,
    text: string,
    options: { transient?: boolean } = {},
  ): Promise<Analysis> {
    const transient = Boolean(options.transient);
    const known = this.documents.get(uri);
    if (known) {
      known.transient &&= transient;
      // Most recent last: the first is the one to close when there are too many.
      this.documents.delete(uri);
      this.documents.set(uri, known);
      if (known.text === text) return known.analysis;
    }
    const version = (known?.version ?? 0) + 1;
    const analysis = this.ready.then(async (legend) => {
      if (known) {
        this.notify("textDocument/didChange", {
          textDocument: { uri, version },
          contentChanges: [{ text }],
        });
      } else {
        this.notify("textDocument/didOpen", {
          textDocument: { uri, languageId, version, text },
        });
      }
      const result = (await this.request("textDocument/semanticTokens/full", {
        textDocument: { uri },
      })) as { data?: number[] } | null;
      return {
        tokens: decodeSemanticTokens(result?.data ?? [], legend),
        diagnostics: this.diagnostics.get(uri) ?? [],
      };
    });
    const document = known ?? { version, text, analysis, transient };
    Object.assign(document, { version, text, analysis });
    this.documents.set(uri, document);
    // A failed analysis is not cached: the next call sends the text again, as a change,
    // since the server keeps the document open.
    analysis.catch(() => {
      if (document.analysis === analysis) document.text = null;
    });
    this.closeLeastRecent();
    return analysis;
  }

  private closeLeastRecent(): void {
    const opened = [...this.documents].filter(([, doc]) => !doc.transient);
    for (const [uri] of opened.slice(0, -MAX_READER_DOCUMENTS)) this.close(uri);
  }

  /** Hover at `position` in an open document, as markdown. */
  async hover(uri: string, position: Position): Promise<string | null> {
    await this.ready;
    const result = await this.request("textDocument/hover", {
      textDocument: { uri },
      position,
    });
    return hoverMarkdown(result);
  }

  /** Close `uri` if only a transient pass has used it; a document the reader opened stays. */
  release(uri: string): void {
    if (this.documents.get(uri)?.transient) this.close(uri);
  }

  /** Close a document, so the server forgets it. */
  close(uri: string): void {
    if (!this.documents.delete(uri)) return;
    // After its `didOpen`, which waits for the server too.
    this.ready.then(
      () => {
        this.notify("textDocument/didClose", { textDocument: { uri } });
        if (!this.documents.has(uri)) this.diagnostics.delete(uri);
      },
      () => {},
    );
  }

  /** Stop the worker; every pending request rejects. */
  dispose(): void {
    this.fail(new Error("the language server was stopped"));
  }

  private send(message: Record<string, unknown>): void {
    if (this.failure) return;
    this.port.postMessage(JSON.stringify({ jsonrpc: "2.0", ...message }));
  }

  private notify(method: string, params: unknown): void {
    this.send({ method, params });
  }

  private request(
    method: string,
    params: unknown,
    timeoutMs: number | null = this.timeoutMs,
  ): Promise<unknown> {
    if (this.failure) return Promise.reject(this.failure);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const request: Pending = { resolve, reject, timer: undefined };
      if (timeoutMs !== null) {
        // Requests queue in the worker, so one is late only when nothing at all has come.
        const wait = (ms: number) => {
          request.timer = setTimeout(() => {
            const left = this.lastHeard + timeoutMs - Date.now();
            if (left > 0) wait(left);
            else this.fail(new Error(`${method} timed out`));
          }, ms);
        };
        wait(timeoutMs);
      }
      this.pending.set(id, request);
      this.send({ id, method, params });
    });
  }

  /** Give the worker up. Its module and memory go with it: nothing will use them again. */
  private fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    this.port.terminate?.();
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
    this.documents.clear();
    this.diagnostics.clear();
  }

  private receive(data: unknown): void {
    this.lastHeard = Date.now();
    if (data && typeof data === "object" && WORKER_ERROR in data) {
      const reason = (data as Record<string, unknown>)[WORKER_ERROR];
      this.fail(new Error(`the language server failed: ${String(reason)}`));
      return;
    }
    if (typeof data !== "string") return;
    let message: {
      id?: number | string | null;
      method?: string;
      params?: unknown;
      result?: unknown;
      error?: { message?: string };
    };
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message.method !== undefined) {
      if (message.id !== undefined && message.id !== null) {
        // A request from the server (`client/registerCapability`, a refresh): acknowledge it.
        // `workspace/configuration` wants one value per item: none is set here.
        const items = (message.params as { items?: unknown[] } | undefined)
          ?.items;
        this.send({
          id: message.id,
          result:
            message.method === "workspace/configuration"
              ? (items ?? []).map(() => null)
              : null,
        });
        return;
      }
      if (message.method === "textDocument/publishDiagnostics") {
        const params = message.params as
          | { uri?: string; diagnostics?: Diagnostic[] }
          | undefined;
        if (params?.uri)
          this.diagnostics.set(params.uri, params.diagnostics ?? []);
      }
      return;
    }
    if (typeof message.id !== "number") return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) {
      pending.reject(
        new Error(message.error.message ?? "language server error"),
      );
    } else {
      pending.resolve(message.result ?? null);
    }
  }
}
