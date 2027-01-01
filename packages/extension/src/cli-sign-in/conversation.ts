/**
 * The part of a sign-in the user sees: start the login, show its step, pass the
 * answer on, start again when the tool needs it. Returns when the login succeeded;
 * any other end throws `Ended`. Every login it starts is stopped before it goes on.
 *
 * See change: add-mid-turn-tool-oauth (D2, D3, D5, D9).
 */
import {
  CLI_SIGN_IN_MAX_VALUE_LENGTH,
  type CliSignInOutcome,
  type CliSignInRemoteType,
  type CliSignInStep,
  type CliSignInStepError,
  isAllowedSignInLink,
} from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { askLoopback, checkPastedAddress } from "./address.js";
import type { FoundStep, SignInRequest, ToolEntry } from "./entries.js";
import { after, type Deferred, deferred, type StartOptions, startTool, type ToolProcess } from "./login-process.js";

export type SignInInput = { step: number; value: string } | { step: number; renew: true };

export interface SignInResult {
  outcome: CliSignInOutcome;
  account?: string;
  /** Why a request was refused; written here, never by the tool. */
  message?: string;
}

/** Ends the sign-in from anywhere inside it. */
export class Ended extends Error {
  readonly result: SignInResult;
  constructor(outcome: CliSignInOutcome, message?: string) {
    super(outcome);
    this.result = { outcome, ...(message ? { message } : {}) };
  }
}
export function end(outcome: CliSignInOutcome, message?: string): never {
  throw new Ended(outcome, message);
}

export interface ConversationDeps {
  entry: ToolEntry;
  request: SignInRequest;
  remoteType: CliSignInRemoteType | undefined;
  login: StartOptions;
  totalMs: number;
  firstStepMs: number;
  /** Port of rclone's own page. */
  rclonePort: number;
  /** How long a stopped login may take to end by itself. */
  graceMs: () => number;
  showStep: (step: CliSignInStep) => void;
  onInput: (handler: (input: SignInInput) => void) => void;
  /** Rejects with `Ended` when the sign-in is stopped from outside. */
  stopped: Promise<never>;
  /** Called with the process id of every login, and with undefined after it was stopped. */
  onLogin: (pid: number | undefined) => Promise<void>;
}

/** A tool that gives up this close to the end has expired; a new link would not help. */
const NEAR_END_MS = 30_000;
const PORT_TAKEN = /address already in use|EADDRINUSE|Only one usage of each socket address/i;
/** What a provider's page shows as a code: one line without spaces or control characters. */
const ONE_WORD = /^[\x21-\x7e]+$/;

type Until = <T>(p: Promise<T>) => Promise<T>;

export async function converse(deps: ConversationDeps): Promise<void> {
  const { entry, request } = deps;
  const deadline = Date.now() + deps.totalMs;
  const total = after(deps.totalMs);
  const expired = total.done.then(() => end("expired"));
  expired.catch(() => {}); // races only
  const unlessOver: Until = (p) => Promise.race([p, deps.stopped, expired]);

  let current = 0;
  let answered = 0;
  let answer: Deferred<SignInInput> = deferred();
  deps.onInput((input) => {
    // One answer per step; a late one to an older step is dropped.
    if (input.step !== current || current === answered) return;
    answered = current;
    answer.resolve(input);
  });
  const show = (step: Pick<CliSignInStep, "kind" | "link" | "code" | "error">, until: number): void => {
    current++;
    answer = deferred();
    deps.showStep({
      step: current,
      ...step,
      ...(request.scopes ? { scopes: request.scopes } : {}),
      ...(request.account ? { account: request.account } : {}),
      remainingMs: Math.max(0, Math.min(deadline, until) - Date.now()),
    });
  };

  /** One login from its first step to its exit; resolves whether the user's answer was passed on. */
  const talk = async (login: ToolProcess, error: CliSignInStepError | undefined): Promise<{ code: number | null; submitted: boolean }> => {
    const found = await unlessOver(firstStep(login, deps, unlessOver));
    const until = entry.ownLimitMs ? Date.now() + entry.ownLimitMs : deadline;
    const showFound = (e?: CliSignInStepError): void => show({ kind: entry.kind, ...found, ...(e ? { error: e } : {}) }, until);
    showFound(error);
    const exit = login.exited.then((code) => ({ code }));
    for (;;) {
      const event = await unlessOver(Promise.race([exit, answer.promise]));
      if ("code" in event) return { ...event, submitted: false };
      const problem = "value" in event ? await unlessOver(passOn(event.value, entry, found.link, login)) : undefined;
      if (!problem) return { ...(await unlessOver(exit)), submitted: true };
      showFound(problem);
    }
  };

  /** After a login that did not succeed: the error for the next one, or the end of the sign-in. */
  const next = async (login: ToolProcess, submitted: boolean): Promise<CliSignInStepError | undefined> => {
    const { stdout, stderr } = login.output();
    const text = `${stdout}\n${stderr}`;
    if (entry.gaveUp?.test(text)) {
      if (deadline - Date.now() <= Math.min(NEAR_END_MS, deps.totalMs / 2)) end("expired");
      show({ kind: "timed-out" }, deadline);
      await unlessOver(answer.promise); // any answer to this step asks for a new link
      return undefined;
    }
    if (PORT_TAKEN.test(text)) end("port_in_use");
    // gcloud ends after a refused code, so the retry needs a new link.
    if (submitted && entry.kind === "pasted-code") return "refused-code";
    return end("failed");
  };

  let error: CliSignInStepError | undefined;
  try {
    for (;;) {
      const login = startTool(deps.login);
      try {
        await deps.onLogin(login.pid);
        const { code, submitted } = await talk(login, error);
        if (code === 0) return;
        error = await next(login, submitted);
      } finally {
        await login.stop(deps.graceMs());
        await deps.onLogin(undefined);
      }
    }
  } finally {
    total.clear();
  }
}

/** Gives the user's answer to the tool; the error when it was not taken. */
async function passOn(value: string, entry: ToolEntry, link: string, login: ToolProcess): Promise<CliSignInStepError | undefined> {
  const text = value.trim();
  if (entry.kind === "pasted-code") {
    if (!ONE_WORD.test(text) || text.length > CLI_SIGN_IN_MAX_VALUE_LENGTH) return "refused-code";
    login.write(`${text}\n`);
    return undefined;
  }
  const target = checkPastedAddress(text, link);
  if (!target) return "wrong-address";
  return (await askLoopback(target)) ? undefined : "not-sent";
}

async function firstStep(login: ToolProcess, deps: ConversationDeps, unlessOver: Until): Promise<FoundStep> {
  const limit = after(deps.firstStepMs);
  const exited = login.exited.then(() => "exited" as const);
  try {
    for (;;) {
      const more = login.more();
      const { stdout, stderr } = login.output();
      const found = deps.entry.findStep(stdout, stderr);
      if (found) return await checkedStep(found, deps);
      const event = await unlessOver(Promise.race([more, exited, limit.done]));
      if (event === "time") end("start_timeout");
      if (event === "exited") end(PORT_TAKEN.test(`${stdout}\n${stderr}`) ? "port_in_use" : "failed");
    }
  } finally {
    limit.clear();
  }
}

/** The step as it may be shown: only a link of the tool's own provider. */
async function checkedStep(found: FoundStep | "unexpected", { entry, request, remoteType, rclonePort }: ConversationDeps): Promise<FoundStep> {
  if (found === "unexpected") return end("unexpected_output");
  const link = entry.localLink ? await behindLocalLink(found.link, rclonePort) : found.link;
  if (!link || !isAllowedSignInLink(request.tool, link, remoteType)) return end("unexpected_output");
  return { ...found, link };
}

/** rclone prints an address on its own computer; a remote browser needs the provider's page behind it. */
async function behindLocalLink(link: string, port: number): Promise<string | undefined> {
  const path = new RegExp(`^http://127\\.0\\.0\\.1:${port}(/auth\\?state=[\\w-]+)$`).exec(link)?.[1];
  return path ? (await askLoopback({ port, path }))?.location : undefined;
}
