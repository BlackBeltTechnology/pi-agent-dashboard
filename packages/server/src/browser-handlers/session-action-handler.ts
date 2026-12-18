/**
 * Session action handlers: send_prompt, abort, resume, spawn, shutdown.
 */
import { existsSync } from "node:fs";
import type { BrowserToServerMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { type BtwOp, isBtwCommandText } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import type { Principal } from "@blackbelt-technology/pi-dashboard-shared/identity.js";
import { ToolResolver } from "@blackbelt-technology/pi-dashboard-shared/platform/binary-lookup.js";
import {
  killPidWithGroup,
  killProcess,
  verifyAndKillWsl,
} from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";
import {
  findPidByMarker,
} from "@blackbelt-technology/pi-dashboard-shared/platform/process-identify.js";
import { mintSpawnToken } from "../auth/spawn-token.js";
import { BTW_UNAVAILABLE_MESSAGE, btwBrowserPromptRefusal, btwCommandRefusal } from "../btw-gate.js";
import { isValidRefArg } from "../git-worktree/ref-arg.js";
import {
  classifyReload,
  type DispatchReloadContext,
  dispatchReload,
  forwardReloadTextWhenIdle,
  type RespawnResult,
  reloadBusyReasons,
} from "../rpc-keeper/dispatch-reload.js";
import { operatorMaySignal, resolvePidTarget, type ServerPidContext } from "../session/pid-target.js";
import { getServerPidContext } from "../session/server-pid-context.js";
import { createBranchedSessionFile } from "../session/session-file-reader.js";
import { decideResume } from "../session/session-origin.js";
import { preflightAcpSpawn, spawnAcpSession, validateAcpAgent } from "../spawn-process/acp-spawn.js";
import { keeperOptsFromSpawnResult } from "../spawn-process/headless-pid-registry.js";
import { getKeeperManager, spawnPiSession } from "../spawn-process/process-manager.js";
import { createSessionTerminator, type Terminate } from "../spawn-process/session-terminator.js";
import { appendSpawnFailure } from "../spawn-process/spawn-failure-log.js";
import { preflightSpawn } from "../spawn-process/spawn-preflight.js";
import { deriveSpawnCorrelationTtlMs } from "../spawn-process/spawn-recovery-window.js";
import { armSpawnWatchdog, getSpawnRegisterWatchdog } from "../spawn-process/spawn-register-watchdog.js";
import { type AcpGuardContext, endedPromptHint, refuseIfAcp, UNSUPPORTED_FOR_ACP, unsupportedMessage } from "./acp-guard.js";
import type { BrowserHandlerContext } from "./handler-context.js";
import { isBareReloadCommand, isReloadPrefixedText } from "./session-action-helpers.js";
import { choiceToSpawnOptions, resolveResumeChoice, resolveSpawnChoice } from "./spawn-choice.js";

/**
 * Status message + code emitted when fork is attempted on a session whose
 * `.jsonl` does not exist on disk yet (empty session, no persisted entries).
 * The dashboard silently degrades to a fresh spawn in the same cwd — fork
 * has no history to copy, so the user-meaningful semantic of "fork" and
 * "new" is identical here. The structured code lets the client surface a
 * non-blocking toast.
 * See change: fix-fork-empty-session-silent-timeout.
 */
export const FORK_DEGRADED_TO_NEW_MESSAGE =
  "Started a fresh session \u2014 the source had no persisted history to fork from.";
export const FORK_DEGRADED_TO_NEW_CODE = "FORK_DEGRADED_TO_NEW";

/**
 * The slice of `BrowserHandlerContext` the reload path actually needs.
 *
 * Narrower than the full handler context on purpose: the automated fan-out
 * triggers live in `server.ts` and `routes/`, where there is no browser
 * WebSocket to hang a full `BrowserHandlerContext` off. Without this slice
 * those call sites could not share the ladder, which is exactly how they
 * ended up hand-rolling `sendToSession` loops that bypassed it.
 *
 * See change: fix-out-of-band-reload.
 */
export type ReloadHostContext = Pick<
  BrowserHandlerContext,
  "sessionManager" | "eventStore" | "piGateway" | "headlessPidRegistry" | "broadcast"
>;

/**
 * Respawn a headless session because its pi-core BINARY changed — the
 * mechanism a `swap` queue entry fires (`dispatchReload(sid, {kind:"swap"})`).
 *
 * Shares the mechanism with a reload AND, since change fix-reload-during-run,
 * the policy: a busy session is never swapped mid-run; the queue waits until
 * it is idle (10 min bound). Sessions that cannot be swapped report `error`
 * rather than silently succeeding (design.md D6 of fix-out-of-band-reload).
 *
 * See change: fix-out-of-band-reload, fix-reload-during-run.
 */
export async function respawnForRuntimeSwap(
  sessionId: string,
  ctx: ReloadHostContext,
): Promise<RespawnResult> {
  // A session with no registered PID is not ours to respawn: spawning here
  // would start a SECOND pi process against a terminal-hosted session's file.
  // Reported as an error rather than silently succeeding, so a pi-core swap
  // never claims to have swapped a session it structurally cannot swap.
  if (ctx.headlessPidRegistry.getPid(sessionId) === undefined) {
    emitCommandFeedback(
      ctx,
      sessionId,
      "error",
      "Not a headless session — pi-core update cannot swap its runtime",
    );
    return "error";
  }
  return handleHeadlessReload(
    { type: "send_prompt", sessionId, text: "/reload" } as any,
    ctx,
  );
}

/**
 * Find headless pi PIDs associated with a session-id marker and kill them.
 * Delegates platform branching to `platform/process-identify.ts` — Windows
 * returns `[]` because command-line lookup isn't viable; Windows kills go
 * through `headlessPidRegistry` instead.
 * See change: consolidate-windows-spawn-and-platform-handlers.
 */
function killHeadlessBySessionId(sessionId: string): boolean {
  const pids = findPidByMarker(sessionId);
  if (pids.length === 0) return false;
  for (const pid of pids) {
    // `killPidWithGroup` is the canonical platform helper. Failures here
    // (e.g. ESRCH because the process is already dead) are non-fatal —
    // the caller treats "no matching PID" and "PID already dead" the
    // same way. Log and continue. See change:
    // route-kill-paths-through-platform.
    try {
      killPidWithGroup(pid, "SIGTERM");
    } catch (err) {
      console.warn(
        `[dashboard] killHeadlessBySessionId: killPidWithGroup(${pid}) failed:`,
        err,
      );
    }
  }
  return true;
}

/**
 * Emit a `command_feedback` DashboardEvent to all subscribed browsers.
 * Mirrors what the bridge's command-handler does for TUI `/reload`, but from
 * the server side for the headless-reload path.
 *
 * See change: headless-reload-via-respawn.
 */
function emitCommandFeedback(
  ctx: ReloadHostContext,
  sessionId: string,
  status: "started" | "completed" | "error" | "deferred",
  message?: string,
  command = "/reload",
): void {
  const event = {
    eventType: "command_feedback",
    timestamp: Date.now(),
    data: { command, status, ...(message ? { message } : {}) },
  };
  const seq = ctx.eventStore.insertEvent(sessionId, event);
  ctx.broadcast({ type: "event", sessionId, seq, event } as any);
}

/** Guard context: refusals surface as a `command_feedback` error in the session's chat. */
export function acpGuardCtx(ctx: ReloadHostContext): AcpGuardContext {
  return {
    sessionManager: ctx.sessionManager,
    feedback: (sessionId, message, command) => emitCommandFeedback(ctx, sessionId, "error", message, command),
  };
}

/**
 * Bind a `BrowserHandlerContext` to the reload ladder's dependency surface.
 *
 * Exported so the fan-out call sites in `server.ts` and
 * `resource-activation-routes.ts` reload through exactly the same ladder as
 * the reload button, instead of each hand-rolling a `sendToSession` loop that
 * bypasses the interception entirely.
 *
 * See change: fix-out-of-band-reload.
 */
export function buildDispatchReloadContext(
  ctx: ReloadHostContext,
): DispatchReloadContext {
  return {
    headlessPidRegistry: ctx.headlessPidRegistry,
    getSession: (sid) => ctx.sessionManager.get(sid),
    isSessionConnected: (sid) => ctx.piGateway.isSessionConnected(sid),
    sendToSession: (sid, text) =>
      ctx.piGateway.sendToSession(sid, {
        type: "send_prompt",
        sessionId: sid,
        text,
      }),
    respawn: (sid, kind) =>
      kind === "swap"
        ? respawnForRuntimeSwap(sid, ctx)
        : handleHeadlessReload({ type: "send_prompt", sessionId: sid, text: "/reload" } as any, ctx),
    emitCommandFeedback: (sid, command, status, message) =>
      emitCommandFeedback(ctx, sid, status, message, command),
  };
}

/**
 * Route a prompt whose text is a reload through the busy rule, whatever the
 * route (browser `send_prompt`, `POST /api/session/:id/prompt`, plugin
 * `sendToSession`): a bare `/reload` goes through `dispatchReload` (queued
 * when busy); any other `/reload…` text is forwarded unchanged via `forward`
 * only while the session is not busy. `continue` = not a reload text, the
 * caller sends it as usual. See change: fix-reload-during-run (D5).
 */
export function routeReloadPrompt(
  sessionId: string,
  msg: { text: string; images?: unknown[] },
  ctx: ReloadHostContext,
  forward: () => boolean,
  trigger: string,
): "dispatched" | "deferred" | "forwarded" | "error" | "continue" {
  if (isBareReloadCommand(msg as Extract<BrowserToServerMessage, { type: "send_prompt" }>)) {
    const c = classifyReload(sessionId, buildDispatchReloadContext(ctx), { trigger });
    if ("started" in c) {
      c.started.catch((err) => console.error(`[reload] ${trigger} reload failed for ${sessionId}:`, err));
      return "dispatched";
    }
    return "deferred";
  }
  if (isReloadPrefixedText(msg)) {
    return forwardReloadTextWhenIdle(sessionId, buildDispatchReloadContext(ctx), forward, trigger);
  }
  return "continue";
}

/**
 * Headless-session `/reload` handler.
 *
 * pi-coding-agent 0.68.0 has no programmatic reload path accessible to an
 * extension in RPC mode:
 *   - `ExtensionContext` (delivered to `session_start`) has no `reload` field
 *   - The RPC protocol has no `{type:"reload"}` command
 *   - The bridge's in-process self-dispatch of `/__dashboard_reload` serves
 *     terminal-hosted sessions; respawn also rescues a headless session whose
 *     bridge has died (see change: fix-terminal-session-dashboard-reload).
 *
 * Instead, the server achieves a reload-equivalent outcome by killing the
 * headless pi process and respawning it with `--session <file>`, which
 * re-hydrates the same `sessionId` and entry list. Because
 * `memorySessionManager.register` carries accumulated state (tokens, cost,
 * context usage, attachedProposal) when the same sessionId re-registers,
 * the user-visible session state survives the respawn.
 *
 * Since change: fix-out-of-band-reload this is reached through
 * `dispatchReload` (which owns the busy decision) and through
 * `respawnForRuntimeSwap` for a pi-core binary swap — but it remains the
 * DEFAULT mechanism for a headless session, because pi's RPC `{type:"prompt"}`
 * performs no slash-command dispatch and there is therefore no in-process path
 * to reach. See `rpc-keeper/dispatch-reload.ts` for the measurement.
 *
 * See change: headless-reload-via-respawn.
 */
export async function handleHeadlessReload(
  msg: Extract<BrowserToServerMessage, { type: "send_prompt" }>,
  ctx: ReloadHostContext,
): Promise<RespawnResult> {
  const { sessionManager, headlessPidRegistry } = ctx;
  const session = sessionManager.get(msg.sessionId);
  if (!session) {
    emitCommandFeedback(ctx, msg.sessionId, "error", "Session not found");
    return "error";
  }
  // ACP sessions cannot be reloaded (no pi to respawn): refuse before any kill.
  // See change: add-acp-session-driver (D15).
  if (refuseIfAcp(acpGuardCtx(ctx), msg.sessionId, "/reload")) return "error";
  if (!session.sessionFile) {
    emitCommandFeedback(
      ctx,
      msg.sessionId,
      "error",
      "No session file — cannot restart on reload",
    );
    return "error";
  }
  // Last-moment busy check, right before the kill: the queue judged the
  // session idle, but a turn may have started since. `busy` goes back to the
  // queue with no feedback — never a terminal error, never a kill.
  // See change: fix-reload-during-run (D5).
  const busy = reloadBusyReasons(msg.sessionId, buildDispatchReloadContext(ctx));
  if (busy.length > 0) {
    console.log(`[reload] restart of session ${msg.sessionId} met a busy session (${busy.join(",")}) → re-queued`);
    return "busy";
  }

  emitCommandFeedback(ctx, msg.sessionId, "started");

  // SIGTERM → 2 s → SIGKILL the old headless pi. No-op if already dead
  // (idempotency guard). See change: fix-keeper-kill-escalation.
  await headlessPidRegistry.killBySessionId(msg.sessionId);

  // Respawn with the same session file. The new pi process re-hydrates the
  // same sessionId, the bridge re-registers, and the server preserves
  // accumulated state (tokens/cost/context/attachedProposal).
  let spawnResult: Awaited<ReturnType<typeof spawnPiSession>>;
  try {
    spawnResult = await spawnPiSession(session.cwd, {
      sessionFile: session.sessionFile,
      mode: "continue",
      strategy: "headless",
    });
    // Headless reload is a spawn entry point: arm so a refused duplicate is
    // reclaimed. See change: fix-duplicate-bridge-registration (D0/D2).
    armSpawnWatchdog(session.cwd, "headless", spawnResult);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[dashboard] headless reload spawn failed: ${message}`);
    const endedAt = Date.now();
    sessionManager.update(msg.sessionId, { status: "ended", endedAt, closedReason: "spawn_failed" });
    ctx.broadcast({
      type: "session_updated",
      sessionId: msg.sessionId,
      updates: { status: "ended", endedAt, closedReason: "spawn_failed" },
    });
    emitCommandFeedback(ctx, msg.sessionId, "error", message);
    return "error";
  }

  if (!spawnResult.success) {
    console.error(
      `[dashboard] headless reload spawn failed: ${spawnResult.message}`,
    );
    const endedAt = Date.now();
    sessionManager.update(msg.sessionId, { status: "ended", endedAt, closedReason: "spawn_failed" });
    ctx.broadcast({
      type: "session_updated",
      sessionId: msg.sessionId,
      updates: { status: "ended", endedAt, closedReason: "spawn_failed" },
    });
    emitCommandFeedback(ctx, msg.sessionId, "error", spawnResult.message);
    return "error";
  }

  if (spawnResult.pid && spawnResult.process) {
    headlessPidRegistry.register(
      spawnResult.pid,
      session.cwd,
      spawnResult.process,
      spawnResult.spawnToken,
      keeperOptsFromSpawnResult(spawnResult),
    );
  }

  emitCommandFeedback(ctx, msg.sessionId, "completed");
  return "completed";
}

export async function handleSendPrompt(
  msg: Extract<BrowserToServerMessage, { type: "send_prompt" }>,
  ctx: BrowserHandlerContext,
): Promise<void> {
  const { sessionManager, piGateway, headlessPidRegistry, pendingResumeRegistry, pendingResumeIntents, pendingDashboardSpawns, broadcast } = ctx;

  // Side-thread gate (D2), before ACP/resume handling so a `/btw` prompt is never
  // queued for a resume nor reaches an ACP agent as LLM text. Browser origin:
  // `/btw:inject|summarize` text is an old client that skipped the preview.
  // Everything else needs a live session with the `btw` capability.
  // See change: add-btw-side-thread.
  if (isBtwCommandText(msg.text)) {
    const btwSession = sessionManager.get(msg.sessionId);
    const refusal = btwBrowserPromptRefusal(msg.text) ?? btwCommandRefusal(btwSession);
    if (refusal) {
      if (btwSession) emitCommandFeedback(ctx, msg.sessionId, "error", refusal, "send_prompt");
      else console.warn(`[dashboard] refused /btw prompt for unknown session ${msg.sessionId}`);
      return;
    }
  }

  // ACP sessions: a bare `/reload` is refused (nothing to reload), and a prompt
  // to an ENDED ACP session is refused with a hint — pi must never be started
  // for it. Everything else (incl. `/review` etc.) is plain prompt text.
  // See change: add-acp-session-driver (D14, D15).
  {
    const acpSession = sessionManager.get(msg.sessionId);
    if (acpSession?.driver === "acp") {
      if (isBareReloadCommand(msg)) {
        refuseIfAcp(acpGuardCtx(ctx), msg.sessionId, "/reload");
        return;
      }
      if (acpSession.status === "ended") {
        refuseIfAcp(acpGuardCtx(ctx), msg.sessionId, "send_prompt", endedPromptHint(acpSession));
        return;
      }
    }
  }

  // Route the bare `/reload` through the single server-side reload entry
  // point: busy → refuse, headless PID → respawn, live bridge → forward, else
  // an honest error. Routing here (rather than only in the four automated
  // fan-outs) is what makes every trigger converge on one observable outcome.
  // See change: fix-out-of-band-reload.
  if (isBareReloadCommand(msg)) {
    await dispatchReload(msg.sessionId, buildDispatchReloadContext(ctx), { trigger: "composer" });
    return;
  }
  // Arg-form / whitespace / image-carrying `/reload…` text: forwarded
  // unchanged, but held while the session is busy. See change: fix-reload-during-run.
  if (isReloadPrefixedText(msg) && reloadBusyReasons(msg.sessionId, buildDispatchReloadContext(ctx)).length > 0) {
    forwardReloadTextWhenIdle(msg.sessionId, buildDispatchReloadContext(ctx), () => piGateway.sendToSession(msg.sessionId, msg), "composer");
    return;
  }

  const promptSession = sessionManager.get(msg.sessionId);

  // Reopen path fires for a cleanly-ended session OR a crash-orphaned "zombie":
  // a dashboard-spawned session stuck at status "active" whose process is gone
  // (no bridge + no keeper). Without the zombie arm the send fell through to
  // `sendToSession` → "no bridge connection" and the prompt was dropped forever,
  // because the auto-resume was gated on status==="ended" alone. See change:
  // resume-zombie-active-session.
  if (
    promptSession &&
    (promptSession.status === "ended" ||
      shouldReopenDashboardZombie(
        promptSession,
        isSessionProcessGone(msg.sessionId, (id) => piGateway.isSessionConnected(id)),
      ))
  ) {
    // Normalize a zombie's stale "active" to "ended" so the rest of this block
    // drives the SAME proven ended→alive resume flow (pendingResume + continue).
    if (promptSession.status !== "ended") {
      // The process probe just returned "gone" for this zombie, so the cause is
      // not a mystery. See change: stop-discarding-known-session-state.
      sessionManager.update(msg.sessionId, { status: "ended", closedReason: "process_gone" });
    }
    if (!promptSession.sessionFile) {
      console.error(`[dashboard] auto-resume failed: no session file for session ${msg.sessionId}`);
      // A server-side log is not a user-visible outcome. Surface the refusal so
      // the browser does not blame the session after its 30 s timeout.
      // See change: stop-discarding-known-session-state.
      emitCommandFeedback(
        ctx,
        msg.sessionId,
        "error",
        "Can't resume this session — no saved transcript on disk.",
        "send_prompt",
      );
      return;
    }
    // Third continue-spawn site, so it needs D5's file guard too: a stale
    // zombie record whose sessionFile a live bridge already serves under
    // another id would otherwise mint a second pi against that transcript —
    // the incident's exact shape. See change:
    // fix-duplicate-bridge-registration (D5).
    if (promptSession.sessionFile) {
      const liveHolder = ctx.piGateway.findLiveSessionBySessionFile?.(promptSession.sessionFile);
      if (liveHolder && liveHolder !== msg.sessionId) {
        console.error(
          `[dashboard] refusing reopen of ${msg.sessionId}: session file already served by live session ${liveHolder}`,
        );
        emitCommandFeedback(
          ctx,
          msg.sessionId,
          "error",
          `Session file is already served by live session ${liveHolder}`,
        );
        return;
      }
    }
    const alreadyResuming = promptSession.resuming;
    pendingResumeRegistry.record(promptSession.cwd, {
      text: msg.text,
      images: msg.images,
      oldSessionId: msg.sessionId,
      sessionFile: promptSession.sessionFile,
    });
    if (alreadyResuming) return;
    // Tag the resume intent as "front" so the upcoming ended→alive
    // transition surfaces this card at the top of the alive tier. The
    // user is actively typing into this session; surfacing it matches
    // their mental model. See change: differentiate-resume-intent-by-trigger.
    pendingResumeIntents?.record(msg.sessionId, "front");
    sessionManager.update(msg.sessionId, { resuming: true });
    broadcast({ type: "session_updated", sessionId: msg.sessionId, updates: { resuming: true } });
    const autoResumeConfig = loadConfig();
    // A model / thinking pick from the composer goes straight to THIS resume's
    // spawn — never through the cwd-keyed pendingResumeRegistry, which would let
    // it bleed into a concurrent resume in the same folder. An in-flight resume
    // (`alreadyResuming`) returned above, so a second pick is never applied.
    // See change: redesign-directory-home-split (D9).
    const resumeChoice = resolveResumeChoice(msg, "continue", promptSession);
    const spawnResult = await spawnPiSession(promptSession.cwd, {
      sessionFile: promptSession.sessionFile,
      mode: "continue",
      strategy: autoResumeConfig.spawnStrategy,
      ...choiceToSpawnOptions(resumeChoice),
    });
    // No browser socket on this path — the reclaim runs regardless.
    armSpawnWatchdog(promptSession.cwd, autoResumeConfig.spawnStrategy as any, spawnResult);
    if (!spawnResult.success) {
      console.error(`[dashboard] auto-resume spawn failed: ${spawnResult.message}`);
      pendingResumeRegistry.consume(promptSession.cwd);
      sessionManager.update(msg.sessionId, { resuming: false });
      broadcast({ type: "session_updated", sessionId: msg.sessionId, updates: { resuming: false } });
      emitCommandFeedback(
        ctx,
        msg.sessionId,
        "error",
        `Restart failed — ${spawnResult.message}`,
        "send_prompt",
      );
    }
    if (spawnResult.dashboardSpawned && spawnResult.success) {
      pendingDashboardSpawns?.set(promptSession.cwd, (pendingDashboardSpawns?.get(promptSession.cwd) ?? 0) + 1);
    }
    if (spawnResult.process && spawnResult.pid) {
      headlessPidRegistry.register(
        spawnResult.pid,
        promptSession.cwd,
        spawnResult.process,
        spawnResult.spawnToken,
        keeperOptsFromSpawnResult(spawnResult),
      );
    }
  } else {
    const sent = piGateway.sendToSession(msg.sessionId, {
      type: "send_prompt",
      sessionId: msg.sessionId,
      text: msg.text,
      images: msg.images,
      delivery: msg.delivery,
    });
    if (!sent) {
      console.error(`[dashboard] send_prompt failed: no bridge connection for session ${msg.sessionId}`);
      emitCommandFeedback(
        ctx,
        msg.sessionId,
        "error",
        "Prompt not delivered — the session isn't connected.",
        "send_prompt",
      );
    }
  }
}

const BTW_OPS: ReadonlySet<string> = new Set<BtwOp>(["ask", "new", "clear", "abort", "handoff_prepare", "handoff_confirm"]);

/**
 * Browser `btw_command`: same owner/access gate as `send_prompt` (applied by
 * the gateway before dispatch), then the capability gate (unknown, ended and
 * capability-less sessions — ACP, team-confined, old bridge, still
 * resuming — are refused with visible feedback), then a verbatim forward of
 * the whitelisted fields. Never logs the question text.
 * See change: add-btw-side-thread (D2).
 */
export function handleBtwCommand(
  msg: Extract<BrowserToServerMessage, { type: "btw_command" }>,
  ctx: BrowserHandlerContext,
): void {
  const session = ctx.sessionManager.get(msg.sessionId);
  const refusal = btwCommandRefusal(session);
  if (refusal) {
    if (session) emitCommandFeedback(ctx, msg.sessionId, "error", refusal, "btw_command");
    else console.warn(`[dashboard] refused btw_command for unknown session ${msg.sessionId}`);
    return;
  }
  if (!BTW_OPS.has(msg.op)) return;
  const sent = ctx.piGateway.sendToSession(msg.sessionId, {
    type: "btw_command",
    sessionId: msg.sessionId,
    op: msg.op,
    ...(typeof msg.text === "string" ? { text: msg.text } : {}),
    ...(msg.mode === "inject" || msg.mode === "summarize" ? { mode: msg.mode } : {}),
    ...(typeof msg.instructions === "string" ? { instructions: msg.instructions } : {}),
    ...(typeof msg.handoffId === "string" ? { handoffId: msg.handoffId } : {}),
  });
  if (!sent) {
    emitCommandFeedback(ctx, msg.sessionId, "error", BTW_UNAVAILABLE_MESSAGE, "btw_command");
  }
}

/**
 * Is a process carrier still holding this session? Keeper sidecar probe
 * (keeper PID + pi PID). Never throws — an unprobeable carrier reads as dead
 * so a genuine loss is never blocked from resuming.
 * See change: fix-recovery-exit-intent (task 6.1).
 */
function isSessionCarrierAlive(sessionId: string): boolean {
  try {
    return getKeeperManager().isKeeperAlive(sessionId);
  } catch {
    return false;
  }
}

/**
 * A session's process is provably GONE when neither a live bridge nor a live
 * keeper carries it. Distinguishes a genuinely-running session from a crash/
 * OOM/kill-9 "zombie" whose stale record never transitioned to "ended".
 * Reopening a zombie recovers it; reopening a LIVE session double-spawns (the
 * gateway session→connection map is last-write-wins → routing breaks), which is
 * why the bridge check is included, not just the keeper probe.
 * See change: resume-zombie-active-session.
 */
export function isSessionProcessGone(
  sessionId: string,
  isBridgeConnected: (id: string) => boolean,
  isCarrierAlive: (id: string) => boolean = isSessionCarrierAlive,
): boolean {
  return !isBridgeConnected(sessionId) && !isCarrierAlive(sessionId);
}

/**
 * Should a send with no live bridge REOPEN the session instead of dropping the
 * prompt? True only for a dashboard-spawned zombie: not cleanly "ended", its
 * process gone, and a `sessionFile` to continue from. Scoped to
 * `source === "dashboard"` so a cli/TUI session with a transient bridge drop is
 * never given a headless twin (the TUI owns its own lifecycle).
 * See change: resume-zombie-active-session.
 */
export function shouldReopenDashboardZombie(
  session: { status: string; source: string; sessionFile?: string | null },
  processGone: boolean,
): boolean {
  return (
    session.status !== "ended" &&
    session.source === "dashboard" &&
    !!session.sessionFile &&
    processGone
  );
}

export async function handleResumeSession(
  msg: Extract<BrowserToServerMessage, { type: "resume_session" }>,
  ctx: BrowserHandlerContext,
): Promise<void> {
  const { ws, sessionManager, pendingForkRegistry, headlessPidRegistry, pendingDashboardSpawns, pendingResumeIntents, pendingClientCorrelations, sendTo, pendingArchiveIntents } = ctx;
  // A resume cancels any pending idle-alive archive intent: the user is
  // bringing the session back, so a later `ended` must not archive it.
  // See change: archive-sessions-lazy-load.
  pendingArchiveIntents?.clear(msg.sessionId);
  const session = sessionManager.get(msg.sessionId);
  if (!session) {
    sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: "Session not found", code: "resume.session_not_found", requestId: msg.requestId });
    return;
  }
  // Resume / fork (incl. fork-degrade) of an ACP session: refused before any
  // side effect. See change: add-acp-session-driver (D15).
  if (session.driver === "acp") {
    sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: unsupportedMessage(msg.mode === "fork" ? "fork" : "resume"), code: UNSUPPORTED_FOR_ACP, requestId: msg.requestId });
    return;
  }
  // Resolve placement intent. Old browsers omit the field; default to
  // "front" so they keep getting today's behavior. Drag-to-resume sends
  // "keep" so the dropped slot is preserved through the resume round-trip.
  // See change: differentiate-resume-intent-by-trigger.
  const placement: "front" | "keep" = msg.placement ?? "front";
  // D13: a remote-origin session is read-only here. The REST endpoint has
  // always refused it, but the dashboard client resumes over THIS path, so the
  // only thing standing between a drag-to-resume and a local pi writing a
  // foreign transcript was the client hiding a button. Hiding is not refusing.
  //
  // Deliberately BEFORE the `sessionFile` guard, like the REST twin: the
  // dangerous case is not a missing path but a present, plausible one, because
  // two hosts with the same username produce identical paths (#E15). Reporting
  // "pre-migration session" there would hide the real reason.
  // See change: add-pi-gateway-transport-identity (task 13.6).
  const resumeVerdict = decideResume({
    origin: session.originDeviceId
      ? { local: false, deviceId: session.originDeviceId }
      : { local: true },
    status: session.status,
  });
  if (!resumeVerdict.allow) {
    sendTo(ws, {
      type: "resume_result",
      sessionId: msg.sessionId,
      success: false,
      message: resumeVerdict.reason,
      code: `resume.${resumeVerdict.cause.replace(/-/g, "_")}`,
      requestId: msg.requestId,
    });
    return;
  }
  if (!session.sessionFile) {
    sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: "Session file is unknown (pre-migration session)", code: "resume.session_file_unknown", requestId: msg.requestId });
    return;
  }
  // Reject "already active" ONLY when the process is genuinely live. A zombie
  // (stale "active" status, dead bridge + keeper) must fall through to the
  // reopen path below, or it can never be recovered. See change:
  // resume-zombie-active-session.
  if (
    msg.mode === "continue" &&
    session.status !== "ended" &&
    !isSessionProcessGone(msg.sessionId, (id) => ctx.piGateway.isSessionConnected(id))
  ) {
    sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: "Session is already active", code: "resume.already_active", requestId: msg.requestId });
    return;
  }
  // Session-file-keyed twin of the guard above — the actual mint point of the
  // incident's duplicate. Both guard sites must carry it or the hole stays
  // open on the other. See change: fix-duplicate-bridge-registration (D5).
  if (msg.mode === "continue") {
    const liveHolder = ctx.piGateway.findLiveSessionBySessionFile?.(session.sessionFile);
    if (liveHolder && liveHolder !== msg.sessionId) {
      sendTo(ws, {
        type: "resume_result",
        sessionId: msg.sessionId,
        success: false,
        message: `Session file is already served by live session ${liveHolder}`,
        code: "resume.session_file_already_live",
        requestId: msg.requestId,
      });
      return;
    }
  }
  // Defense-in-depth against the Class-2 double-spawn race: while a cold-start
  // recovery candidate's liveness is still unresolved (grace window open), a
  // surviving bridge may be about to reattach. Reopening now would spawn a
  // second pi for a sessionId whose process is alive, and the gateway
  // session→connection map is last-write-wins → message routing breaks. Refuse
  // until liveness is finalized (the UI shows a "verifying" state meanwhile).
  // See change: fix-recovery-offer-bridge-liveness-gate.
  if (msg.mode === "continue" && ctx.isRecoveryLivenessPending?.(msg.sessionId)) {
    sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: "Verifying whether this session is still running…", code: "resume.already_resuming", requestId: msg.requestId });
    return;
  }
  if (session.resuming) {
    sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: "Session is already being resumed", code: "resume.already_resuming", requestId: msg.requestId });
    return;
  }
  // Last line of defence before we spawn: PROBE the process rather than trust
  // upstream state. Every guard above reads in-memory status or a timing
  // window — exactly the assumptions that broke in this bug's lineage and
  // produced a second pi for one sessionId (gateway session→connection map is
  // last-write-wins, so message routing dies). A live keeper means the session
  // never needed reopening. See change: fix-recovery-exit-intent (D7).
  if (msg.mode === "continue" && isSessionCarrierAlive(msg.sessionId)) {
    console.info(`[recovery] refused reopen of ${msg.sessionId}: keeper still alive`);
    sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: "This session is still running", code: "resume.already_active", requestId: msg.requestId });
    return;
  }
  // Fork preflight: silent-degrade when the source session has no on-disk
  // JSONL yet (empty session, no persisted entries). `pi --fork <missing>`
  // would crash silently and produce a 30s register-timeout; instead we
  // spawn a fresh pi in the same cwd and surface `code: FORK_DEGRADED_TO_NEW`
  // so the client can render a non-blocking toast. The parent's
  // attachedProposal (if any) is inherited via `pendingAttachRegistry`
  // since fork's own inheritance path doesn't run on this branch.
  // See change: fix-fork-empty-session-silent-timeout.
  if (msg.mode === "fork" && session.sessionFile && !existsSync(session.sessionFile)) {
    // Inherit attachedProposal from parent so the new session still
    // tracks the change the user was working on.
    const pendingAttachRegistry = ctx.pendingAttachRegistry;
    if (session.attachedProposal && pendingAttachRegistry) {
      pendingAttachRegistry.enqueue(session.cwd, session.attachedProposal);
    }
    const degradeConfig = loadConfig();
    // Fresh spawn: no sessionFile, no mode — just `pi --mode rpc`.
    const degradeResult = await spawnPiSession(session.cwd, {
      strategy: degradeConfig.spawnStrategy,
    });
    // Zombie reopen is a spawn entry point.
    const degradeTimeoutMs = armSpawnWatchdog(
      session.cwd,
      degradeConfig.spawnStrategy as any,
      degradeResult,
      ws,
      degradeConfig.spawnRegisterTimeoutMs,
    );
    if (degradeResult.process && degradeResult.pid) {
      headlessPidRegistry.register(
        degradeResult.pid,
        session.cwd,
        degradeResult.process,
        degradeResult.spawnToken,
        keeperOptsFromSpawnResult(degradeResult),
      );
    }
    if (msg.requestId && degradeResult.spawnToken && pendingClientCorrelations && degradeTimeoutMs !== undefined) {
      // TTL derived from the SAME timeout that armed the watchdog above, so the
      // correlation always outlives the recovery window.
      // See change: fix-spawn-correlation-ttl-coupling (D1).
      pendingClientCorrelations.record(
        degradeResult.spawnToken,
        msg.requestId,
        deriveSpawnCorrelationTtlMs(degradeTimeoutMs),
      );
    }
    if (degradeResult.dashboardSpawned && degradeResult.success) {
      pendingDashboardSpawns?.set(
        session.cwd,
        (pendingDashboardSpawns?.get(session.cwd) ?? 0) + 1,
      );
    }
    sendTo(ws, {
      type: "resume_result",
      sessionId: msg.sessionId,
      success: degradeResult.success,
      message: degradeResult.success ? FORK_DEGRADED_TO_NEW_MESSAGE : degradeResult.message,
      requestId: msg.requestId,
      ...(degradeResult.success ? { code: FORK_DEGRADED_TO_NEW_CODE } : {}),
    });
    return;
  }
  // For fork-from-message: create a pruned session file first
  let forkSessionFile = session.sessionFile;
  if (msg.mode === "fork" && msg.entryId) {
    try {
      forkSessionFile = createBranchedSessionFile(session.sessionFile, msg.entryId);
    } catch (err: any) {
      sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: false, message: `Fork from entry failed: ${err.message}`, requestId: msg.requestId });
      return;
    }
  }

  // Tag the user-resume intent BEFORE spawning so the `onChange`
  // ended→alive branch in `server.ts` can distinguish a user-initiated
  // resume from a bridge auto-reattach on dashboard reboot, and choose
  // placement (front vs. keep) appropriately. The fork path also tags
  // but the tag is harmless: forks create new session ids that never
  // appear in the ended→alive branch.
  // See changes: preserve-session-order-on-reboot,
  //              differentiate-resume-intent-by-trigger.
  pendingResumeIntents?.record(msg.sessionId, placement);
  const resumeConfig = loadConfig();
  // Pick fields apply to `continue` only; a fork keeps the parent model.
  // See change: redesign-directory-home-split (D9).
  const resumeChoice = resolveResumeChoice(msg, msg.mode, session);
  const result = await spawnPiSession(session.cwd, {
    sessionFile: forkSessionFile,
    mode: msg.mode,
    strategy: resumeConfig.spawnStrategy,
    ...choiceToSpawnOptions(resumeChoice),
  });
  // WebSocket drag-to-resume / fork is a spawn entry point.
  const resumeTimeoutMs = armSpawnWatchdog(
    session.cwd,
    resumeConfig.spawnStrategy as any,
    result,
    ws,
    resumeConfig.spawnRegisterTimeoutMs,
  );
  // Record fork parent keyed by spawn token (was: keyed by cwd, racy on
  // multi-fork-in-same-cwd). See change: spawn-correlation-token.
  if (msg.mode === "fork" && pendingForkRegistry && result.spawnToken) {
    pendingForkRegistry.recordFork(
      result.spawnToken,
      msg.sessionId,
      deriveSpawnCorrelationTtlMs(resumeTimeoutMs ?? resumeConfig.spawnRegisterTimeoutMs),
    );
  }
  // Record client-correlation so the eventual session_added carries
  // spawnRequestId. See change: spawn-correlation-token.
  if (msg.requestId && result.spawnToken && pendingClientCorrelations && resumeTimeoutMs !== undefined) {
    pendingClientCorrelations.record(
      result.spawnToken,
      msg.requestId,
      deriveSpawnCorrelationTtlMs(resumeTimeoutMs),
    );
  }
  if (result.dashboardSpawned && result.success) {
    pendingDashboardSpawns?.set(session.cwd, (pendingDashboardSpawns?.get(session.cwd) ?? 0) + 1);
  }
  if (result.process && result.pid) {
    headlessPidRegistry.register(
      result.pid,
      session.cwd,
      result.process,
      result.spawnToken,
      keeperOptsFromSpawnResult(result),
    );
  }
  sendTo(ws, { type: "resume_result", sessionId: msg.sessionId, success: result.success, message: result.message, requestId: msg.requestId });
}

export async function handleSpawnSession(
  msg: Extract<BrowserToServerMessage, { type: "spawn_session" }>,
  ctx: BrowserHandlerContext,
): Promise<void> {
  const { ws, headlessPidRegistry, pendingDashboardSpawns, pendingAttachRegistry, pendingInitialPromptRegistry, pendingWorktreeBaseRegistry, pendingPrincipalOwnerRegistry, isResolverActive, pendingClientCorrelations, sendTo } = ctx;
  const config = loadConfig();
  const strategy = config.spawnStrategy ?? "tmux";

  // §6.2 / D11: stamp the session owner ONLY through this trusted road, and
  // only while the resolver is active AND the socket carries a human principal.
  // Pre-mint the spawn token so the owner is filed against it BEFORE the spawn
  // await (the `pending-plugin-ref-registry` precedent) — an event arriving
  // during the await is still attributable. cwd is never an ownership signal;
  // an inert-era or principal-less socket stays ownerless.
  const socketPrincipal = (ws as { principal?: Principal }).principal;
  const ownerToStamp =
    isResolverActive?.() && socketPrincipal
      ? { iss: socketPrincipal.iss, sub: socketPrincipal.sub }
      : undefined;
  const ownerSpawnToken = ownerToStamp ? mintSpawnToken() : undefined;
  if (ownerToStamp && ownerSpawnToken) {
    pendingPrincipalOwnerRegistry?.file(ownerSpawnToken, ownerToStamp);
  }

  // Queue the optional attach intent BEFORE awaiting the spawn so a fast
  // bridge `session_register` cannot lose the intent. See change:
  // add-folder-task-checker-and-spawn-attach. NOTE: at this point we don't
  // yet have a spawnToken (spawn hasn't run); we enqueue by cwd-FIFO and
  // re-record by token after spawnPiSession returns. See change:
  // spawn-correlation-token.
  if (typeof msg.attachProposal === "string" && msg.attachProposal.length > 0) {
    pendingAttachRegistry?.enqueue(msg.cwd, msg.attachProposal);
  }

  // Worktree base intent — same race-safe FIFO enqueue pattern as
  // attachProposal. Consumed by event-wiring's session_register hook to
  // write `.meta.json#gitWorktreeBase` so the WORKSPACE-subcard pill
  // can render `created from <base>` on later renders.
  // See change: add-worktree-spawn-dialog.
  // B1r: the hint is a client-supplied git ref — an option-like / control-character value is NOT
  // stored (one log line, no client error: it is only a hint) and is re-validated where used.
  // See change: harden-git-terminal-plugin-boundaries.
  if (typeof msg.gitWorktreeBase === "string" && msg.gitWorktreeBase.length > 0) {
    if (isValidRefArg(msg.gitWorktreeBase)) {
      pendingWorktreeBaseRegistry?.enqueue(msg.cwd, msg.gitWorktreeBase);
    } else {
      console.warn(`[dashboard] spawn_session: ignoring invalid gitWorktreeBase hint (${JSON.stringify(msg.gitWorktreeBase).slice(0, 80)})`);
    }
  }

  // Initial-prompt intent — same race-safe FIFO enqueue pattern. Consumed by
  // event-wiring's session_register hook to dispatch the first prompt (e.g.
  // `/skill:project-init` from the no-hook Initialize button).
  // See change: project-init-skill-and-profiles.
  if (typeof msg.initialPrompt === "string" && msg.initialPrompt.length > 0) {
    pendingInitialPromptRegistry?.enqueue(msg.cwd, msg.initialPrompt);
  }
  // A spawn that never registers removes only its OWN queued intents (newest
  // match), never another spawn's FIFO head. See change: add-spawn-model-choice (D3).
  const withdrawSpawnIntents = (): void => {
    if (typeof msg.attachProposal === "string" && msg.attachProposal.length > 0) {
      pendingAttachRegistry?.withdraw(msg.cwd, msg.attachProposal);
    }
    if (typeof msg.initialPrompt === "string" && msg.initialPrompt.length > 0) {
      pendingInitialPromptRegistry?.withdraw(msg.cwd, msg.initialPrompt);
    }
  };

  // ── Preflight: fast synchronous checks before spawning. See change: spawn-failure-diagnostics.
  // ACP agent spawn (`agent` given): its own validation + preflight; pi/tmux
  // preflight is skipped. Absent → byte-identical to before.
  // See change: add-acp-session-driver (D2).
  const acpAgent = msg.agent === undefined ? undefined : validateAcpAgent(msg.agent);
  if (acpAgent && !acpAgent.ok) {
    if (ownerSpawnToken) pendingPrincipalOwnerRegistry?.remove(ownerSpawnToken);
    withdrawSpawnIntents();
    sendTo(ws, { type: "spawn_result", cwd: msg.cwd, success: false, message: acpAgent.message, requestId: msg.requestId });
    sendTo(ws, { type: "spawn_error", cwd: msg.cwd, strategy: "headless", message: acpAgent.message, code: "SPAWN_ERRNO" });
    return;
  }
  const preflightResolver = new ToolResolver({ processExecPath: process.execPath, useLoginShell: false });
  const preflight = acpAgent?.ok
    ? preflightAcpSpawn(msg.cwd, acpAgent.agent)
    : preflightSpawn(msg.cwd, { resolver: preflightResolver });
  if (!preflight.ok) {
    const message = preflight.reasons.map((r) => r.message).join("; ");
    withdrawSpawnIntents();
    sendTo(ws, { type: "spawn_result", cwd: msg.cwd, success: false, message, requestId: msg.requestId });
    sendTo(ws, { type: "spawn_error", cwd: msg.cwd, strategy, message, code: "PREFLIGHT_FAILED", reasons: preflight.reasons });
    appendSpawnFailure({
      ts: new Date().toISOString(),
      cwd: msg.cwd,
      strategy,
      code: "PREFLIGHT_FAILED",
      message,
      reasons: preflight.reasons,
    });
    return;
  }

  // Catch both thrown exceptions and { success: false } results; surface as
  // spawn_error so the UI can render a retryable banner instead of failing
  // silently. Previous behaviour left the user staring at an empty state
  // when pi itself was broken in the target folder.
  try {
    // Validate browser-supplied model/thinking (drop-and-warn); a thinking-only
    // choice is paired with the configured default model so the bridge's
    // post-start default thinking can never overwrite it. pi-only: an ACP agent
    // takes no pi `--model`/`--thinking` argv.
    // See change: redesign-directory-home-split (D5, D6).
    // One resolver for every spawn road: `@role` refs resolve once here, and a
    // dropped choice is reported on `spawn_result.choiceWarning`.
    // See change: add-spawn-model-choice (D1, D2).
    const { choice, warnings: choiceWarnings } = resolveSpawnChoice(
      { model: msg.model, thinkingLevel: msg.thinkingLevel, ...(acpAgent?.ok ? { agent: acpAgent.agent.id } : {}) },
      { defaultModel: config.defaultModel || undefined },
    );
    const spawnResult = acpAgent?.ok
      ? await spawnAcpSession(msg.cwd, { agent: acpAgent.agent.id, ...(ownerSpawnToken ? { spawnToken: ownerSpawnToken } : {}) })
      : await spawnPiSession(msg.cwd, {
          strategy,
          ...choiceToSpawnOptions(choice),
          ...(ownerSpawnToken ? { spawnToken: ownerSpawnToken } : {}),
        });
    // A failed spawn never registers, so drop the pre-filed owner (idempotent,
    // token-keyed) rather than leave it to expire against a token no session
    // will ever present.
    if (!spawnResult.success && ownerSpawnToken) {
      pendingPrincipalOwnerRegistry?.remove(ownerSpawnToken);
    }
    if (!spawnResult.success) withdrawSpawnIntents();
    if (spawnResult.process && spawnResult.pid) {
      headlessPidRegistry.register(
        spawnResult.pid,
        msg.cwd,
        spawnResult.process,
        spawnResult.spawnToken,
        keeperOptsFromSpawnResult(spawnResult),
      );
    }
    // Record client-correlation so the eventual session_added carries
    // spawnRequestId. See change: spawn-correlation-token.
    if (msg.requestId && spawnResult.spawnToken && pendingClientCorrelations) {
      // `config` is the same read used to arm this spawn's watchdog below.
      // See change: fix-spawn-correlation-ttl-coupling (D1).
      pendingClientCorrelations.record(
        spawnResult.spawnToken,
        msg.requestId,
        deriveSpawnCorrelationTtlMs(config.spawnRegisterTimeoutMs),
      );
    }
    if (spawnResult.dashboardSpawned && spawnResult.success) {
      pendingDashboardSpawns?.set(msg.cwd, (pendingDashboardSpawns?.get(msg.cwd) ?? 0) + 1);
    }
    sendTo(ws, {
      type: "spawn_result",
      cwd: msg.cwd,
      success: spawnResult.success,
      message: spawnResult.message,
      requestId: msg.requestId,
      ...(spawnResult.pid ? { pid: spawnResult.pid } : {}),
      ...(spawnResult.success && choiceWarnings.length > 0 ? { choiceWarning: choiceWarnings.join("; ") } : {}),
    });
    if (!spawnResult.success) {
      sendTo(ws, {
        type: "spawn_error",
        cwd: msg.cwd,
        strategy,
        message: spawnResult.message,
        ...(spawnResult.code ? { code: spawnResult.code } : {}),
        ...(spawnResult.stderr ? { stderr: spawnResult.stderr } : {}),
      });
      appendSpawnFailure({
        ts: new Date().toISOString(),
        cwd: msg.cwd,
        strategy,
        code: spawnResult.code ?? "SPAWN_ERRNO",
        message: spawnResult.message,
        ...(spawnResult.stderr ? { stderrTail: spawnResult.stderr } : {}),
      });
    } else {
      // Arm watchdog for every successful spawn. See change: spawn-failure-diagnostics.
      const watchdog = getSpawnRegisterWatchdog();
      watchdog.arm({
        pid: spawnResult.pid,
        cwd: msg.cwd,
        // ACP spawns are always headless regardless of the configured strategy.
        mechanism: (acpAgent ? "headless" : strategy) as import("@blackbelt-technology/pi-dashboard-shared/platform/spawn-mechanism.js").SpawnMechanism,
        logPath: spawnResult.logPath,
        // Read-on-arm: pass current config value so a Settings change takes effect
        // on the next spawn without a server restart. See change: spawn-failure-diagnostics (fix W1).
        timeoutMs: config.spawnRegisterTimeoutMs,
        ws,
        spawnToken: spawnResult.spawnToken,
        ...(msg.requestId ? { requestId: msg.requestId } : {}),
      });
    }
  } catch (err) {
    // Thrown spawn: the session never registers, so drop the pre-filed owner.
    if (ownerSpawnToken) pendingPrincipalOwnerRegistry?.remove(ownerSpawnToken);
    withdrawSpawnIntents();
    const message = err instanceof Error ? err.message : String(err);
    const stderr = err instanceof Error && "stderr" in err ? String((err as { stderr: unknown }).stderr).slice(-2048) : undefined;
    sendTo(ws, { type: "spawn_result", cwd: msg.cwd, success: false, message, requestId: msg.requestId });
    sendTo(ws, { type: "spawn_error", cwd: msg.cwd, strategy, message, code: "SPAWN_ERRNO", stderr });
    appendSpawnFailure({
      ts: new Date().toISOString(),
      cwd: msg.cwd,
      strategy,
      code: "SPAWN_ERRNO",
      message,
      ...(stderr ? { stderrTail: stderr } : {}),
    });
  }
}

/**
 * Grace period the advisory `shutdown` message gets to make pi exit on its own
 * before the kill ladder is used.
 *
 * Shutdown is the POLITE path — a clean pi exit flushes state that SIGTERM does
 * not — so the ladder is a backstop, never the opening move. Kept short because
 * the E2E reap awaits `session_removed` per session and pays this per test.
 *
 * See change: fix-tmux-session-shutdown-leak (design D6).
 */
const SHUTDOWN_GRACE_MS = 1_500;

/** Everything ending a session needs. Deliberately narrower than the handler context. */
export interface ShutdownSessionDeps {
  sessionManager: BrowserHandlerContext["sessionManager"];
  piGateway: BrowserHandlerContext["piGateway"];
  headlessPidRegistry: BrowserHandlerContext["headlessPidRegistry"];
  broadcast: BrowserHandlerContext["broadcast"];
  metaPersistence?: BrowserHandlerContext["metaPersistence"];
  /** Test seam: the shared terminator (default: built from the deps above). */
  terminate?: Terminate;
}

export async function handleShutdown(
  msg: Extract<BrowserToServerMessage, { type: "shutdown" }>,
  ctx: BrowserHandlerContext,
): Promise<void> {
  await shutdownSession(msg.sessionId, ctx);
}

/**
 * End a session: ask politely, then make sure, then report.
 *
 * Shared because there are TWO entry points — the browser `shutdown` message
 * and `POST /api/session/:id/shutdown` — and they were parallel
 * implementations that drifted. REST omitted the liveness write (#449, so a
 * REST-closed session came back as a cold-start recovery candidate) and, once
 * the WS path learned to terminate any spawn strategy, it kept leaking a
 * tmux-spawned `pi` exactly as the WS path used to (#452). One body, two
 * callers, no third divergence.
 *
 * See change: fix-tmux-session-shutdown-leak (task 7.4).
 */
export async function shutdownSession(
  sessionId: string,
  deps: ShutdownSessionDeps,
): Promise<void> {
  const msg = { sessionId };
  const { sessionManager, piGateway, headlessPidRegistry, broadcast, metaPersistence } = deps;
  const session = sessionManager.get(msg.sessionId);
  // Durably clear the liveness marker with a manual reason so cold start does
  // NOT treat this intentional close as an interrupted-session recovery
  // candidate. See change: reopen-sessions-after-shutdown.
  const shutdownFile = session?.sessionFile;
  if (shutdownFile && metaPersistence) {
    metaPersistence.setLiveness(shutdownFile, { live: false, closedReason: "manual" });
  }
  // Stamp the reason IN MEMORY before signalling pi: the bridge answers
  // `shutdown` with its own `session_unregister`, which can land while we await
  // the process exit below; `unregister()` keeps a pre-set reason, so the close
  // stays `manual` instead of `unknown` (which would also make it look like a
  // host-shutdown end). See change: fix-recovery-pi-signal-unregister (D2).
  if (session) sessionManager.update(msg.sessionId, { closedReason: "manual" });
  piGateway.sendToSession(msg.sessionId, { type: "shutdown", sessionId: msg.sessionId });
  // ---- Terminate whatever strategy spawned this session -------------------
  // ONE shared ladder (registry kill → session.pid → grace → SIGTERM → 2 s →
  // SIGKILL → liveness confirm), strategy-agnostic by construction: it keys on
  // the PID the server stores from `session_register`, not on the spawn
  // strategy. The registry holds headless spawns only, and the marker scan below
  // finds nothing for a tmux pane (`cd <cwd> && pi` carries no session id), so
  // shutdown used to unregister while a ~127 MB pi survived (#452). Killing pi
  // also collapses its tmux pane (`remain-on-exit` off).
  // `verifyIdentity: false`: this is the operator path — the unattended callers
  // add the start-time identity guard, shutdown keeps its shipped signalling.
  // `operator: true`: a pid outside this host's namespace is `not-local` (never
  // signalled) instead of refused as an unattended reclaim would be.
  //
  // See change: fix-tmux-session-shutdown-leak (design D6),
  //             fix-session-reclaim-tmux (design D1, D7),
  //             scope-pids-to-namespace (D3).
  const terminate = deps.terminate ?? createSessionTerminator({ sessionManager, headlessPidRegistry }).terminate;
  const result = await terminate(msg.sessionId, {
    graceMs: SHUTDOWN_GRACE_MS,
    verifyIdentity: false,
    operator: true,
  });
  // Headless sibling the registry lost (marker scan; caller-only, a no-op for tmux).
  killHeadlessBySessionId(msg.sessionId);

  if (result.outcome === "no-identity") {
    // No pid held → nothing to hand the orphan signal (`session_orphaned.pid` is
    // required). Log-only: never imply a termination the server did not verify.
    console.warn(
      `[dashboard] shutdown(${msg.sessionId}): no process identity held; ` +
        `termination NOT verified. The session record is being released.`,
    );
  } else if (result.outcome === "not-local" && result.pid !== undefined) {
    // The recorded pid lives in another pid namespace (remote origin, legacy WSL,
    // a container): nothing was signalled, so the removal is UNCONFIRMED — the
    // same orphan signal as a survivor, with an honest log line.
    // See change: scope-pids-to-namespace.
    console.error(
      `[dashboard] shutdown(${msg.sessionId}): process ${result.pid} is not on this host; ` +
        `nothing was signalled. The session record is being released; termination is UNCONFIRMED.`,
    );
    broadcast({ type: "session_orphaned", sessionId: msg.sessionId, pid: result.pid });
  } else if (!result.terminated && result.pid !== undefined) {
    // C2 — never report a clean removal for a process that outlived its
    // shutdown. The record is still released (retaining it would wedge the UI
    // and stall the E2E reap, which awaits `session_removed` per session), but
    // a log line only reaches whoever reads the server log, so clients are told
    // explicitly too, ALONGSIDE `session_removed` rather than instead of it.
    console.error(
      `[dashboard] shutdown(${msg.sessionId}): process ${result.pid} survived SIGTERM→SIGKILL; ` +
        `the session record is being released but the process is ORPHANED. ` +
        `See openspec change fix-tmux-session-shutdown-leak.`,
    );
    broadcast({ type: "session_orphaned", sessionId: msg.sessionId, pid: result.pid });
  }

  sessionManager.unregister(msg.sessionId, { closedReason: "manual" });
  broadcast({ type: "session_removed", sessionId: msg.sessionId });
}

export function handleAbort(
  msg: Extract<BrowserToServerMessage, { type: "abort" }>,
  ctx: BrowserHandlerContext,
): void {
  ctx.piGateway.sendToSession(msg.sessionId, { type: "abort", sessionId: msg.sessionId });
}

/**
 * Forward a browser `retry_session` to the owning session bridge. On an
 * undeliverable session (unknown or no reachable bridge — `sendToSession`
 * returns false) emit a structured `retry_session_error` back to the sender,
 * mirroring the `plugin_action_error` "never a silent drop" convention. The
 * client re-enables the one-shot Retry + toasts on it.
 * See change: replace-dashboard-retry-command-with-protocol-message.
 */
export function handleRetrySession(
  msg: Extract<BrowserToServerMessage, { type: "retry_session" }>,
  ctx: BrowserHandlerContext,
): void {
  const delivered = ctx.piGateway.sendToSession(msg.sessionId, {
    type: "retry_session",
    sessionId: msg.sessionId,
  });
  if (!delivered) {
    ctx.sendTo(ctx.ws, {
      type: "retry_session_error",
      sessionId: msg.sessionId,
      error: `Cannot retry: session ${msg.sessionId} has no reachable bridge`,
    });
  }
}

/**
 * Graceful stop-after-turn: forward to the bridge, which sets a per-session
 * flag and shuts down cleanly at the next turn_end. Distinct from abort
 * (mid-stream interrupt) and force_kill (SIGKILL).
 * See change: adopt-pi-071-072-073-features.
 */
export function handleStopAfterTurn(
  msg: Extract<BrowserToServerMessage, { type: "stop_after_turn" }>,
  ctx: BrowserHandlerContext,
): void {
  ctx.piGateway.sendToSession(msg.sessionId, { type: "stop_after_turn", sessionId: msg.sessionId });
}

// ── Follow-up queue mutation forwarders (bridge-owned buffer) ─────────────
//
// These four handlers forward bridge-owned-buffer mutation messages to the
// session's bridge. The bridge mutates `bridgeFollowUp` locally; nothing
// touches pi. The OLD pi-mutation message types from Phase 3
// (`clear_steering_queue`, `clear_followup_slot`, `edit_followup_slot`)
// remain permanently deleted.
//
// Steer mutation (`remove_steering_entry` / `clear_steering_entries`) targets
// the bridge-owned steer buffer — held steers not yet handed to pi.
//
// See change: rework-mid-turn-prompt-queue, bridge-owned-cancellable-steer.

export function handleClearFollowupEntries(
  msg: Extract<BrowserToServerMessage, { type: "clear_followup_entries" }>,
  ctx: BrowserHandlerContext,
): void {
  if (!ctx.sessionManager.get(msg.sessionId)) return;
  ctx.piGateway.sendToSession(msg.sessionId, {
    type: "clear_followup_entries",
    sessionId: msg.sessionId,
    indices: msg.indices,
  });
}

export function handleEditFollowupEntry(
  msg: Extract<BrowserToServerMessage, { type: "edit_followup_entry" }>,
  ctx: BrowserHandlerContext,
): void {
  if (!ctx.sessionManager.get(msg.sessionId)) return;
  ctx.piGateway.sendToSession(msg.sessionId, {
    type: "edit_followup_entry",
    sessionId: msg.sessionId,
    index: msg.index,
    text: msg.text,
  });
}

export function handleRemoveFollowupEntry(
  msg: Extract<BrowserToServerMessage, { type: "remove_followup_entry" }>,
  ctx: BrowserHandlerContext,
): void {
  if (!ctx.sessionManager.get(msg.sessionId)) return;
  ctx.piGateway.sendToSession(msg.sessionId, {
    type: "remove_followup_entry",
    sessionId: msg.sessionId,
    index: msg.index,
  });
}

export function handlePromoteFollowupEntry(
  msg: Extract<BrowserToServerMessage, { type: "promote_followup_entry" }>,
  ctx: BrowserHandlerContext,
): void {
  if (!ctx.sessionManager.get(msg.sessionId)) return;
  ctx.piGateway.sendToSession(msg.sessionId, {
    type: "promote_followup_entry",
    sessionId: msg.sessionId,
    index: msg.index,
  });
}




export function handleRemoveSteeringEntry(
  msg: Extract<BrowserToServerMessage, { type: "remove_steering_entry" }>,
  ctx: BrowserHandlerContext,
): void {
  if (!ctx.sessionManager.get(msg.sessionId)) return;
  ctx.piGateway.sendToSession(msg.sessionId, {
    type: "remove_steering_entry",
    sessionId: msg.sessionId,
    id: msg.id,
  });
}

export function handleClearSteeringEntries(
  msg: Extract<BrowserToServerMessage, { type: "clear_steering_entries" }>,
  ctx: BrowserHandlerContext,
): void {
  if (!ctx.sessionManager.get(msg.sessionId)) return;
  ctx.piGateway.sendToSession(msg.sessionId, {
    type: "clear_steering_entries",
    sessionId: msg.sessionId,
  });
}

export function handleKillProcess(
  msg: Extract<BrowserToServerMessage, { type: "kill_process" }>,
  ctx: BrowserHandlerContext,
): void {
  ctx.piGateway.sendToSession(msg.sessionId, { type: "kill_process", sessionId: msg.sessionId, pgid: msg.pgid });
}

/**
 * Forward a browser prompt-resync request to the owning bridge: the bridge
 * re-emits every prompt its PromptBus is still holding, each carrying the
 * echoed `__resyncRequestId` token, and event-wiring delivers those replies to
 * the REQUESTER via `deliverPromptResyncReply` (D4/D5).
 * E16 discipline: the requester is recorded ONLY when a bridge was actually
 * reachable (`sendToSession` returns true) — recording against a dead bridge
 * would pin a token whose reply can never come, and worse, a reply arriving
 * under that token from a LATE reconnect would unicast to a stale context.
 * A bridge with no pending prompts simply never replies (E10).
 * See change: fix-pending-prompt-lost-on-replay (task 2.3, design D5/D6).
 */
export function handlePromptResyncRequest(
  msg: Extract<BrowserToServerMessage, { type: "prompt_resync_request" }>,
  ctx: BrowserHandlerContext,
): void {
  // The WS path casts parsed JSON straight to the message union, so the token
  // is untrusted: validate its RUNTIME shape before it reaches the registry
  // (untrusted-token rule). A malformed token degrades to
  // a tokenless request whose reply takes the ordinary fan-out.
  const requestId =
    typeof msg.requestId === "string" && msg.requestId.length > 0 ? msg.requestId : undefined;
  const delivered = ctx.piGateway.sendToSession(msg.sessionId, {
    type: "prompt_resync_request",
    sessionId: msg.sessionId,
    ...(requestId ? { requestId } : {}),
  });
  if (delivered && requestId) ctx.recordResyncRequester?.(requestId, ctx.ws);
}

/**
 * Pure predicate: does a `ps`/cmdline output string look like a pi/node process?
 * Re-exported from `platform/process-identify.ts` for backwards compat with
 * any external consumer of this handler.
 */
export { isPiCommandLine } from "@blackbelt-technology/pi-dashboard-shared/platform/process-identify.js";

/** Result of the shared force-kill ladder. */
export interface ForceKillResult {
  success: boolean;
  message: string;
  code?: string;
}

/** Deps of {@link forceKillSession} — narrower than the full handler context. */
export type ForceKillDeps = Pick<
  BrowserHandlerContext,
  "sessionManager" | "piGateway" | "headlessPidRegistry" | "broadcast" | "metaPersistence"
> & {
  /** Test seams: the server's pid namespace and the resolver. See change: scope-pids-to-namespace. */
  pidContext?: ServerPidContext;
  resolvePidTarget?: typeof resolvePidTarget;
  /** Test seam: WSL in-distribution kill. */
  verifyAndKillWsl?: typeof verifyAndKillWsl;
};

/** Refusal text for a force-kill of a pid outside this host's namespace. */
const FORCE_KILL_NOT_LOCAL_MESSAGE = "Process not on this host — use Shutdown";

/** Refusal text for a force-kill of a restored pid reused by another process. */
const FORCE_KILL_IDENTITY_REUSE_MESSAGE = "Process identity reuse: the recorded pid now belongs to another process — not signalled";

/**
 * The force-kill ladder, shared by the browser `force_kill` message and
 * `POST /api/session/:id/lifecycle { action: "force_kill" }` (change:
 * expand-mcp-tiered-surface, D3). Returns the outcome instead of sending a WS
 * result, so the REST caller needs no browser socket.
 */
export async function forceKillSession(
  sessionId: string,
  deps: ForceKillDeps,
): Promise<ForceKillResult> {
  const { sessionManager, piGateway, headlessPidRegistry, broadcast, metaPersistence } = deps;
  const session = sessionManager.get(sessionId);
  if (!session) {
    return { success: false, message: "Session not found", code: "resume.session_not_found" };
  }

  /** Force-kill is an intentional close: liveness marker + in-memory `manual`. */
  const markIntentionalClose = () => {
    // Durably clear the liveness marker with a manual reason so cold start does
    // not offer to reopen it. See change: reopen-sessions-after-shutdown.
    if (session.sessionFile && metaPersistence) {
      metaPersistence.setLiveness(session.sessionFile, { live: false, closedReason: "manual" });
    }
    // In-memory `manual` before any signal, so no racing bridge unregister can
    // relabel it. See change: fix-recovery-pi-signal-unregister (D2).
    sessionManager.update(sessionId, { closedReason: "manual" });
  };

  // Snapshot the pid ONCE: every later step uses this value, never a re-read of
  // a record a concurrent re-register may have replaced (X37).
  const pid = session.pid;
  if (!pid) {
    // No pid ⇒ nothing to signal: the WS-only branch runs BEFORE any target
    // resolution (S2), exactly as before.
    markIntentionalClose();
    piGateway.closeSession(sessionId);
    const endedAt = Date.now();
    sessionManager.update(sessionId, { status: "ended", endedAt, closedReason: "manual" });
    broadcast({ type: "session_updated", sessionId, updates: { status: "ended", endedAt, closedReason: "manual" } });
    return { success: true, message: "WebSocket closed (no PID available)" };
  }

  // Resolve WHICH namespace the pid lives in before anything is closed or
  // signalled. A pid this host cannot see (remote origin, WSL, a container, or
  // `unknown` on POSIX) is REFUSED: no signal, no WS close, no registry kill,
  // not marked ended. `unknown` on a Windows server is a legacy native pi and
  // keeps today's signal (Q8). See change: scope-pids-to-namespace (D3, D4).
  const ctxPid = deps.pidContext ?? getServerPidContext();
  const ownEntryPid = headlessPidRegistry.getPid?.(sessionId);
  const target = deps.resolvePidTarget
    ? deps.resolvePidTarget(session, ctxPid, ownEntryPid)
    : resolvePidTarget(session, ctxPid, ownEntryPid);
  // A WSL target is killed INSIDE its distribution (no age check: an operator
  // decision); the Windows table never sees the pid. See change: add-windows-process-identity.
  if (target.kind === "wsl") {
    sessionManager.update(sessionId, { closedReason: "manual" });
    const r = await (deps.verifyAndKillWsl ?? verifyAndKillWsl)(pid, target.distro, { timeoutMs: 2000 });
    if (r === "error" || r === "mismatch") {
      // Not terminated: the stamp is withdrawn, the WebSocket stays open, the session stays live.
      if (sessionManager.get(sessionId)?.status !== "ended") sessionManager.update(sessionId, { closedReason: undefined });
      console.warn(`[dashboard] force_kill(${sessionId}): WSL kill of pid ${pid} in ${target.distro} returned ${r}`);
      return { success: false, message: `Process not terminated: could not kill pid ${pid} inside WSL (${target.distro})` };
    }
    if (session.sessionFile && metaPersistence) {
      metaPersistence.setLiveness(session.sessionFile, { live: false, closedReason: "manual" });
    }
    piGateway.closeSession(sessionId);
    const endedAt = Date.now();
    sessionManager.update(sessionId, { status: "ended", endedAt, closedReason: "manual" });
    broadcast({ type: "session_updated", sessionId, updates: { status: "ended", endedAt, closedReason: "manual" } });
    return { success: true, message: r === "absent" ? "Process already gone" : "Process terminated" };
  }
  if (!operatorMaySignal(target, ctxPid)) {
    console.warn(`[dashboard] force_kill(${sessionId}): refused — pid ${pid} target ${target.kind} is not on this host`);
    return { success: false, message: FORCE_KILL_NOT_LOCAL_MESSAGE };
  }

  // A pid of a RESTORED registry entry that fails start-time verification
  // belongs to an unrelated process: never signal it, even for an operator
  // (G2). An unverifiable pid is still signalled here (operator path, D5); the
  // registry logs it. See change: guard-restored-headless-identity.
  const identity = await headlessPidRegistry.verifySessionPid?.(sessionId, pid);
  if (identity === "mismatch") {
    console.warn(`[dashboard] force_kill(${sessionId}): refused — pid ${pid} identity reuse (restored entry)`);
    return { success: false, message: FORCE_KILL_IDENTITY_REUSE_MESSAGE };
  }

  markIntentionalClose();

  // Delegate the full SIGTERM → wait → SIGKILL escalation to the platform
  // helper so Windows uses `taskkill /F /T /PID <pid>` (genuine tree kill) and
  // POSIX keeps the 2s grace window.
  // See change: route-kill-paths-through-platform.
  const killResult = await killProcess(pid, { timeoutMs: 2000 });

  // Force-close the bridge WebSocket after the kill (spec: "Bridge WebSocket
  // force-closed after kill").
  piGateway.closeSession(sessionId);

  // Also kill any headless-registered siblings (same session ID).
  // See change: fix-keeper-kill-escalation (await for SIGKILL escalation).
  await headlessPidRegistry.killBySessionId(sessionId);

  const endedAt = Date.now();
  sessionManager.update(sessionId, { status: "ended", endedAt, closedReason: "manual" });
  broadcast({ type: "session_updated", sessionId, updates: { status: "ended", endedAt, closedReason: "manual" } });

  if (!killResult.ok) {
    return { success: true, message: "Process already exited" };
  }
  const suffix = killResult.forced ? " (SIGKILL)" : "";
  return { success: true, message: `Process terminated${suffix}` };
}

export async function handleForceKill(
  msg: Extract<BrowserToServerMessage, { type: "force_kill" }>,
  ctx: BrowserHandlerContext,
): Promise<void> {
  const result = await forceKillSession(msg.sessionId, ctx);
  const { sendTo, ws } = ctx;
  sendTo(ws, { type: "force_kill_result", sessionId: msg.sessionId, ...result });
}
