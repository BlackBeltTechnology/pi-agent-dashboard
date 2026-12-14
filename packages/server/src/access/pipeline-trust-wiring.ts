/**
 * Wires the pipeline-trust registry to the browser gateway (change: dashboard-grant-pipeline-trust,
 * design D2/D3; tasks 2.3, 3.2 handler logic).
 *
 * - Delivery: `pipeline_trust_request` and `pipeline_trust_state` go ONLY to operator sockets (live
 *   capability AND operate tier) via `sendToOperators`, never `broadcastToAll`. The ladder's
 *   `operatorCount` is that same set. Both are driven by `registry.onChange` (a `created` event, and
 *   every terminal transition) so HTTP, WebSocket, observer and native settles all announce alike.
 * - `onOpen(msg, ws)` — the `pipeline_trust_open` handler ("Review & trust"): drops a socket without a
 *   live capability + operate tier (counted), validates, admits `cwd` (`admitRouteCwd`; token released
 *   in `finally`), creates a human-origin (`ws`) request and answers the asking socket with
 *   `pipeline_trust_reply {clientRequestId, ok, code?}`. A repeat open of a pending request re-sends it
 *   to that socket only.
 * - `onResponse(msg, ws)` — the `pipeline_trust_response` handler: same drop rule; `deny` ends the
 *   request, `approve` runs the registry's D3 order (pending → ladder → native-only → phrase →
 *   re-admit + re-resolve → `recordTrust`); the asking socket gets `pipeline_trust_reply {id, ok, code?}`.
 * - `snapshot()` — the pending requests as `pipeline_trust_request` messages, for the gateway to send
 *   to a socket that was just issued a prompt capability (a reloaded tab gets its dialog back).
 * - `readmit` (registry dep) re-admits a stored `projectRoot` through the same admission guard.
 *
 * Kept out of `server.ts` so the same wiring is exercised against a real gateway. `server.ts` registers
 * the two handlers (literal `registerHandler` calls) and `setCapabilitySnapshot(snapshot)`: see `InstalledPipelineTrust`.
 */

import type {
  PipelineTrustCode,
  PipelineTrustOpenMessage,
  PipelineTrustReplyMessage,
  PipelineTrustRequestMessage,
  PipelineTrustResponseMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { admissionAllows, releaseAdmission } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import type { WebSocket } from "ws";
import { admitRouteCwd, type RouteAdmissionDeps } from "../lib/route-admission.js";
import {
  type PipelineTrustDeps,
  type PipelineTrustRefusal,
  PipelineTrustRegistry,
  type PipelineTrustView,
} from "./pipeline-trust-registry.js";

/** The slice of `BrowserGateway` the wiring needs. */
export interface PipelineTrustGatewayPort {
  holdsLiveCapability(ws: WebSocket): boolean;
  isOperatorSocket(ws: WebSocket): boolean;
  operatorSocketCount(): number;
  sendToOperators(msg: ServerToBrowserMessage): number;
  /** Requester-scoped delivery (the reply to an open / response). */
  sendToClient(ws: WebSocket, msg: ServerToBrowserMessage): void;
}

export interface InstallPipelineTrustOptions {
  gateway: PipelineTrustGatewayPort;
  /** Known folders + admission options: used for `pipeline_trust_open` and the approve-time re-admit. */
  admission: RouteAdmissionDeps;
  /** Registry deps; `ladder.operatorCount` and `readmit` are supplied here. */
  deps: Omit<PipelineTrustDeps, "ladder" | "readmit"> & {
    ladder: Omit<PipelineTrustDeps["ladder"], "operatorCount">;
  };
}

export interface InstalledPipelineTrust {
  registry: PipelineTrustRegistry;
  /**
   * The `pipeline_trust_open` handler. NOT registered by this module: `server.ts` registers it
   * (`registerHandler("pipeline_trust_open", pipelineTrust.onOpen)`; the bus-client verb-completeness test
   * scans that literal call). The ws tier (`operate`) and classification exist (task 3.1).
   */
  onOpen(msg: PipelineTrustOpenMessage, ws: WebSocket): void;
  /** The `pipeline_trust_response` handler; registered by the gateway side like `onOpen`. */
  onResponse(msg: PipelineTrustResponseMessage, ws: WebSocket): void;
  /** Pending requests as the messages to send to a socket just issued a capability (oldest first). */
  snapshot(): PipelineTrustRequestMessage[];
  /** Unsubscribe from the registry and clear its observer timer (shutdown, tests). */
  dispose(): void;
}

const MAX_CLIENT_REQUEST_ID_CHARS = 128;
const MAX_CWD_CHARS = 4096;

/** `pipeline_trust_request` carries exactly the payload fields (never the lifecycle / origin of the stored view). */
function toRequestMessage(r: PipelineTrustView): PipelineTrustRequestMessage {
  return {
    type: "pipeline_trust_request",
    id: r.id,
    projectRoot: r.projectRoot,
    mainRoot: r.mainRoot,
    commandsHash: r.commandsHash,
    lines: [...r.lines],
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    nativeOnly: r.nativeOnly,
  };
}

export function installPipelineTrust({ gateway, admission, deps }: InstallPipelineTrustOptions): InstalledPipelineTrust {
  /** Re-admit a stored `projectRoot` (the token is released at once: the registry only needs the verdict). */
  const readmit = async (projectRoot: string): Promise<boolean> => {
    const verdict = await admitRouteCwd(projectRoot, admission);
    if (verdict.kind !== "admit") return false;
    try {
      return admissionAllows(verdict, projectRoot);
    } finally {
      releaseAdmission(verdict.token);
    }
  };

  const registry = new PipelineTrustRegistry({
    ...deps,
    ladder: { ...deps.ladder, operatorCount: () => gateway.operatorSocketCount() },
    readmit,
  });

  const unsubscribe = registry.onChange((e) => {
    if (e.type === "created") gateway.sendToOperators(toRequestMessage(e.request));
    else gateway.sendToOperators({ type: "pipeline_trust_state", id: e.id, state: e.state });
  });

  /** An operator socket: live capability AND operate tier. Anything else is dropped (and counted). */
  const accepts = (ws: WebSocket): boolean => {
    if (!gateway.holdsLiveCapability(ws)) {
      registry.recordDroppedResponse();
      return false;
    }
    return gateway.isOperatorSocket(ws);
  };

  const reply = (ws: WebSocket, msg: Omit<PipelineTrustReplyMessage, "type">): void => {
    gateway.sendToClient(ws, { type: "pipeline_trust_reply", ...msg });
  };
  const refusal = (ws: WebSocket, ids: Pick<PipelineTrustReplyMessage, "clientRequestId" | "id">, code: PipelineTrustCode): void => {
    reply(ws, { ...ids, ok: false, code });
  };

  /** Admit `msg.cwd`, create a human-origin request and answer the asking socket; the token is released in `finally`. */
  async function create(msg: PipelineTrustOpenMessage, ws: WebSocket): Promise<void> {
    const ids = { clientRequestId: msg.clientRequestId };
    let verdict: Awaited<ReturnType<typeof admitRouteCwd>>;
    try {
      verdict = await admitRouteCwd(msg.cwd, admission);
    } catch {
      return refusal(ws, ids, "cwd_admission_unavailable");
    }
    if (verdict.kind === "indeterminate") return refusal(ws, ids, "cwd_admission_unavailable");
    if (verdict.kind !== "admit" || !admissionAllows(verdict, msg.cwd)) return refusal(ws, ids, "cwd_not_admitted");
    try {
      const out = await registry.create({ origin: "ws", canonCwd: verdict.token.canonCwd });
      if (!out.ok) return refusal(ws, ids, out.code);
      // A repeat open of a pending request: the asking tab gets the dialog again (others already have it).
      if (!out.created) gateway.sendToClient(ws, toRequestMessage(out.request));
      reply(ws, { ...ids, id: out.request.id, ok: true });
    } finally {
      releaseAdmission(verdict.token);
    }
  }

  const onOpen = (msg: PipelineTrustOpenMessage, ws: WebSocket): void => {
    if (!accepts(ws)) return;
    const id = typeof msg?.clientRequestId === "string" ? msg.clientRequestId : "";
    if (id === "" || id.length > MAX_CLIENT_REQUEST_ID_CHARS) return; // no id to echo: nothing to answer
    if (typeof msg.cwd !== "string" || msg.cwd === "" || msg.cwd.length > MAX_CWD_CHARS || msg.cwd.includes("\0")) {
      return refusal(ws, { clientRequestId: id }, "invalid_request");
    }
    create(msg, ws).catch((err: unknown) => {
      console.error(`[pipeline-trust] open failed: ${(err as Error)?.message ?? err}`);
      refusal(ws, { clientRequestId: id }, "cwd_admission_unavailable");
    });
  };

  const settled = (ws: WebSocket, id: string, out: { ok: true } | PipelineTrustRefusal): void => {
    if (out.ok) reply(ws, { id, ok: true });
    else refusal(ws, { id }, out.code);
  };

  const onResponse = (msg: PipelineTrustResponseMessage, ws: WebSocket): void => {
    if (!accepts(ws)) return;
    const id = typeof msg?.id === "string" ? msg.id : "";
    if (id === "" || (msg.decision !== "approve" && msg.decision !== "deny")) return;
    if (msg.decision === "deny") return settled(ws, id, registry.deny(id, "ws"));
    registry
      .approve(id, typeof msg.phrase === "string" ? msg.phrase : "", "ws")
      .then((out) => settled(ws, id, out))
      .catch((err: unknown) => {
        console.error(`[pipeline-trust] approve failed: ${(err as Error)?.message ?? err}`);
        refusal(ws, { id }, "write_failed");
      });
  };

  return {
    registry,
    onOpen,
    onResponse,
    snapshot: () => registry.pendingSnapshot().map((p) => ({ type: "pipeline_trust_request", ...p })),
    dispose() {
      unsubscribe();
      registry.dispose();
    },
  };
}
