/**
 * Central scheduler — single server-owned arming layer.
 *
 * Arms every VALID automation's trigger (via the trigger registry). On
 * config change (create/edit/delete detected by the fs.watch layer) the
 * scheduler disposes the affected armed trigger and re-arms from the new
 * definition. Restart catch-up is SKIP: arming recomputes next-fire forward
 * (implemented in each trigger's `arm`), so missed occurrences never
 * backfill.
 *
 * The scheduler is trigger-agnostic; it delegates the actual "what happens
 * when it fires" to an injected `onFire(automation, ctx)` handler (the run
 * lifecycle in §5).
 *
 * See change: add-automation-plugin.
 */
import { inspect } from "node:util";
import type { DiscoveredAutomation } from "../shared/automation-types.js";
import type { ArmDeps, Disposable, FireContext, TriggerRegistry } from "./trigger-registry.js";

type OnFire = (automation: DiscoveredAutomation, ctx: FireContext) => void;

/** Node's `setTimeout` delay is a 32-bit signed int; delays above this overflow. */
export const MAX_DELAY = 2_147_483_647; // 2^31 − 1 ms ≈ 24.855 days

type RawTimer = (fn: () => void, ms: number) => { clear: () => void };

/**
 * Arm a timer that honors delays beyond the 32-bit `setTimeout` ceiling.
 *
 * A wait longer than {@link MAX_DELAY} is split into bounded hops: each hop
 * sleeps at most `MAX_DELAY`, then on wake recomputes the remaining wait
 * against the ABSOLUTE target instant (`target − now()`), not by naive
 * subtraction — keeping the timer self-correcting across long hops, GC pauses,
 * and OS suspend/resume while the process stays alive. When the recomputed
 * remaining is `≤ 0` (a hop woke at/after the target), it fires once,
 * immediately. `clear()` cancels whichever hop is currently pending.
 *
 * See change: fix-schedule-timer-overflow.
 */
export function setLongTimer(raw: RawTimer, now: () => number, fn: () => void, ms: number): { clear: () => void } {
  const target = now() + ms;
  let handle: { clear: () => void } | null = null;
  const arm = (): void => {
    const remaining = target - now();
    handle = remaining > MAX_DELAY ? raw(arm, MAX_DELAY) : raw(fn, Math.max(0, remaining));
  };
  arm();
  return { clear: () => handle?.clear() };
}

export interface SchedulerDeps extends Partial<ArmDeps> {
  registry: TriggerRegistry;
  onFire: OnFire;
  /** Logger sink (defaults to console). */
  log?: (msg: string) => void;
  warn?: (msg: string) => void;
}

/**
 * Unique armed-key for an automation: scope + the absolute path of its own
 * directory (`dir`), so same-named automations in different workspaces never
 * share scheduler/concurrency state. Opaque identifier — nothing parses it.
 * Not realpath'd: identity follows the discovered path, matching the
 * `path.resolve` base dedupe in folderScopeBases().
 * See change: fix-automation-key-collision.
 */
export function automationKey(a: DiscoveredAutomation): string {
  return `${a.scope}:${a.dir}`;
}

export interface Scheduler {
  /**
   * Replace the full armed set from a fresh scan (dispose-all, re-arm valid).
   * Returns whether any automation's logged state (armed/disabled/failed,
   * including its config) differs from the previous pass.
   */
  armAll(automations: DiscoveredAutomation[]): boolean;
  /** Dispose+re-arm a single automation (or dispose if now absent/invalid). */
  rearmOne(key: string, automation: DiscoveredAutomation | null): void;
  /** Armed automation keys currently active. */
  armedKeys(): string[];
  /** Dispose every armed trigger. */
  disposeAll(): void;
}

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const now = deps.now ?? (() => Date.now());
  // Raw one-hop primitive (injected fake in tests, real setTimeout otherwise).
  const rawSetTimer: RawTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      if (typeof t.unref === "function") t.unref();
      return { clear: () => clearTimeout(t) };
    });
  // Every trigger arms through the shared chunk-safe seam, so any current or
  // future trigger kind inherits 32-bit-overflow safety.
  // See change: fix-schedule-timer-overflow.
  const setTimer: RawTimer = (fn, ms) => setLongTimer(rawSetTimer, now, fn, ms);
  const armDeps: ArmDeps = { now, setTimer };
  const warn = deps.warn ?? ((m: string) => console.warn(m));
  const log = deps.log ?? (() => {});

  // key → { disposable, automation }
  const armed = new Map<string, { disposable: Disposable }>();

  // key → last logged state. Survives the dispose-and-re-arm of each pass so an
  // unchanged automation is not logged again. See change: reduce-server-main-thread-work.
  let states = new Map<string, string>();
  let nextStates = states;

  /** Record `key`'s state for this pass; `report` runs only when it changed. */
  function note(automation: DiscoveredAutomation, outcome: string, report: () => void): void {
    const key = automationKey(automation);
    // `inspect`, not JSON: a YAML self-alias makes the config cyclic, and a throw
    // here would abort the pass after every trigger was disposed.
    const config = inspect(automation.config, {
      depth: Infinity,
      breakLength: Infinity,
      maxArrayLength: Infinity,
      maxStringLength: Infinity,
    });
    const signature = `${outcome}|${config}`;
    const previous = states.get(key); // read first: `rearmOne` writes into `states`
    nextStates.set(key, signature);
    if (previous !== signature) report();
  }

  function disposeKey(key: string): void {
    const entry = armed.get(key);
    if (entry) {
      try {
        entry.disposable.dispose();
      } catch {
        /* ignore */
      }
      armed.delete(key);
    }
  }

  function armOne(automation: DiscoveredAutomation): void {
    if (!automation.valid || !automation.config) {
      note(automation, `invalid:${automation.error}`, () => {}); // counts as a change, logs nothing
      return; // isolate invalid
    }
    if (automation.config.disabled) {
      note(automation, "disabled", () => log(`[scheduler] skipping disabled ${automationKey(automation)}`));
      return; // valid but disabled — dormant until re-enabled
    }
    const kind = automation.config.on.kind;
    const type = deps.registry.get(kind);
    if (!type) {
      note(automation, "no-kind", () =>
        warn(`[scheduler] no trigger type for kind="${kind}" (${automationKey(automation)})`),
      );
      return;
    }
    let cfg: unknown;
    try {
      cfg = type.parse(automation.config.on);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      note(automation, `parse-failed:${reason}`, () =>
        warn(`[scheduler] parse failed for ${automationKey(automation)}: ${reason}`),
      );
      return;
    }
    const disposable = type.arm(
      cfg,
      (ctx: FireContext) => {
        try {
          deps.onFire(automation, ctx);
        } catch (e) {
          warn(`[scheduler] onFire threw for ${automationKey(automation)}: ${e instanceof Error ? e.message : String(e)}`);
        }
      },
      armDeps,
    );
    // Never replace an armed trigger without disposing it (leaked-timer guard).
    const key = automationKey(automation);
    disposeKey(key);
    armed.set(key, { disposable });
    note(automation, "armed", () => log(`[scheduler] armed ${key} (kind=${kind})`));
  }

  return {
    armAll(automations: DiscoveredAutomation[]): boolean {
      for (const key of [...armed.keys()]) disposeKey(key);
      nextStates = new Map();
      for (const a of automations) armOne(a);
      const changed =
        nextStates.size !== states.size || [...nextStates].some(([key, sig]) => states.get(key) !== sig);
      states = nextStates;
      return changed;
    },

    rearmOne(key: string, automation: DiscoveredAutomation | null): void {
      disposeKey(key);
      nextStates = states;
      if (!automation?.valid || automationKey(automation) !== key) states.delete(key);
      if (automation) armOne(automation);
    },

    armedKeys(): string[] {
      return [...armed.keys()];
    },

    disposeAll(): void {
      for (const key of [...armed.keys()]) disposeKey(key);
      states.clear();
    },
  };
}
