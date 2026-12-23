/**
 * The board's data, shared by the page and its top bar. Reads run one after another, so an older answer never lands on
 * a newer one; what is asked for meanwhile is collected into the next read. See change: add-ticket-boardui (design D3).
 */
import type { BoardResponse, ErrorResponse } from "../shared/types.js";
import { type Fetcher, getBoard } from "./api.js";

const RETRY_MS = 5_000;

export interface BoardState {
  board: BoardResponse | null;
  /** Why there is no board. */
  error: ErrorResponse | null;
}

/** Cards of a partial read over the board's own. */
function merge(board: BoardResponse, part: BoardResponse): BoardResponse {
  const gone = new Set([...(part.removedKeys ?? []), ...part.diagnostics.map((d) => d.key), ...part.cards.map((c) => c.key)]);
  return { ...board, cards: [...board.cards.filter((c) => !gone.has(c.key)), ...part.cards] };
}

/** Does a partial read change the list of unreadable tickets, which only the whole board has? */
function touchesDiagnostics(board: BoardResponse, part: BoardResponse): boolean {
  if (part.diagnostics.length > 0) return true;
  const listed = new Set(board.diagnostics.map((d) => d.key));
  const shown = new Set(board.cards.map((c) => c.key));
  const more = board.diagnosticsTotal > board.diagnostics.length;
  return part.cards.some((c) => listed.has(c.key) || (more && !shown.has(c.key))) || (part.removedKeys ?? []).some((key) => listed.has(key) || more);
}

export class BoardStore {
  state: BoardState = { board: null, error: null };
  private readonly fetcher: Fetcher;
  readonly cwd: string;
  private closed: boolean;
  private wanted: Set<string> | "*" = "*";
  private reading = false;
  private stopped = true;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(fetcher: Fetcher, cwd: string, closed: boolean) {
    this.fetcher = fetcher;
    this.cwd = cwd;
    this.closed = closed;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = (): BoardState => this.state;

  start(): void {
    this.stopped = false;
    void this.read();
  }
  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
  }

  /** Read again: some tickets, or everything. */
  refresh(keys: readonly string[] | "*" = "*"): void {
    if (keys === "*" || this.wanted === "*") this.wanted = "*";
    else for (const key of keys) this.wanted.add(key);
    void this.read();
  }

  setClosed(closed: boolean): void {
    if (closed === this.closed) return;
    this.closed = closed;
    this.refresh();
  }

  private set(state: BoardState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private async read(): Promise<void> {
    if (this.reading || this.stopped) return;
    this.reading = true;
    clearTimeout(this.retry);
    while (!this.stopped && (this.wanted === "*" || this.wanted.size > 0)) if (!(await this.readWanted())) break;
    this.reading = false;
  }

  /** One read; `false` when it failed. */
  private async readWanted(): Promise<boolean> {
    const { wanted } = this;
    this.wanted = new Set();
    const { board } = this.state;
    const keys = wanted === "*" || !board?.workflow ? undefined : [...wanted];
    const { body, status, error } = await getBoard(this.fetcher, this.cwd, keys ? { keys } : { closed: this.closed });
    if (this.stopped) return false;
    if (!body) {
      // A board that is already shown stays, and is read again.
      if (!board || status === 404) this.set({ board: null, error: error ?? { code: "failed" } });
      this.wanted = "*";
      if (status !== 404) this.retry = setTimeout(() => void this.read(), RETRY_MS);
      return false;
    }
    const whole = !keys || !board || !body.workflow;
    if (!whole && touchesDiagnostics(board, body)) this.wanted = "*";
    this.set({ board: whole ? body : merge(board, body), error: null });
    return true;
  }
}

// ── the open board ───────────────────────────────────────────────────────────
// The page and the top bar are separate parts of `<EmbeddedApp>`; one board is open at a time.

let open: BoardStore | null = null;
const openListeners = new Set<() => void>();

export function setOpenBoard(store: BoardStore | null): void {
  open = store;
  for (const listener of openListeners) listener();
}
export const openBoard = (): BoardStore | null => open;
export function subscribeOpenBoard(listener: () => void): () => void {
  openListeners.add(listener);
  return () => openListeners.delete(listener);
}
