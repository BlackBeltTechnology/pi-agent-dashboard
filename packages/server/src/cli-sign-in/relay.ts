/**
 * Command-line sign-in relay: the server's in-memory road between a bridge that
 * signs a tool in and the browsers that show its card.
 *
 * Like the sudo relay (same audience and bridge-trust rules, one slot per session),
 * and unlike the `prompt_*` road, nothing is persisted. It keeps the current step for
 * browsers that connect later and the ending for 15 minutes. A pasted code or address
 * is forwarded inside one call and never kept.
 *
 *  - The audience is checked once, at `open`: a client must answer within 2 s, before
 *    any login starts. A later step is never refused for lack of a browser.
 *  - Every link is checked against the shared table again before it reaches a browser.
 *  - The first answer to a step wins. One that cannot be handed to the bridge opens the
 *    step again and its sender is told.
 *  - A lost session has 60 s to come back, then the card ends as failed.
 *
 * Logs carry event, request id and tool only.
 * See change: add-mid-turn-tool-oauth (D4).
 */
import type {
  CliSignInAbleBrowserMessage,
  CliSignInCancelBrowserMessage,
  CliSignInRenewBrowserMessage,
  CliSignInResponseBrowserMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import {
  CLI_SIGN_IN_ABLE_DEADLINE_MS,
  CLI_SIGN_IN_GH_SCOPES,
  CLI_SIGN_IN_KEEP_ENDED_MS,
  CLI_SIGN_IN_LOST_MS,
  CLI_SIGN_IN_MAX_VALUE_LENGTH,
  CLI_SIGN_IN_TOTAL_MS,
  type CliSignInEnding,
  type CliSignInStep,
  type CliSignInSubject,
  isAllowedSignInLink,
  isCliSignInRemoteType,
  isCliSignInTool,
} from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import type {
  CliSignInOpenMessage,
  CliSignInSettledMessage,
  CliSignInStepMessage,
  ServerToExtensionMessage,
} from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { isCallId, type SudoBrowserSeam } from "../sudo-credential/relay.js";

export interface CliSignInRelayDeps {
  browsers: SudoBrowserSeam;
  /** One frame to the session's bridge; false when it is not connected. */
  sendToBridge(sessionId: string, msg: ServerToExtensionMessage): boolean;
  isBridgeTrusted(sessionId: string): boolean;
}

type BridgeMessage = CliSignInOpenMessage | CliSignInStepMessage | CliSignInSettledMessage;
type BrowserMessage = CliSignInAbleBrowserMessage | CliSignInResponseBrowserMessage | CliSignInRenewBrowserMessage | CliSignInCancelBrowserMessage;

export interface CliSignInRelay {
  handleBridgeMessage(sessionId: string, msg: BridgeMessage): void;
  handleBrowserMessage(socket: object, msg: BrowserMessage): void;
  /** Called when a session starts or stops waiting for its user, also when a lost session's time is up. */
  onWaitingChange?: (sessionId: string, waiting: boolean) => void;
  /** A step is on the card and the user has to act. */
  isWaiting(sessionId: string): boolean;
  /** A socket just subscribed: the current step, or how the last sign-in ended. */
  replayTo(socket: object, sessionId: string): void;
  onBridgeDisconnect(sessionId: string): void;
  onSessionEnded(sessionId: string): void;
  dispose(): void;
}

interface Live {
  requestId: string;
  subject: CliSignInSubject;
  /** False until a browser said it can show the card. */
  open: boolean;
  step?: CliSignInStep;
  /** When `step` arrived: its `remainingMs` counts from here. */
  stepAt: number;
  answered: boolean;
  /** Waits for a browser while opening, for the bridge while it is away. */
  timer?: ReturnType<typeof setTimeout>;
}
interface Ended {
  requestId: string;
  subject: CliSignInSubject;
  ending: CliSignInEnding;
  account?: string;
  at: number;
}

const ENDINGS: readonly unknown[] = ["signed_in", "cancelled", "expired", "failed"];
const ERRORS: readonly unknown[] = ["refused-code", "wrong-address", "not-sent"];

const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Only known fields go on: a browser never sees anything else a bridge sent. */
function subjectOf(raw: unknown): CliSignInSubject | undefined {
  const { tool, computer, remoteType, callId } = record(raw);
  if (!isCliSignInTool(tool) || !text(computer, 255)) return undefined;
  const subject = { tool, computer, ...(text(callId, 1_024) ? { callId } : {}) };
  if (tool === "rclone") return isCliSignInRemoteType(remoteType) ? { ...subject, remoteType } : undefined;
  return subject;
}

const hasLink = (kind: unknown): kind is "code" | "link" | "pasted-code" | "pasted-address" =>
  kind === "code" || kind === "link" || kind === "pasted-code" || kind === "pasted-address";

function stepOf(raw: unknown, subject: CliSignInSubject): CliSignInStep | undefined {
  const { step, kind, link, code, scopes, account, error, remainingMs } = record(raw);
  if (!Number.isInteger(step) || (step as number) < 1 || typeof remainingMs !== "number" || !Number.isFinite(remainingMs)) return undefined;
  const base = { step: step as number, remainingMs: Math.min(CLI_SIGN_IN_TOTAL_MS, Math.max(0, remainingMs)) };
  const known = Array.isArray(scopes) ? CLI_SIGN_IN_GH_SCOPES.filter((s) => scopes.includes(s)) : [];
  const asked = { ...(known.length > 0 ? { scopes: known } : {}), ...(text(account, 254) ? { account } : {}) };
  if (kind === "timed-out") return { ...base, kind, ...asked };
  if (!hasLink(kind) || !isAllowedSignInLink(subject.tool, link, subject.remoteType)) return undefined;
  if (kind === "code" && !(typeof code === "string" && /^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(code))) return undefined;
  return {
    ...base,
    kind,
    ...asked,
    link: link as string,
    ...(kind === "code" ? { code: code as string } : {}),
    ...(ERRORS.includes(error) ? { error: error as NonNullable<CliSignInStep["error"]> } : {}),
  };
}

export function createCliSignInRelay(deps: CliSignInRelayDeps): CliSignInRelay {
  const { browsers } = deps;
  const live = new Map<string, Live>();
  const ended = new Map<string, Ended>();

  const log = (event: string, requestId: string, tool?: string): void => {
    console.log(`[cli-sign-in] ${event} request=${requestId}${tool ? ` tool=${tool}` : ""}`);
  };
  const toBrowser = (socket: object, msg: ServerToBrowserMessage): boolean => {
    try {
      return browsers.send(socket, msg) !== false;
    } catch {
      return false;
    }
  };
  const toAll = (sessionId: string, msg: ServerToBrowserMessage): void => {
    for (const socket of browsers.audience(sessionId)) toBrowser(socket, msg);
  };
  const toBridge = (sessionId: string, msg: ServerToExtensionMessage): boolean => {
    try {
      return deps.sendToBridge(sessionId, msg) !== false;
    } catch {
      return false;
    }
  };
  const verdict = (sessionId: string, requestId: string, type: "cli_sign_in_ready" | "cli_sign_in_refused"): void => {
    toBridge(sessionId, { type, sessionId, requestId });
  };

  const wait = (slot: Live, ms: number, then: () => void): void => {
    clearTimeout(slot.timer);
    slot.timer = setTimeout(then, ms);
    slot.timer.unref?.();
  };
  const stepMessage = (sessionId: string, slot: Live, step: CliSignInStep): ServerToBrowserMessage => ({
    type: "cli_sign_in_step",
    sessionId,
    requestId: slot.requestId,
    subject: slot.subject,
    step: { ...step, remainingMs: Math.max(0, step.remainingMs - (Date.now() - slot.stepAt)) },
    ...(slot.answered ? { answered: true as const } : {}),
  });
  const settledMessage = (sessionId: string, { at: _at, ...e }: Ended): ServerToBrowserMessage => ({ type: "cli_sign_in_settled", sessionId, ...e });

  /** Ends the card in every browser; without a step there is no card. */
  const finish = (sessionId: string, slot: Pick<Live, "requestId" | "subject">, ending: CliSignInEnding, account?: string): void => {
    const entry: Ended = { requestId: slot.requestId, subject: slot.subject, ending, ...(account ? { account } : {}), at: Date.now() };
    for (const [id, e] of ended) if (Date.now() - e.at >= CLI_SIGN_IN_KEEP_ENDED_MS) ended.delete(id);
    ended.set(sessionId, entry);
    log(`ended ending=${ending}`, slot.requestId, slot.subject.tool);
    toAll(sessionId, settledMessage(sessionId, entry));
  };
  const drop = (sessionId: string, ending?: CliSignInEnding): void => {
    const slot = live.get(sessionId);
    if (!slot) return;
    clearTimeout(slot.timer);
    live.delete(sessionId);
    if (ending && slot.step) finish(sessionId, slot, ending);
    if (slot.step) relay.onWaitingChange?.(sessionId, false);
  };

  function open(sessionId: string, msg: CliSignInOpenMessage): void {
    const { requestId } = msg;
    const subject = subjectOf(msg.subject);
    if (live.get(sessionId)?.requestId !== requestId) drop(sessionId, "failed"); // an older sign-in nobody will finish
    if (!subject || !deps.isBridgeTrusted(sessionId)) {
      drop(sessionId, "failed");
      log("refused cause=untrusted", requestId);
      return verdict(sessionId, requestId, "cli_sign_in_refused");
    }
    const slot: Live = { requestId, subject, open: msg.resumed === true, stepAt: Date.now(), answered: false };
    const before = live.get(sessionId);
    clearTimeout(before?.timer);
    if (slot.open && before?.step) Object.assign(slot, { step: before.step, stepAt: before.stepAt });
    live.set(sessionId, slot);
    log(slot.open ? "resumed" : "open", requestId, subject.tool);
    if (slot.open) return;
    const refuse = (): void => {
      if (live.get(sessionId) !== slot || slot.open) return;
      drop(sessionId);
      log("refused cause=nobody", requestId, subject.tool);
      verdict(sessionId, requestId, "cli_sign_in_refused");
    };
    const audience = browsers.audience(sessionId);
    if (audience.length === 0) return refuse();
    wait(slot, CLI_SIGN_IN_ABLE_DEADLINE_MS, refuse);
    for (const socket of audience) toBrowser(socket, { type: "cli_sign_in_open", sessionId, requestId });
  }

  function step(sessionId: string, msg: CliSignInStepMessage): void {
    const slot = live.get(sessionId);
    if (!slot?.open || slot.requestId !== msg.requestId) return;
    const checked = stepOf(msg.step, slot.subject);
    if (!checked) {
      drop(sessionId, "failed");
      log("refused cause=step", msg.requestId, slot.subject.tool);
      return verdict(sessionId, msg.requestId, "cli_sign_in_refused");
    }
    const waited = slot.step !== undefined;
    Object.assign(slot, { step: checked, stepAt: Date.now(), answered: false });
    toAll(sessionId, stepMessage(sessionId, slot, checked));
    if (!waited) relay.onWaitingChange?.(sessionId, true);
  }

  function settled(sessionId: string, msg: CliSignInSettledMessage): void {
    const slot = live.get(sessionId);
    const current = slot?.requestId === msg.requestId;
    if (!deps.isBridgeTrusted(sessionId) || !ENDINGS.includes(msg.ending)) return current ? drop(sessionId, "failed") : undefined;
    const subject = current ? slot.subject : subjectOf(msg.subject);
    if (current) drop(sessionId);
    // Without a slot the server restarted, or gave the card up after 60 s: the bridge knows better.
    if (!msg.shown || !subject) return;
    finish(sessionId, { requestId: msg.requestId, subject }, msg.ending, text(msg.account, 254) ? msg.account : undefined);
  }

  /** The user's answer to the current step, handed on at most once. */
  function answer(socket: object, msg: CliSignInResponseBrowserMessage | CliSignInRenewBrowserMessage): void {
    const { sessionId, requestId } = msg;
    const slot = live.get(sessionId);
    if (!slot?.step || slot.requestId !== requestId || slot.step.step !== msg.step || slot.answered) return;
    const renew = msg.type === "cli_sign_in_renew";
    if (renew !== (slot.step.kind === "timed-out")) return;
    if (!renew && !(slot.step.kind.startsWith("pasted") && typeof msg.value === "string" && msg.value !== "")) return;
    if (!renew && msg.value.length > CLI_SIGN_IN_MAX_VALUE_LENGTH) {
      const error = slot.step.kind === "pasted-code" ? "refused-code" : "wrong-address";
      toBrowser(socket, stepMessage(sessionId, slot, { ...slot.step, error }));
      return;
    }
    // Trust can be lost while the card is open: checked again right before a value goes on.
    if (!deps.isBridgeTrusted(sessionId)) {
      drop(sessionId, "failed");
      return verdict(sessionId, requestId, "cli_sign_in_refused");
    }
    slot.answered = toBridge(
      sessionId,
      renew ? { type: "cli_sign_in_renew", sessionId, requestId, step: msg.step } : { type: "cli_sign_in_response", sessionId, requestId, step: msg.step, value: msg.value },
    );
    if (!slot.answered) toBrowser(socket, stepMessage(sessionId, slot, { ...slot.step, error: "not-sent" }));
    log(slot.answered ? "answered" : "not-sent", requestId, slot.subject.tool);
  }

  const relay: CliSignInRelay = {
    handleBridgeMessage(sessionId, msg) {
      if (!isCallId(msg.requestId)) return;
      if (msg.type === "cli_sign_in_open") open(sessionId, msg);
      else if (msg.type === "cli_sign_in_step") step(sessionId, msg);
      else settled(sessionId, msg);
    },

    handleBrowserMessage(socket, msg) {
      const slot = typeof msg.sessionId === "string" ? live.get(msg.sessionId) : undefined;
      if (!slot || slot.requestId !== msg.requestId || !browsers.canAnswer(socket)) return;
      if (msg.type === "cli_sign_in_able") {
        if (slot.open) return;
        slot.open = true;
        clearTimeout(slot.timer);
        verdict(msg.sessionId, slot.requestId, "cli_sign_in_ready");
      } else if (msg.type === "cli_sign_in_cancel") {
        const sent = toBridge(msg.sessionId, { type: "cli_sign_in_cancel", sessionId: msg.sessionId, requestId: slot.requestId });
        if (!sent && slot.step) toBrowser(socket, stepMessage(msg.sessionId, slot, { ...slot.step, error: "not-sent" }));
      } else answer(socket, msg);
    },

    replayTo(socket, sessionId) {
      if (!browsers.canAnswer(socket)) return;
      const slot = live.get(sessionId);
      const last = ended.get(sessionId);
      if (slot?.step) toBrowser(socket, stepMessage(sessionId, slot, slot.step));
      else if (slot && !slot.open) toBrowser(socket, { type: "cli_sign_in_open", sessionId, requestId: slot.requestId });
      else if (!slot && last && Date.now() - last.at < CLI_SIGN_IN_KEEP_ENDED_MS) toBrowser(socket, settledMessage(sessionId, last));
    },

    isWaiting: (sessionId) => live.get(sessionId)?.step !== undefined,

    onBridgeDisconnect(sessionId) {
      const slot = live.get(sessionId);
      if (!slot) return;
      if (!slot.open) return drop(sessionId); // the bridge gives up too
      wait(slot, CLI_SIGN_IN_LOST_MS, () => live.get(sessionId) === slot && drop(sessionId, "failed"));
    },

    onSessionEnded: (sessionId) => drop(sessionId, "cancelled"),

    dispose() {
      for (const slot of live.values()) clearTimeout(slot.timer);
      live.clear();
      ended.clear();
    },
  };
  return relay;
}
