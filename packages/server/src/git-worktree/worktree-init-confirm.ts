/**
 * `worktree_init_confirm`: the only code path that records worktree-init trust
 * (change: worktree-init-confirm-over-ws, design D1-D6).
 *
 * Accepted only from an operator socket (live prompt capability AND operate tier), checked on receipt
 * and again right before the grant, so an agent that can call the HTTP API cannot approve its own hook.
 * It records trust and never runs the hook: the client asks for the run after `ok: true`.
 *
 * Every message with a usable `requestId` gets one `worktree_init_confirm_result` on the asking socket.
 * `not_operator` is decided before `cwd` is looked at, so that answer reveals nothing about the folder.
 */
import type {
  WorktreeInitConfirmCode,
  WorktreeInitConfirmMessage,
  WorktreeInitConfirmResultMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { admissionAllows, releaseAdmission } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import type { WebSocket } from "ws";
import { getPiTrustMirror } from "../access/pi-trust-mirror-service.js";
import { admitRouteCwd, type RouteAdmissionDeps } from "../lib/route-admission.js";
import { resolveConfigRootAsync } from "./git-operations.js";
import { redactGitText } from "./redact-git-text.js";
import { hookDefHash, readInitHook } from "./worktree-init.js";
import { recordTrust, type TrustScope } from "./worktree-init-trust.js";

/** The slice of `BrowserGateway` the handler needs. */
interface ConfirmGatewayPort {
  holdsLiveCapability(ws: WebSocket): boolean;
  isOperatorSocket(ws: WebSocket): boolean;
  sendToClient(ws: WebSocket, msg: WorktreeInitConfirmResultMessage): void;
}

export interface WorktreeInitConfirmOptions {
  gateway: ConfirmGatewayPort;
  /** Known folders + admission options, the same set as the git routes. */
  admission: RouteAdmissionDeps;
}

interface Outcome {
  code?: WorktreeInitConfirmCode;
  scope?: TrustScope;
  /** Set only once `cwd` was admitted. */
  configRoot?: string;
  /** Redacted text of a failed write. */
  reason?: string;
}

const MAX_REQUEST_ID_CHARS = 128;
const MAX_CWD_CHARS = 4096;
const MAX_HASH_CHARS = 128;

const boundedString = (v: unknown, max: number): v is string => typeof v === "string" && v !== "" && v.length <= max;

/** Omitted means `project`; anything but the two exact tokens is refused, never coerced to a longer trust. */
function parseScope(raw: unknown): TrustScope | undefined {
  if (raw === undefined) return "project";
  return raw === "session" || raw === "project" ? raw : undefined;
}

interface ConfirmRequest {
  cwd: string;
  hash: string;
  scope: TrustScope;
  piTrust?: boolean;
}

/** The validated message, or `undefined` for a malformed one. A non-boolean `piTrust` is ignored. */
function parseRequest(msg: WorktreeInitConfirmMessage): ConfirmRequest | undefined {
  const { cwd, hash } = msg;
  const scope = parseScope(msg.scope);
  if (!scope || !boundedString(hash, MAX_HASH_CHARS)) return undefined;
  if (!boundedString(cwd, MAX_CWD_CHARS) || cwd.includes("\0")) return undefined;
  return { cwd, hash, scope, piTrust: typeof msg.piTrust === "boolean" ? msg.piTrust : undefined };
}

/** Record the trust. Synchronous: nothing may run between the operator check and this. */
function grant(configRoot: string, hash: string, scope: TrustScope, piTrust: boolean | undefined): Outcome {
  const mirror = getPiTrustMirror();
  let recorded = false;
  const record = (): void => {
    recordTrust(configRoot, hash, scope, { strict: true });
    recorded = true;
  };
  try {
    if (scope === "project" && mirror) {
      mirror.grant("worktreeInit", configRoot, piTrust, record);
    } else {
      // "Until the dashboard restarts": the pi choice is held in memory with the entry, never written.
      if (scope === "session" && piTrust !== undefined) mirror?.live?.setChoice("worktreeInit", configRoot, piTrust);
      record();
    }
  } catch (err) {
    const reason = redactGitText(err, { root: configRoot });
    if (!recorded) return { code: "trust_not_recorded", scope, configRoot, reason };
    // The trust is stored; only the pi snapshot is stale, and the next mirror refresh rewrites it.
    console.warn(`[worktree-init] trust recorded, pi snapshot not rewritten: ${reason}`);
  }
  return { scope, configRoot };
}

export function createWorktreeInitConfirm({ gateway, admission }: WorktreeInitConfirmOptions) {
  // An open socket only: one the server is closing (a revoked device) keeps its capability until `close` fires.
  const accepts = (ws: WebSocket): boolean =>
    ws.readyState === ws.OPEN && gateway.holdsLiveCapability(ws) && gateway.isOperatorSocket(ws);

  /** `canonCwd` was admitted: compare the hook the user was shown with the current one, then grant. */
  async function confirmAdmitted(canonCwd: string, { hash, scope, piTrust }: ConfirmRequest, ws: WebSocket): Promise<Outcome> {
    const configRoot = await resolveConfigRootAsync(canonCwd);
    if (!configRoot) return { code: "no_hook", scope };
    const hook = readInitHook(configRoot);
    if (!hook) return { code: "no_hook", scope, configRoot };
    if (hookDefHash(hook) !== hash) return { code: "hash_mismatch", scope, configRoot };
    // The socket may have closed or lost its tier meanwhile. No `await` from here to the grant.
    if (!accepts(ws)) return { code: "not_operator", scope, configRoot };
    return grant(configRoot, hash, scope, piTrust);
  }

  async function decide(msg: WorktreeInitConfirmMessage, ws: WebSocket): Promise<Outcome> {
    if (!accepts(ws)) return { code: "not_operator" };
    const request = parseRequest(msg);
    if (!request) return { code: "bad_request" };
    const { cwd, scope } = request;
    let verdict: Awaited<ReturnType<typeof admitRouteCwd>>;
    try {
      verdict = await admitRouteCwd(cwd, admission);
    } catch {
      return { code: "cwd_admission_unavailable", scope };
    }
    if (verdict.kind === "indeterminate") return { code: "cwd_admission_unavailable", scope };
    if (verdict.kind !== "admit") return { code: "cwd_not_admitted", scope };
    try {
      if (!admissionAllows(verdict, cwd)) return { code: "cwd_not_admitted", scope };
      // The canonical path, as the run route resolves it: the trust keys must match.
      return await confirmAdmitted(verdict.token.canonCwd, request, ws);
    } finally {
      releaseAdmission(verdict.token);
    }
  }

  /** The handler. Resolves when answered; never rejects (the gateway does not await it). */
  return async function onConfirm(msg: WorktreeInitConfirmMessage, ws: WebSocket): Promise<void> {
    const requestId: unknown = msg?.requestId;
    if (!boundedString(requestId, MAX_REQUEST_ID_CHARS)) return; // no id to echo: nothing to answer
    let out: Outcome;
    try {
      out = await decide(msg, ws);
    } catch (err) {
      out = { code: "internal_error", reason: redactGitText(err) };
    }
    const { code, ...detail } = out;
    console.log(`[worktree-init] worktree_init.confirm ${JSON.stringify({ ok: !code, code, ...detail })}`);
    try {
      gateway.sendToClient(ws, { type: "worktree_init_confirm_result", requestId, ok: !code, ...(code ? { code } : {}) });
    } catch (err) {
      console.error(`[worktree-init] confirm answer not sent: ${redactGitText(err)}`);
    }
  };
}
