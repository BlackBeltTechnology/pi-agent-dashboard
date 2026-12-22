/**
 * `ChildRegistry` (design D4): the server's own child process trees outside the Blender Supervisor — the
 * Sculta child now, renderer process groups later (section 3). On shutdown the server closes the registry
 * (a later `register()` kills the new child at once) and awaits `killAll()`: every entry is killed
 * immediately through `platform/process.ts` `killProcess(pid, {timeoutMs: 0})` (group SIGKILL on POSIX for
 * detached children, `taskkill /F /T` on Windows), bounded at 1 s overall.
 *
 * See change: add-sculta-modelling (design D4, tasks 2.4 / 3.4).
 */
import { killProcess } from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";

export const KILL_ALL_BOUND_MS = 1000;

export type KillFn = (pid: number) => Promise<unknown>;

export const killNow: KillFn = (pid) => killProcess(pid, { timeoutMs: 0 });

export class ChildRegistry {
  private readonly pids = new Set<number>();
  private closed = false;
  private readonly kill: KillFn;

  constructor(kill: KillFn = killNow) {
    this.kill = kill;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Track `pid`; returns the matching unregister function. After `close()` the pid is killed at once. */
  register(pid: number | undefined): () => void {
    if (pid === undefined) return () => {};
    if (this.closed) {
      void this.kill(pid).catch(() => undefined);
      return () => {};
    }
    this.pids.add(pid);
    return () => {
      this.pids.delete(pid);
    };
  }

  close(): void {
    this.closed = true;
  }

  /** Kill every tracked pid now; resolves when all kills settled or after `KILL_ALL_BOUND_MS`. */
  async killAll(): Promise<void> {
    const pids = [...this.pids];
    this.pids.clear();
    if (pids.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled(pids.map((p) => this.kill(p))),
      new Promise<void>((r) => {
        timer = setTimeout(r, KILL_ALL_BOUND_MS);
        timer.unref?.();
      }),
    ]);
    if (timer) clearTimeout(timer);
  }
}
