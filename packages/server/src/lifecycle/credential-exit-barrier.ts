/**
 * Exit barrier for credential writes.
 *
 * pi's `ModelRuntime.settleCredentialWrites()` awaits a SNAPSHOT of the
 * modifications registered so far, so an OAuth refresh that has spent a
 * single-use refresh token but not yet reached `modify()` is invisible to it.
 * The barrier makes the exit wait complete instead of snapshot-shaped:
 *
 *   1. close the auth gate — no new runtime auth work starts;
 *   2. loop { await the dashboard's own in-flight `getAuth` calls; await the
 *      runtime's pending modifications } until a pass finds nothing pending;
 *   3. all of it raced against `CREDENTIAL_SETTLE_BUDGET_MS`, so a stuck write
 *      never holds the exit past the callers' kill budget.
 *
 * Never rejects, never creates a runtime, logs counts only (no provider ids,
 * tokens or error text). See change: settle-server-credential-writes-on-exit.
 */
import { peekServerModelRuntime } from "../model-proxy/server-model-runtime.js";

/** Below the tightest caller: the restart orchestrator's 3 s SIGTERM → SIGKILL. */
export const CREDENTIAL_SETTLE_BUDGET_MS = 2000;

/** Upper bound on settle passes; each pass that still found work triggers another. */
const MAX_PASSES = 5;
/** A confirming pass after the first: a snapshot says nothing about later registrations. */
const MIN_PASSES = 2;

export class ServerStoppingError extends Error {
  readonly code = "SERVER_STOPPING";
  constructor() {
    super("Server is stopping; no new credential work can start");
    this.name = "ServerStoppingError";
  }
}

export interface SettleResult {
  /** The budget elapsed before every write settled. */
  timedOut: boolean;
  passes: number;
}

type LogFn = (line: string) => void;
const defaultLog: LogFn = (line) => console.warn(line);

const nextMacrotask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

class ExitBarrier {
  private closed = false;
  private readonly inflight = new Set<Promise<void>>();
  private memo: Promise<SettleResult> | null = null;
  private exitCode: number | null = null;

  closeGate(): void {
    this.closed = true;
  }

  isClosed(): boolean {
    return this.closed;
  }

  /** Reopen the gate and forget any latched exit. Server creation and tests only. */
  reopen(): void {
    this.closed = false;
    this.memo = null;
    this.exitCode = null;
  }

  /** Throw `ServerStoppingError` when the gate is closed. */
  assertOpen(): void {
    if (this.closed) throw new ServerStoppingError();
  }

  /** Run `work` unless the gate is closed; the barrier waits for it until it settles. */
  guard<T>(work: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new ServerStoppingError());
    const promise = work();
    // `tracked` never rejects (both arms swallow), so it is safe to wait on and
    // removes itself once settled; the caller still sees the real `promise`.
    const tracked: Promise<void> = promise
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        this.inflight.delete(tracked);
      });
    this.inflight.add(tracked);
    return promise;
  }

  /** Write-once: the first committer decides the process exit code. */
  commitExit(code: number): void {
    if (this.exitCode === null) this.exitCode = code;
  }

  latchedExitCode(): number | null {
    return this.exitCode;
  }

  /** Close the gate and wait (bounded) for credential writes. Concurrent callers share one wait. */
  settle(budgetMs: number = CREDENTIAL_SETTLE_BUDGET_MS, log: LogFn = defaultLog): Promise<SettleResult> {
    this.closeGate();
    if (this.memo !== null) return this.memo;
    const run: Promise<SettleResult> = this.run(budgetMs, log).finally(() => {
      if (this.memo === run) this.memo = null;
    });
    this.memo = run;
    return run;
  }

  private async run(budgetMs: number, log: LogFn): Promise<SettleResult> {
    let passes = 0;
    let runtimeLegPending = false;
    let skipLogged = false;
    const skip = (reason: string): void => {
      if (skipLogged) return;
      skipLogged = true;
      log(`[credential-barrier] runtime wait skipped (${reason})`);
    };

    const runtimeLeg = async (): Promise<void> => {
      const handle = peekServerModelRuntime();
      if (!handle) return;
      let runtime: Awaited<typeof handle>["runtime"];
      try {
        runtime = (await handle).runtime;
      } catch {
        return skip("runtime-unavailable");
      }
      if (typeof runtime.settleCredentialWrites !== "function") return skip("unsupported");
      try {
        await runtime.settleCredentialWrites();
      } catch {
        skip("settle-failed");
      }
    };

    const work = (async (): Promise<void> => {
      while (passes < MAX_PASSES) {
        passes++;
        await Promise.all([...this.inflight]);
        runtimeLegPending = true;
        const leg = runtimeLeg();
        // A leg with nothing pending resolves within microtasks, before the
        // next macrotask. Anything slower means writes were pending. Either
        // way a settled snapshot proves nothing about writes registered after
        // it, so a CONFIRMING pass (at least two in all) must find nothing.
        const first = await Promise.race([leg.then(() => "idle" as const), nextMacrotask().then(() => "busy" as const)]);
        await leg;
        runtimeLegPending = false;
        if (passes >= MIN_PASSES && first === "idle" && this.inflight.size === 0) return;
      }
    })();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), budgetMs);
    });
    try {
      const outcome = await Promise.race([work.then(() => "done" as const), timeout]);
      if (outcome === "timeout") {
        const unsettled = this.inflight.size + (runtimeLegPending ? 1 : 0);
        log(`[credential-barrier] exiting with ${unsettled} unsettled credential operation(s)`);
        return { timedOut: true, passes };
      }
      return { timedOut: false, passes };
    } finally {
      clearTimeout(timer);
    }
  }
}

export const exitBarrier = new ExitBarrier();

export interface SettleThenExitOptions {
  budgetMs?: number;
  exit?: (code: number) => void;
  log?: LogFn;
}

/**
 * The single exit helper for every runtime-phase exit: latch the exit code,
 * settle credential writes (bounded, never throws), then exit with the latched
 * code — so a restart's code survives a racing SIGTERM.
 */
export async function settleThenExit(code: number, options: SettleThenExitOptions = {}): Promise<void> {
  exitBarrier.commitExit(code);
  try {
    await exitBarrier.settle(options.budgetMs, options.log);
  } catch {
    /* settle never rejects; belt and braces so exit is always reached */
  }
  const exit = options.exit ?? ((c: number) => process.exit(c));
  exit(exitBarrier.latchedExitCode() ?? code);
}

/**
 * Exit with the latched code after `delayMs` (the routes reply first), settling
 * credential writes in between. The single place a runtime-phase exit is armed.
 */
export function scheduleExit(code: number, delayMs: number, options: SettleThenExitOptions = {}): void {
  setTimeout(() => {
    settleThenExit(code, options).catch(() => {
      console.error("[credential-barrier] exit sequence failed");
    });
  }, delayMs);
}
