/**
 * The bridge's side of a sign-in: one at a time per session, its messages to the
 * server, and what happens when the server, the turn or the session goes away.
 *
 * Log lines carry event, request id, tool, outcome and duration only.
 * See change: add-mid-turn-tool-oauth (D4, D7).
 */
import { randomBytes } from "node:crypto";
import os from "node:os";
import {
  CLI_SIGN_IN_ABLE_DEADLINE_MS,
  CLI_SIGN_IN_FEATURE,
  CLI_SIGN_IN_LOST_MS,
  type CliSignInRemoteType,
  type CliSignInStep,
  type CliSignInSubject,
  cliSignInEnding,
} from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import type { CliSignInOpenMessage, CliSignInSettledMessage, CliSignInStepMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { SignInRequest } from "./entries.js";
import { type RunnerDeps, runCliSignIn, type SignInInput, type SignInResult, type StopReason } from "./runner.js";

/** Time for the server's answer on top of the 2 s it gives the browsers. */
const VERDICT_SLACK_MS = 3_000;

export interface CliSignInLinkDeps {
  /** Send on the open server socket; false = not sent. */
  send: (msg: CliSignInOpenMessage | CliSignInStepMessage | CliSignInSettledMessage) => boolean;
  sessionId: () => string;
  projectDir: () => string;
  log: (line: string) => void;
  /** Test seam for the runner's folders, programs and limits. */
  runner?: Partial<RunnerDeps>;
}

export interface CliSignInLink {
  /** `computer`, `remoteType` and `shown` (there was a card) let the chat show the ending after a reload. */
  signIn(request: SignInRequest, signal?: AbortSignal, callId?: string): Promise<SignInResult & { computer: string; remoteType?: CliSignInRemoteType; shown?: true }>;
  /** Observes `dashboard_identity` (returns false) and consumes `cli_sign_in_*`. */
  onServerMessage(msg: unknown): boolean;
  /** Server connection lost. */
  onClose(): void;
  /** `session_shutdown`: resolves once the login is stopped. */
  shutdown(): Promise<void>;
}

interface Running {
  requestId: string;
  subject: CliSignInSubject;
  abort: AbortController;
  finished: Promise<unknown>;
  verdict?: (ready: boolean) => void;
  input: (input: SignInInput) => void;
  /** The server was asked, so it must learn the ending. */
  opened: boolean;
  /** A browser can show the card; the login may run. */
  answerable: boolean;
  step?: CliSignInStep;
  stepAt: number;
  lost?: ReturnType<typeof setTimeout>;
}

export function createCliSignInLink(deps: CliSignInLinkDeps): CliSignInLink {
  const instance = randomBytes(8).toString("hex");
  const computer = os.hostname().replace(/\.local$/, "") || "this computer";
  let supported = false;
  let running: Running | undefined;
  /** How a sign-in ended while the server was away. */
  let unsent: CliSignInSettledMessage | undefined;

  const stop = (r: Running, reason: StopReason): void => {
    r.verdict?.(false);
    r.abort.abort(reason);
  };
  const ids = (r: Running) => ({ sessionId: deps.sessionId(), requestId: r.requestId });
  const sendStep = (r: Running): void => {
    if (!r.step) return;
    const remainingMs = Math.max(0, r.step.remainingMs - (Date.now() - r.stepAt));
    deps.send({ type: "cli_sign_in_step", ...ids(r), step: { ...r.step, remainingMs } });
  };

  /** Resolves false when nobody can answer, also when the server never says. */
  const open = (r: Running, remoteType?: CliSignInRemoteType): Promise<boolean> =>
    new Promise((resolve) => {
      if (remoteType) r.subject = { ...r.subject, remoteType };
      const timer = setTimeout(() => r.verdict?.(false), CLI_SIGN_IN_ABLE_DEADLINE_MS + VERDICT_SLACK_MS);
      r.verdict = (ready) => {
        clearTimeout(timer);
        r.verdict = undefined;
        r.answerable = ready;
        resolve(ready);
      };
      r.opened = supported && deps.send({ type: "cli_sign_in_open", ...ids(r), subject: r.subject });
      if (!r.opened) r.verdict(false);
    });

  const settle = (r: Running, result: SignInResult): void => {
    const msg: CliSignInSettledMessage = {
      type: "cli_sign_in_settled",
      ...ids(r),
      subject: r.subject,
      ending: cliSignInEnding(result.outcome),
      ...(result.account ? { account: result.account } : {}),
      shown: r.step !== undefined,
    };
    unsent = undefined;
    if (!(supported && deps.send(msg)) && msg.shown) unsent = msg;
  };

  /** After a reconnect: what the server must show again. */
  const resume = (): void => {
    if (unsent && deps.send(unsent)) unsent = undefined;
    const r = running;
    if (!r) return;
    clearTimeout(r.lost);
    r.lost = undefined;
    // Before somebody said they can answer there is nothing to resume: `open` asks first.
    if (!r.answerable) return;
    deps.send({ type: "cli_sign_in_open", ...ids(r), subject: r.subject, resumed: true });
    sendStep(r);
  };

  const onAnswer = (r: Running, msg: { type: string; step?: unknown; value?: unknown }): void => {
    if (msg.type === "cli_sign_in_ready") r.verdict?.(true);
    else if (msg.type === "cli_sign_in_refused") r.verdict ? r.verdict(false) : stop(r, "lost");
    else if (msg.type === "cli_sign_in_cancel") stop(r, "cancelled");
    else if (typeof msg.step !== "number") return;
    else if (msg.type === "cli_sign_in_renew") r.input({ step: msg.step, renew: true });
    else if (typeof msg.value === "string") r.input({ step: msg.step, value: msg.value });
  };

  return {
    async signIn(request, signal, callId) {
      if (!supported) return { outcome: "unanswerable", computer };
      if (running) return { outcome: "in_progress", computer };
      const r: Running = {
        requestId: randomBytes(16).toString("hex"),
        subject: { tool: request.tool, computer, ...(callId ? { callId } : {}) },
        abort: new AbortController(),
        finished: Promise.resolve(),
        input: () => {},
        opened: false,
        answerable: false,
        stepAt: 0,
      };
      running = r;
      const onAbort = (): void => stop(r, "aborted");
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) onAbort();
      const started = Date.now();
      deps.log(`[cli-sign-in] started request=${r.requestId} tool=${request.tool}`);
      const run = runCliSignIn(
        request,
        {
          open: ({ remoteType }) => open(r, remoteType),
          showStep(step) {
            r.step = step;
            r.stepAt = Date.now();
            sendStep(r);
          },
          onInput: (handler) => {
            r.input = handler;
          },
          signal: r.abort.signal,
        },
        { projectDir: deps.projectDir(), instance, ...deps.runner },
      );
      r.finished = run;
      // Whatever breaks before the runner's own handling must not block the session's next sign-in.
      const result = await run.catch((): SignInResult => ({ outcome: "failed" }));
      signal?.removeEventListener("abort", onAbort);
      clearTimeout(r.lost);
      running = undefined;
      if (r.opened) settle(r, result);
      deps.log(`[cli-sign-in] ended request=${r.requestId} tool=${request.tool} outcome=${result.outcome} durationMs=${Date.now() - started}`);
      return { ...result, computer, ...(r.subject.remoteType ? { remoteType: r.subject.remoteType } : {}), ...(r.step ? { shown: true } : {}) };
    },

    onServerMessage(raw) {
      const msg = raw as { type?: unknown; features?: unknown; sessionId?: unknown; requestId?: unknown } | null | undefined;
      if (msg?.type === "dashboard_identity") {
        // Sent after the session registered, so the server knows this session again.
        supported = Array.isArray(msg.features) && msg.features.includes(CLI_SIGN_IN_FEATURE);
        if (supported) resume();
        return false;
      }
      if (typeof msg?.type !== "string" || !msg.type.startsWith("cli_sign_in_")) return false;
      if (running && msg.requestId === running.requestId && msg.sessionId === deps.sessionId()) onAnswer(running, msg as Parameters<typeof onAnswer>[1]);
      return true;
    },

    onClose() {
      supported = false;
      const r = running;
      if (!r) return;
      r.verdict?.(false);
      r.lost ??= setTimeout(() => stop(r, "lost"), CLI_SIGN_IN_LOST_MS);
    },

    async shutdown() {
      if (!running) return;
      const { finished } = running;
      stop(running, "shutdown");
      await finished;
    },
  };
}
