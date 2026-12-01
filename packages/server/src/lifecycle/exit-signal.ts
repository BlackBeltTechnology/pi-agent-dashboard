/**
 * OS-initiated shutdown handler (systemd stop, `kill`, a reboot, Ctrl-C) for
 * SIGTERM / SIGINT. `cli.ts` is the ONLY owner of these signals in the server
 * (`server.ts` passes `installHandlers: false` to the home rendezvous), so the
 * order here is the whole story:
 *
 *   1. record the exit intent (write-once — `/api/restart` already recorded
 *      `restart`, so the later `signal` is a no-op);
 *   2. flush pending `.meta.json` writes;
 *   3. settle credential writes (bounded) and only then exit — an OAuth refresh
 *      may already have spent a single-use refresh token.
 *
 * See changes: fix-recovery-exit-intent (D4), settle-server-credential-writes-on-exit.
 */
export interface ExitSignalDeps {
  recordExitIntent(intent: "signal"): void;
  flush(): void;
  /** `settleThenExit` from `credential-exit-barrier.ts`. */
  settleThenExit(code: number): Promise<void>;
  log(message: string): void;
}

export function createExitSignalHandler(deps: ExitSignalDeps): (signal: NodeJS.Signals) => void {
  let handled = false;
  return (signal) => {
    if (handled) return;
    handled = true;
    deps.log(`[dashboard] ${signal} received — flushing and exiting`);
    try {
      deps.recordExitIntent("signal");
    } catch {
      /* best-effort */
    }
    try {
      deps.flush();
    } catch {
      /* best-effort */
    }
    deps.settleThenExit(0).catch(() => {
      deps.log("[dashboard] exit sequence failed");
    });
  };
}
