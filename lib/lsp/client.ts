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
  /** How long a request may wait before it fails; the worker may be stuck. */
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

export class LspClient {
  private readonly port: LspPort;
  private readonly timeoutMs: number;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly documents = new Map<string, OpenDocument>();
  private readonly diagnostics = new Map<string, Diagnostic[]>();
  private failure: Error | null = null;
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
    const open = this.documents.get(uri);
    const transient =
      (open ? open.transient : true) && Boolean(options.transient);
    if (open) open.transient = transient;
    if (open && open.text === text) return open.analysis;
    const version = (open?.version ?? 0) + 1;
    const analysis = this.ready.then(async (legend) => {
      if (open) {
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
    this.documents.set(uri, { version, text, analysis, transient });
    // A failed analysis is not cached: the next call tries again.
    // The server keeps the document open: the next call sends its text as a change.
    analysis.catch(() => {
      if (this.documents.get(uri)?.analysis === analysis) {
        this.documents.set(uri, {
          version,
          text: null,
          analysis,
          transient: this.documents.get(uri)?.transient ?? transient,
        });
      }
    });
    return analysis;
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
    this.diagnostics.delete(uri);
    this.notify("textDocument/didClose", { textDocument: { uri } });
  }

  /** Stop the worker; every pending request rejects. */
  dispose(): void {
    this.fail(new Error("the language server was stopped"));
    this.port.terminate?.();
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
      const timer =
        timeoutMs === null
          ? undefined
          : setTimeout(() => {
              this.pending.delete(id);
              reject(new Error(`${method} timed out`));
            }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ id, method, params });
    });
  }

  private fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
    this.documents.clear();
  }

  private receive(data: unknown): void {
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
