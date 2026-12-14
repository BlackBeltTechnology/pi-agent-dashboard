/**
 * Native (Electron main) approval of pipeline-trust requests (design D5).
 *
 * Inside the desktop app only this path approves: the server this app LAUNCHED lists pending
 * requests on `GET /api/pipeline-trust/native/pending` (loopback + `X-Pi-Local-Proof`); main shows a
 * message box parented to the main window, and on **Trust** re-reads the request, writes trust with
 * the vendored trust-store writer, then posts `native-result`. The renderer is never involved: no IPC
 * channel reads, answers or records anything here, and the optional "Show all" window is a read-only
 * `file:` page with no preload.
 *
 * - Runs only for a launched server (`launched: true`); an attached server keeps the web dialog.
 * - Polls every 2 s; at most one approval per request id, one box at a time.
 * - ONE 120 s `AbortSignal` covers a whole approval (box + Show all). Deny, Escape and timeout post `denied`.
 * - A stale request (gone, or hash / lines changed on re-read) writes nothing and posts no `trusted`.
 * - Server unreachable / malformed answer → no dialog, retried next poll, never throws.
 * Everything effectful (dialog, window class, fetch, timers, trust writer, window getter) is injected.
 * See change: dashboard-grant-pipeline-trust (D5, D9).
 */
import { pathToFileURL } from "node:url";

/** One request as listed by `native/pending`. Times are opaque here (the server owns expiry). */
export interface PendingTrustRequest {
  id: string;
  projectRoot: string;
  mainRoot: string;
  commandsHash: string;
  lines: string[];
  createdAt: number | string;
  expiresAt: number | string;
}

export type NativeResult = "trusted" | "denied";

/** Anything the message box can be parented to (a real `BrowserWindow` satisfies it). */
export interface ParentWindow {
  isDestroyed(): boolean;
}

export interface NativeBoxOptions {
  type: "warning";
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: true;
  signal: AbortSignal;
}

/** `webPreferences` of the Show all window: no preload, no node, isolated + sandboxed. */
export interface ViewerWindowOptions<W> {
  title: string;
  width: number;
  height: number;
  parent?: W;
  show: boolean;
  webPreferences: { nodeIntegration: false; contextIsolation: true; sandbox: true };
}

export interface ViewerWindow {
  loadURL(url: string): Promise<void>;
  on(event: "closed", listener: () => void): unknown;
  close(): void;
  isDestroyed(): boolean;
  webContents: {
    setWindowOpenHandler(handler: () => { action: "deny" }): void;
    on(event: "will-navigate", listener: (event: { preventDefault(): void }) => void): unknown;
  };
}

export interface PipelineTrustTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PipelineTrustDeps<W extends ParentWindow> {
  /** True only when this app launched the server. Attach mode → nothing starts. */
  launched: boolean;
  /** Address-literal base URL of the launched server (`localApiBase`). Read per request. */
  getBaseUrl: () => string;
  /** `X-Pi-Local-Proof` headers for one request (`localProofHeaders`). */
  proofHeaders: (method: string, url: string) => Record<string, string>;
  fetch: typeof fetch;
  /** The shown (or re-created) main window to parent the box to; null → retry on the next poll. */
  getParentWindow: () => W | null | Promise<W | null>;
  dialog: { showMessageBox(parent: W, options: NativeBoxOptions): Promise<{ response: number }> };
  createViewerWindow: (options: ViewerWindowOptions<W>) => ViewerWindow;
  /** Absolute path of the bundled `pipeline-trust-lines.html`. */
  viewerPagePath: () => string;
  /** The vendored trust-store writer. */
  recordTrust: (mainRoot: string, commandsHash: string) => Promise<void>;
  timers?: PipelineTrustTimers;
  log?: (message: string) => void;
}

export interface PipelineTrustHandle {
  /** One poll. Never rejects; resolves once any approval it started has been handed off. */
  pollOnce(): Promise<void>;
  /** Stop polling and close any open box / Show all window without posting a result. */
  stop(): void;
}

export const POLL_INTERVAL_MS = 2_000;
export const APPROVAL_TIMEOUT_MS = 120_000;
export const BOX_LINE_COUNT = 8;
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_BOX_LINE_CHARS = 240;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const BTN_DENY = 0;
const BTN_SHOW_ALL = 1;
const BTN_TRUST = 2;

const defaultTimers: PipelineTrustTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

/** One list entry, or null when any field is malformed. */
function parseRequest(r: unknown): PendingTrustRequest | null {
  if (!isRecord(r)) return null;
  const { id, projectRoot, mainRoot, commandsHash, lines, createdAt, expiresAt } = r;
  if (typeof id !== "string" || !REQUEST_ID_RE.test(id)) return null;
  if (!isText(projectRoot, 4096) || !isText(mainRoot, 4096) || !isText(commandsHash, 128)) return null;
  if (!Array.isArray(lines) || !lines.every((l): l is string => typeof l === "string")) return null;
  const time = (v: unknown): number | string => (typeof v === "number" || typeof v === "string" ? v : "");
  return { id, projectRoot, mainRoot, commandsHash, lines, createdAt: time(createdAt), expiresAt: time(expiresAt) };
}

/** Valid requests of a `native/pending` body; malformed entries are dropped, a malformed body is `null`. */
export function parsePendingBody(body: unknown): PendingTrustRequest[] | null {
  if (!isRecord(body) || !Array.isArray(body.requests)) return null;
  return (body.requests as unknown[]).map(parseRequest).filter((r): r is PendingTrustRequest => r !== null);
}

/** Control / bidi-override characters shown as `?` so a value cannot fake extra lines or reorder text. */
function printable(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "?");
}

function boxLine(s: string): string {
  const p = printable(s);
  return p.length > MAX_BOX_LINE_CHARS ? `${p.slice(0, MAX_BOX_LINE_CHARS)}… (${p.length - MAX_BOX_LINE_CHARS} more chars)` : p;
}

/** The message box: project, full hash, first 8 lines, "…and N more"; Deny is default AND cancel. */
export function buildBoxOptions(req: PendingTrustRequest, signal: AbortSignal): NativeBoxOptions {
  const shown = req.lines.slice(0, BOX_LINE_COUNT).map((l) => `  ${boxLine(l)}`);
  const more = req.lines.length - BOX_LINE_COUNT;
  return {
    type: "warning",
    title: "Trust pipeline config",
    message: "Trust this project's pipeline commands?",
    detail: [
      `Project: ${printable(req.projectRoot)}`,
      `commandsHash: ${printable(req.commandsHash)}`,
      "",
      "Trusting lets the pipeline run these commands and use these values on this machine:",
      ...shown,
      ...(more > 0 ? [`  …and ${more} more`] : []),
    ].join("\n"),
    buttons: ["Deny", "Show all", "Trust"],
    defaultId: BTN_DENY,
    cancelId: BTN_DENY,
    noLink: true,
    signal,
  };
}

/** `file:` URL of the bundled page; the data rides in the query and is rendered with `textContent` only. */
export function buildViewerUrl(pagePath: string, req: PendingTrustRequest): string {
  const url = pathToFileURL(pagePath);
  url.search = new URLSearchParams({
    data: JSON.stringify({ project: req.projectRoot, commandsHash: req.commandsHash, lines: req.lines }),
  }).toString();
  return url.href;
}

const sameLines = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((l, i) => l === b[i]);

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The three server calls, each failing soft (`null` / logged), never throwing. */
function serverApi<W extends ParentWindow>(deps: PipelineTrustDeps<W>, log: (m: string) => void) {
  async function call(method: "GET" | "POST", pathname: string, body?: unknown): Promise<Response> {
    const url = `${deps.getBaseUrl()}${pathname}`;
    const headers: Record<string, string> = { ...deps.proofHeaders(method, url) };
    if (body !== undefined) headers["content-type"] = "application/json";
    return deps.fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }

  /** The server's current pending list, or null when unreachable / refused / malformed. */
  async function fetchPending(): Promise<PendingTrustRequest[] | null> {
    try {
      const res = await call("GET", "/api/pipeline-trust/native/pending");
      return res.ok ? parsePendingBody(await res.json()) : null;
    } catch {
      return null;
    }
  }

  async function postResult(id: string, result: NativeResult): Promise<void> {
    try {
      const res = await call("POST", `/api/pipeline-trust/requests/${encodeURIComponent(id)}/native-result`, { result });
      if (!res.ok) log(`[pipeline-trust] native-result ${result} for ${id} refused: HTTP ${res.status}`);
    } catch (e) {
      log(`[pipeline-trust] native-result ${result} for ${id} failed: ${errText(e)}`);
    }
  }

  /** The request as the server lists it now, only when project, hash and lines are unchanged. */
  async function stillPending(req: PendingTrustRequest): Promise<PendingTrustRequest | null> {
    const cur = (await fetchPending())?.find((r) => r.id === req.id);
    if (!cur) return null;
    return cur.commandsHash === req.commandsHash && cur.mainRoot === req.mainRoot && sameLines(cur.lines, req.lines) ? cur : null;
  }

  return { fetchPending, postResult, stillPending };
}

type ServerApi = ReturnType<typeof serverApi>;

/** Show all: resolves when the window closes (user, load failure) or the approval signal aborts. */
function showAll<W extends ParentWindow>(
  deps: PipelineTrustDeps<W>,
  log: (m: string) => void,
  req: PendingTrustRequest,
  parent: W,
  signal: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve) => {
    let win: ViewerWindow;
    try {
      win = deps.createViewerWindow({
        title: "Pipeline config — all trusted values",
        width: 760,
        height: 560,
        parent,
        show: true,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
      });
    } catch (e) {
      log(`[pipeline-trust] Show all window failed: ${errText(e)}`);
      resolve();
      return;
    }
    const finish = (): void => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    };
    const closeWindow = (): void => {
      if (!win.isDestroyed()) win.close();
    };
    const onAbort = (): void => {
      closeWindow();
      finish();
    };
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());
    win.on("closed", finish);
    signal.addEventListener("abort", onAbort, { once: true });
    win.loadURL(buildViewerUrl(deps.viewerPagePath(), req)).catch((e: unknown) => {
      log(`[pipeline-trust] Show all page failed: ${errText(e)}`);
      closeWindow();
      finish();
    });
  });
}

/**
 * The box loop: box → (Show all → box)* → a choice. `null` = no window to parent to and nothing was
 * shown yet (offer again later); otherwise `trust` only when Trust was pressed before the deadline.
 */
async function askUser<W extends ParentWindow>(
  deps: PipelineTrustDeps<W>,
  log: (m: string) => void,
  req: PendingTrustRequest,
  signal: AbortSignal,
): Promise<"trust" | "deny" | null> {
  let offeredBox = false;
  while (!signal.aborted) {
    const parent = await deps.getParentWindow();
    if (!parent || parent.isDestroyed()) return offeredBox ? "deny" : null; // vanished after Show all = Deny
    offeredBox = true;
    const { response } = await deps.dialog.showMessageBox(parent, buildBoxOptions(req, signal));
    if (signal.aborted) break;
    if (response === BTN_SHOW_ALL) {
      await showAll(deps, log, req, parent, signal);
      continue;
    }
    return response === BTN_TRUST ? "trust" : "deny";
  }
  return "deny";
}

/** One whole approval under ONE 120 s signal. Resolves false when nothing could be shown. */
async function approve<W extends ParentWindow>(
  deps: PipelineTrustDeps<W>,
  api: ServerApi,
  log: (m: string) => void,
  timers: PipelineTrustTimers,
  req: PendingTrustRequest,
  ctl: AbortController,
  isStopped: () => boolean,
): Promise<boolean> {
  const timer = timers.setTimeout(() => ctl.abort(), APPROVAL_TIMEOUT_MS);
  try {
    const choice = await askUser(deps, log, req, ctl.signal);
    if (choice === null) return false;
    if (isStopped()) return true;
    if (choice === "deny") {
      await api.postResult(req.id, "denied");
      return true;
    }
    const fresh = await api.stillPending(req);
    if (!fresh) {
      log(`[pipeline-trust] request ${req.id} changed or ended before Trust; nothing recorded`);
      return true;
    }
    try {
      await deps.recordTrust(fresh.mainRoot, fresh.commandsHash);
    } catch (e) {
      log(`[pipeline-trust] recording trust failed: ${errText(e)}`);
      await api.postResult(req.id, "denied");
      return true;
    }
    await api.postResult(req.id, "trusted");
    return true;
  } finally {
    timers.clearTimeout(timer);
    ctl.abort();
  }
}

/** Start the native approval loop. Attach mode (`launched: false`) returns an inert handle. */
export function startPipelineTrustMain<W extends ParentWindow>(deps: PipelineTrustDeps<W>): PipelineTrustHandle {
  const log = deps.log ?? (() => undefined);
  const timers = deps.timers ?? defaultTimers;
  if (!deps.launched) return { pollOnce: async () => undefined, stop: () => undefined };

  const api = serverApi(deps, log);
  let stopped = false;
  let pollTimer: unknown;
  /** The one approval in progress (one box at a time). */
  let active: { id: string; abort: () => void } | null = null;
  /** Ids already offered; pruned when the server stops listing them. */
  const offered = new Set<string>();

  function startApproval(req: PendingTrustRequest): void {
    const ctl = new AbortController();
    active = { id: req.id, abort: () => ctl.abort() };
    offered.add(req.id);
    approve(deps, api, log, timers, req, ctl, () => stopped)
      .then((shown) => {
        if (!shown) offered.delete(req.id); // no window to parent to → offer again on a later poll
      })
      .catch((e: unknown) => log(`[pipeline-trust] approval ${req.id} failed: ${errText(e)}`))
      .finally(() => {
        active = null;
      });
  }

  async function pollOnce(): Promise<void> {
    if (stopped) return;
    const pending = await api.fetchPending();
    if (!pending || stopped) return; // unreachable → no dialog, retry next poll
    const listed = new Set(pending.map((r) => r.id));
    for (const id of offered) if (!listed.has(id) && active?.id !== id) offered.delete(id);
    if (active) return;
    const next = pending.find((r) => !offered.has(r.id));
    if (next) startApproval(next);
  }

  function schedule(): void {
    if (stopped) return;
    pollTimer = timers.setTimeout(() => {
      pollOnce()
        .catch((e: unknown) => log(`[pipeline-trust] poll failed: ${errText(e)}`))
        .finally(schedule);
    }, POLL_INTERVAL_MS);
  }
  schedule();

  return {
    pollOnce,
    stop(): void {
      stopped = true;
      if (pollTimer !== undefined) timers.clearTimeout(pollTimer);
      active?.abort();
    },
  };
}
