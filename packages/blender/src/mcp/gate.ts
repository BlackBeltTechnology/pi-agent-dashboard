/**
 * Server-level serial gate (design D3): every `tools/call` — Blender, Sculta and `render` — runs one at a
 * time in arrival order. At most `MAX_GATE_CALLS` calls (running + queued) are admitted; the next one is
 * refused at once (`enter()` returns `undefined` → the server answers `limit-exceeded`). A queued ticket
 * can be cancelled (its `ready` resolves `false`, no response is sent); `close()` drops every queued ticket
 * the same way (server shutdown).
 *
 * See change: add-sculta-modelling (design D3, task 2.3).
 */

export const MAX_GATE_CALLS = 32;

export interface GateTicket {
  /** Resolves `true` when this call may run, `false` when it was cancelled while queued or the gate closed. */
  readonly ready: Promise<boolean>;
  /** The call ended: admit the next one. Idempotent. */
  release(): void;
  /** Cancel while queued (`ready` → `false`). Returns `false` when the call is already running. */
  cancel(): boolean;
}

interface Entry {
  resolve(ok: boolean): void;
  state: "queued" | "running" | "done";
}

export class SerialGate {
  private readonly max: number;
  private readonly entries: Entry[] = [];
  private closed = false;

  constructor(max = MAX_GATE_CALLS) {
    this.max = max;
  }

  /** Calls admitted and not yet released (running + queued). */
  get size(): number {
    return this.entries.length;
  }

  /** Admit one call, or `undefined` when the gate is full or closed. */
  enter(): GateTicket | undefined {
    if (this.closed || this.entries.length >= this.max) return undefined;
    let resolve!: (ok: boolean) => void;
    const ready = new Promise<boolean>((r) => {
      resolve = r;
    });
    const entry: Entry = { resolve, state: "queued" };
    this.entries.push(entry);
    this.pump();
    return {
      ready,
      release: () => this.remove(entry),
      cancel: () => {
        if (entry.state !== "queued") return false;
        this.remove(entry);
        entry.resolve(false);
        return true;
      },
    };
  }

  /** Refuse new calls and drop every queued one (`ready` → `false`); the running call is left to finish. */
  close(): void {
    this.closed = true;
    for (const e of this.entries.filter((x) => x.state === "queued")) {
      this.remove(e);
      e.resolve(false);
    }
  }

  private remove(entry: Entry): void {
    if (entry.state === "done") return;
    entry.state = "done";
    const i = this.entries.indexOf(entry);
    if (i >= 0) this.entries.splice(i, 1);
    this.pump();
  }

  private pump(): void {
    const head = this.entries[0];
    if (head?.state !== "queued" || this.closed) return;
    head.state = "running";
    head.resolve(true);
  }
}
