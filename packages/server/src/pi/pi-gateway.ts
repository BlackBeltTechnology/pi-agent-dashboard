/**
 * Pi Gateway - WebSocket server for bridge extension connections.
 */

import { contextBreakdownWithinSize, isValidContextBreakdown } from "@blackbelt-technology/pi-dashboard-shared/context-breakdown.js";
import type http from "node:http";
import type { IncomingMessage } from "node:http";
import type { KillFn } from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";
import type { ExtensionToServerMessage, ServerToExtensionMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { WebSocket, WebSocketServer } from "ws";
import { auditPrefix } from "../auth/audit-log.js";
import type { LocalCredentialVerifier } from "../auth/local-credential.js";
import { isProvenTls } from "../auth/proven-tls.js";
import type { TicketConsumption } from "../auth/ws-ticket.js";
import { btwSendRefusal } from "../btw-gate.js";
import { closeDeviceSockets } from "../pairing/ws-tier-gate.js";
import { classifyCarrierLoss } from "../session/death-reason.js";
import { createHostPressureTracker, type HostPressure } from "../session/host-pressure-tracker.js";
import { normalizeCapabilities, normalizeUsageSeed, type SessionManager } from "../session/memory-session-manager.js";
import { isNonLocalTarget, type PidTarget, resolvePidTarget, type ServerPidContext, sanitizePidNamespace } from "../session/pid-target.js";
import { getServerPidContext } from "../session/server-pid-context.js";
import { attributeOrigin, UNATTRIBUTED_REMOTE } from "../session/session-origin.js";
import { getSpawnRegisterWatchdog } from "../spawn-process/spawn-register-watchdog.js";
import type { BridgeChannel } from "./bridge-channel.js";
import {
  CONTENTION_PROBE_WINDOW,
  type ContentionTracker,
  createContentionTracker,
  decideClaim,
  formatContentionLine,
  formatOriginRefusalLine,
  formatPid,
  isPlaceholderRecord,
  isSocketAlive,
  originClass,
  originMismatch,
  type ProbeableSocket,
  resolveProbe,
} from "./bridge-contention.js";
import { decideBridgeUpgrade, isLoopbackAddress } from "./bridge-upgrade-auth.js";
import { bindGatewaySocket, unbindGatewaySocket } from "./gateway-socket-bind.js";
import { createProvisionalRegistry } from "./provisional-registration.js";

/**
 * How many times a contended claim may be re-decided when the routing entry's
 * holder changes mid-probe. Each retry REQUIRES an observed holder change, so
 * this cannot spin against a stable incumbent.
 * See change: fix-duplicate-bridge-registration.
 */
const MAX_CLAIM_ATTEMPTS = 3;

/** A socket is closed after this many origin-refused first frames (anti id-probing). */
const MAX_ORIGIN_REFUSED_FIRST_FRAMES = 3;

export const HEARTBEAT_TIMEOUT = 180_000;
export const WS_PING_INTERVAL = 60_000;
const HANDLER_ERROR_WINDOW_MS = 5_000;

/**
 * Error name and stack frames, without the message: messages quote their input
 * (`Cannot use 'in' operator … in <frame>`), which would put chat content in the
 * log. A stack that does not carry the message verbatim yields the name only.
 */
function errorSite(err: unknown): string {
  if (!(err instanceof Error)) return "non-Error thrown";
  const name = /^\w{1,64}$/.test(err.name) ? err.name : "Error";
  const stack = String(err.stack ?? "");
  const at = stack.indexOf(err.message);
  if (at < 0) return name;
  const frames = stack.slice(at + err.message.length).split("\n").filter((l) => /^\s+at /.test(l));
  return [name, ...frames.slice(0, 8)].join("\n");
}
export { CONTENTION_PROBE_WINDOW };

/**
 * The SENDING socket's own origin and admission channel, handed to `onEvent` for
 * `plugin_request` and `sessions_list` only. Never the session record's origin
 * or `channelOf(sessionId)`, which follow the routing entry / the victim's record.
 * See change: harden-bridge-session-claim (D3).
 */
export interface GatewayConn {
  originDeviceId?: string;
  channel: BridgeChannel;
}

export interface PiGatewayOptions {
  heartbeatTimeout?: number;
  pingInterval?: number;
  /**
   * Authorisation for TCP bridge upgrades (D10b, task 6.3). Omitted, the TCP
   * listener keeps its historical accept-anything behaviour — which is
   * exactly what makes the container's `0.0.0.0` default indefensible, so
   * production wiring always supplies it.
   */
  bridgeAuth?: {
    consumeTicket: (ticket: string | null | undefined) => TicketConsumption;
    /** `true` once the D10b deprecation window has closed. */
    requireTicketOnLoopback?: boolean;
    /**
     * Local-credential verifier: stamps the per-request verdict (proof /
     * legacy / absent / invalid) and mints the server counter-proof for a
     * verified proof. Without it there is no verdict and no counter-proof, so
     * marked bridges refuse (fail closed). See change: loopback-credential-proof (D5).
     */
    verifyCredential?: LocalCredentialVerifier;
    log?: (msg: string) => void;
  };
  /** Bounded window the contention probe waits for the incumbent's pong. */
  contentionProbeWindow?: number;
  /** TTL for provisional registrations; test seam for the 30s default. */
  provisionalTtlMs?: number;
  /**
   * Test seam: the peer address the origin gate sees. Every test peer is
   * loopback (and therefore local), so without this the remote branch of the
   * gate is unreachable from a test — which is precisely how it shipped inert.
   */
  peerAddressForTest?: string;
  /**
   * This dashboard's persistent instance id, returned to a bridge opening a
   * provisional registration so it can verify the target's identity before
   * committing a move (D11/D14, task 9.7).
   */
  instanceId?: string;
  /** The server's pid namespace (test seam; default computed once). See change: scope-pids-to-namespace. */
  pidContext?: ServerPidContext;
  /** Test seam: the liveness probe's `kill` used by carrier-loss classification. */
  carrierLossKill?: KillFn;
  /**
   * Fires on a host-pressure TRANSITION for a session (`null` = recovered).
   * The gateway owns the last-frame fact; the dashboard server turns the
   * verdict into a session row update + browser broadcast.
   * See change: fix-false-unresponsive-badge.
   */
  onHostPressure?: (sessionId: string, pressure: HostPressure | null) => void;
  /** Test seams for the pressure thresholds. */
  hostPressureDegradedMs?: number;
  hostPressureUnresponsiveMs?: number;
  /**
   * Fires whenever the routing entry for a session changes to a (possibly different) socket: at
   * `session_register` (with the register's declared `certValidation`) and at move-commit. The vault hub
   * re-evaluates trust here so a socket swap never sees the previous socket's channel.
   * See change: prove-vault-bridge-tls (D3).
   */
  onRoutingChanged?: (sessionId: string, declared?: { certValidation?: "enforced" }) => void;
}

/** How a bridge connection reached the gateway. `local` = in-process virtual socket. */
type ConnectionTransport = "unix" | "tcp" | "local";

/**
 * The WebSocket surface the per-connection handler uses, duck-typed so an
 * in-process host can stand in for a real socket (`LocalBridgeSocket`).
 * `_socket` is what `isSocketAlive` probes.
 */
export interface LocalGatewaySocket {
  readyState: number;
  _socket: { destroyed: boolean; writable: boolean };
  send(data: string): void;
  close(): void;
  terminate(): void;
  ping(): void;
  on(event: "message" | "close" | "pong" | "error", listener: (...args: any[]) => void): unknown;
  off(event: "message" | "close" | "pong" | "error", listener: (...args: any[]) => void): unknown;
}

export interface PiGateway {
  /**
   * Serve bridges over TCP. Synchronous: the bind outcome is observed via
   * {@link PiGateway.tcpListening}. A failed bind tears the half-started
   * listener down and never escapes as an uncaught exception. See issue #978.
   */
  start(port: number, host?: string, opts?: { kind?: "tcp" | "loopback" }): void;
  /**
   * Bind outcome of the last `start()`: resolves once listening (or at once when
   * no TCP listener was started); rejects with the bind error, e.g. `EADDRINUSE`.
   * See issue #978.
   */
  tcpListening(): Promise<void>;
  /**
   * Serve bridges on `127.0.0.1:<port>` because the unix socket cannot be
   * used. Requires the local token or a ticket — no tokenless grace — and
   * resolves once listening, rejecting if the port is unavailable.
   * See change: fix-gateway-socket-stale-owner (D5).
   */
  startLoopbackFallback(port: number, reason: "occupied" | "unsupported"): Promise<void>;
  /** Every active bridge listener, for `/api/health` (D7). No path, no pid. */
  bridgeListeners(): {
    listeners: Array<"unix" | "tcp" | "loopback" | "loopback-fallback">;
    fallbackReason?: "occupied" | "unsupported";
  };
  /**
   * Bind the local unix-domain socket. Async and REFUSABLE: a path with a
   * live listener aborts with `GatewaySocketConflictError` rather than
   * unlinking an incumbent (D9).
   */
  startOnSocket(socketPath: string): Promise<void>;
  /**
   * Attach an in-process virtual connection (ACP host A) and run the SAME
   * per-connection handling as a WebSocket bridge: registration, contention,
   * spawn-token watchdog clearing, heartbeat, disconnect. Attributed as a local
   * origin. See change: add-acp-session-driver (D1).
   */
  attachLocalConnection(socket: LocalGatewaySocket): void;
  /**
   * Close every open bridge socket admitted under `deviceId` with 4401 / `device revoked`
   * (a revoke must not leave a live socket behind). Returns how many were closed.
   * See change: device-key-mutual-check (D7).
   */
  closeDeviceSockets(deviceId: string): number;
  stop(): void;
  /**
   * Resolves once the async socket teardown handed off by the last `stop()`
   * settles (never rejects; resolves at once when nothing is pending). The
   * async `server.stop()` awaits it so a caller removing HOME right after
   * never races the teardown.
   */
  stopped(): Promise<void>;
  /**
   * Resolved listening endpoint after start(): a port number for TCP, the
   * socket PATH for a UDS listener, or null when not started. A UDS
   * `address()` is a string, so the old number-only accessor blanked the
   * gateway endpoint in the settings UI (task 2.9).
   */
  address(): number | string | null;
  /** The active transport, for callers that must branch on it. */
  transport(): { transport: "tcp"; port: number } | { transport: "unix"; path: string } | null;
  /**
   * Send to a session's bridge. Returns false when unreachable OR when the
   * side-thread gate refused a `/btw` `send_prompt` (`btwSendRefusal`).
   */
  sendToSession(sessionId: string, msg: ServerToExtensionMessage): boolean;
  broadcast(msg: ServerToExtensionMessage): void;
  connectionCount(): number;
  findSessionByCwd(cwd: string): string | undefined;
  /** All connected sessions whose cwd prefix-matches `cwd` (folder-scoped reload). */
  findSessionsByCwd(cwd: string): string[];
  getConnectedSessionIds(): string[];
  isSessionConnected(sessionId: string): boolean;
  /**
   * Host-pressure tracked-session count. Test seam: every session-exit path
   * must release its tracker entry (and its two timers), and a leak is
   * otherwise invisible until a verdict fires for a session nobody serves.
   * See change: fix-false-unresponsive-badge.
   */
  hostPressureTrackedCount(): number;
  /**
   * Release a session's host-pressure tracking. Wired to the session manager's
   * `onEnded` so a MANAGER-driven ending (`update({status:"ended"})` with the
   * bridge socket still open — reload-spawn failure, zombie normalization,
   * move) releases the entry and its timers too; the gateway's own exit paths
   * clear themselves. See change: fix-false-unresponsive-badge.
   */
  clearHostPressure(sessionId: string): void;
  /** Force-close the WebSocket connection for a session */
  closeSession(sessionId: string): boolean;
  /**
   * The channel of the socket the gateway currently ROUTES `sessionId` to (it changes with the routing
   * entry at register and at move-commit); `undefined` when unrouted. See change: prove-vault-bridge-tls (D3).
   */
  channelOf(sessionId: string): BridgeChannel | undefined;
  /**
   * Admit a `/ws/bridge` upgrade that arrived on the native TLS listener: ticket-only, paired devices
   * only. Hands off to the EXISTING gateway server, or refuses 503 when the gateway has not started.
   * See change: prove-vault-bridge-tls (D2).
   */
  handleTlsUpgrade(req: IncomingMessage, socket: import("node:stream").Duplex, head: Buffer): void;
  /** Close every socket admitted over the TLS listener (Accept bridges / TLS switched off). */
  closeTlsBridges(): void;
  /**
   * Contention records, cumulative refusal counter and rate limiter.
   * See change: fix-duplicate-bridge-registration (D4, D6).
   */
  contention: ContentionTracker;
  /**
   * True when a live bridge serves `sessionFile` under ANY session id, using
   * D1's liveness definition (not raw `readyState`). The resume guard keys on
   * this. See change: fix-duplicate-bridge-registration (D5).
   */
  findLiveSessionBySessionFile(sessionFile: string): string | undefined;
  onEvent?: (sessionId: string, msg: ExtensionToServerMessage, conn?: GatewayConn) => void;
  onEmpty?: () => void;
  onConnection?: () => void;
  onDisconnect?: (sessionId: string) => void;
  onSessionCreated?: (sessionId: string) => void;
  /**
   * Fired after a `session_register` message has been processed and the
   * session is in the manager. Receives the registered sessionId and its
   * cwd. Wired by the dashboard server to consume any pending
   * spawn-with-attach intent. See change:
   * add-folder-task-checker-and-spawn-attach.
   */
  onSessionRegistered?: (sessionId: string, cwd: string) => void;
}

export function createPiGateway(
  sessionManager: SessionManager,
  options?: PiGatewayOptions,
): PiGateway {
  const hbTimeout = options?.heartbeatTimeout ?? HEARTBEAT_TIMEOUT;
  const pingMs = options?.pingInterval ?? WS_PING_INTERVAL;
  const probeWindow = options?.contentionProbeWindow ?? CONTENTION_PROBE_WINDOW;
  const contention = createContentionTracker();
  const pidCtx = (): ServerPidContext => options?.pidContext ?? getServerPidContext();
  /**
   * Why a carrier was lost: the pid is probed only when its resolved target is
   * `host` — a pid in another namespace is `unknown` without a probe.
   * See change: scope-pids-to-namespace (D3).
   */
  const carrierLossReason = (s: DashboardSession | undefined) =>
    classifyCarrierLoss(s ?? {}, s?.pid !== undefined ? resolvePidTarget(s, pidCtx()) : undefined, {
      kill: options?.carrierLossKill,
    });
  let wss: WebSocketServer | null = null;
  /**
   * Upgrade requests that arrived over the unix socket. Identity has to
   * travel with the REQUEST because both transports deliberately share one
   * `WebSocketServer` (D10), and `verifyClient` sees only the request.
   */
  const unixUpgrades = new WeakSet<IncomingMessage>();
  /**
   * Upgrades that arrived over the native TLS listener (`handleTlsUpgrade`). `verifyClient` skips them
   * exactly as it skips `unixUpgrades` (the ticket is consumed once, in `handleTlsUpgrade`), and the
   * per-connection transport derivation reads this before the attach-time label, so a TLS connection is
   * never labelled `unix`. See change: prove-vault-bridge-tls (D2).
   */
  const tlsUpgrades = new WeakMap<IncomingMessage, BridgeChannel>();
  /** Channel evidence of TCP upgrades admitted by `verifyClient`. */
  const tcpChannels = new WeakMap<IncomingMessage, BridgeChannel>();
  /** Per socket: how it was admitted. `channelOf` follows the routing entry to its socket. */
  const socketChannels = new WeakMap<WebSocket, BridgeChannel>();
  /** Sockets admitted over TLS, so `closeTlsBridges()` can close exactly them. */
  const tlsSockets = new Set<WebSocket>();
  /** Upgrades admitted on a verified proof → the data the counter-proof answers. */
  const proofAdmissions = new WeakMap<IncomingMessage, { binding: string; nonce: string; mac: string }>();
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  /** The UDS listener, when this instance serves bridges over a socket (D1). */
  let socketServer: http.Server | null = null;
  let socketPath: string | null = null;
  /** The socket teardown `stop()` hands off; never rejects (see `stopped()`). */
  let pendingTeardown: Promise<void> = Promise.resolve();
  /** What the TCP `wss` is for (health, spawn pinning). See D7. */
  let tcpKind: "tcp" | "loopback" | "loopback-fallback" | null = null;
  /** Bind outcome of the last `start()` (pre-handled; see `tcpListening`). */
  let tcpBound: Promise<void> = Promise.resolve();
  let fallbackReason: "occupied" | "unsupported" | undefined;

  // Map sessionId → WebSocket
  const connections = new Map<string, WebSocket>();
  // Intent-only registrations (D11, task 9.3a). Deliberately separate from
  // `connections`: an entry here is NOT a routing claim.
  const provisionalRegistry = createProvisionalRegistry({ ttlMs: options?.provisionalTtlMs });
  /**
   * Device id resolved during the upgrade, keyed by the upgrade request so the
   * connection handler can read it. Weak: entries die with the request.
   */
  const upgradeDeviceId = new WeakMap<IncomingMessage, string>();
  /** The paired device a ticket-admitted socket belongs to, so a revoke can close it. See change: device-key-mutual-check (D7). */
  const socketDeviceIds = new WeakMap<WebSocket, string>();
  // Track connection liveness for WS ping/pong (miss counter: kill after 2 consecutive misses)
  const aliveMisses = new Map<WebSocket, number>();
  // Map sessionId → heartbeat timeout
  const heartbeatTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // Map sessionId → { setAt: timestamp, sleepRetried: boolean } for sleep detection
  const heartbeatMeta = new Map<string, { setAt: number; sleepRetried: boolean }>();
  // Bridge-silence verdict, emitted on transition only. Fed by EVERY frame a
  // bridge sends — any frame proves its event loop is running.
  // See change: fix-false-unresponsive-badge.
  const hostPressure = createHostPressureTracker({
    onChange: (sessionId, pressure) => options?.onHostPressure?.(sessionId, pressure),
    degradedMs: options?.hostPressureDegradedMs,
    unresponsiveMs: options?.hostPressureUnresponsiveMs,
  });

  let onEvent: ((sessionId: string, msg: ExtensionToServerMessage, conn?: GatewayConn) => void) | undefined;
  let onEmpty: (() => void) | undefined;
  let onConnection: (() => void) | undefined;
  let onDisconnect: ((sessionId: string) => void) | undefined;
  let onSessionCreated: ((sessionId: string) => void) | undefined;
  let onSessionRegistered: ((sessionId: string, cwd: string) => void) | undefined;

  function checkEmpty() {
    if (connections.size === 0) {
      onEmpty?.();
    }
  }

  function resetHeartbeat(sessionId: string) {
    const existing = heartbeatTimers.get(sessionId);
    if (existing) clearTimeout(existing);

    const now = Date.now();
    heartbeatMeta.set(sessionId, { setAt: now, sleepRetried: false });

    heartbeatTimers.set(
      sessionId,
      setTimeout(() => {
        // If the WebSocket TCP connection is still open, don't kill the session.
        // The bridge is just busy (e.g. running a long tool execution) and can't
        // send heartbeats, but the connection itself is alive. Reschedule.
        const ws = connections.get(sessionId);
        if (ws && ws.readyState === WebSocket.OPEN) {
          console.error(`[gateway] heartbeat timeout but WS still OPEN for ${sessionId}, rescheduling`);
          resetHeartbeat(sessionId);
          return;
        }
        // Session status check: if the session is still streaming/active
        // (not manually ended), give it more time to reconnect.
        // Forked child processes (vitest) can kill the WS connection by
        // inheriting and closing the FD, but the bridge will reconnect
        // once the event loop is free.
        const session = sessionManager.get(sessionId);
        const meta = heartbeatMeta.get(sessionId);
        if (session && session.status !== "ended" && !meta?.sleepRetried) {
          console.error(`[gateway] heartbeat timeout but session ${sessionId} still active, giving reconnect grace period`);
          if (meta) {
            meta.sleepRetried = true;
            meta.setAt = Date.now();
          }
          heartbeatTimers.set(
            sessionId,
            setTimeout(() => {
              const ws2 = connections.get(sessionId);
              if (ws2 && ws2.readyState === WebSocket.OPEN) {
                resetHeartbeat(sessionId);
                return;
              }
              console.error(`[gateway] session timed out: ${sessionId} (reconnect grace period expired)`);
              // Expiry only DETECTS an ending that already happened; the
              // session's last activity is the evidence.
              // See change: fix-ended-session-missing-endedat.
              sessionManager.unregister(sessionId, {
                witnessed: false,
                closedReason: carrierLossReason(session),
              });
              connections.delete(sessionId);
              heartbeatTimers.delete(sessionId);
              heartbeatMeta.delete(sessionId);
              hostPressure.clear(sessionId);
              checkEmpty();
            }, hbTimeout),
          );
          return;
        }
        console.error(`[gateway] heartbeat timeout, WS state=${ws?.readyState} for ${sessionId}`);

        const meta2 = heartbeatMeta.get(sessionId);
        const elapsed = Date.now() - (meta2?.setAt ?? now);

        // Detect sleep: elapsed >> expected means system was suspended
        if (meta2 && !meta2.sleepRetried && elapsed > hbTimeout * 2) {
          // Give one more cycle for the extension to reconnect
          meta2.sleepRetried = true;
          meta2.setAt = Date.now();
          heartbeatTimers.set(
            sessionId,
            setTimeout(() => {
              const ws2 = connections.get(sessionId);
              if (ws2 && ws2.readyState === WebSocket.OPEN) {
                resetHeartbeat(sessionId);
                return;
              }
              console.error(`[gateway] session timed out: ${sessionId} (sleep recovery failed)`);
              // Detection, not observation — see above.
              sessionManager.unregister(sessionId, {
                witnessed: false,
                closedReason: carrierLossReason(session),
              });
              connections.delete(sessionId);
              heartbeatTimers.delete(sessionId);
              heartbeatMeta.delete(sessionId);
              hostPressure.clear(sessionId);
              checkEmpty();
            }, hbTimeout),
          );
          return;
        }

        console.error(`[gateway] session timed out: ${sessionId} (no heartbeat for ${hbTimeout}ms)`);
        // Heartbeat expiry — evidence-derived, not detection time.
        // See change: fix-ended-session-missing-endedat.
        sessionManager.unregister(sessionId, {
          witnessed: false,
          closedReason: carrierLossReason(session),
        });
        connections.delete(sessionId);
        heartbeatTimers.delete(sessionId);
        heartbeatMeta.delete(sessionId);
        // Every exit path releases the tracker entry and its two timers; a
        // missed site leaks a map entry that fires a verdict for a session
        // nobody is serving. See change: fix-false-unresponsive-badge.
        hostPressure.clear(sessionId);
        checkEmpty();
      }, hbTimeout)
    );
  }

  /**
   * Install the WS-level ping/pong heartbeat.
   *
   * Transport-agnostic ON PURPOSE: `bridge-contention.ts` uses pong frames as
   * its liveness oracle, and the POSIX default is heading toward a
   * socket-only listener (D6/D10). Leaving this inside `start()` — the TCP
   * path — would ship socket-only startup with no heartbeat and a silently
   * no-op contention probe.
   * See change: add-pi-gateway-transport-identity.
   */
  const startHeartbeat = () => {
    if (pingTimer) return;
      // WS-level ping/pong: detect truly dead connections.
      // Pong responses are processed in the event loop, so a busy bridge
      // won't respond to pings. We check the underlying TCP socket's
      // writable state as a fallback — if TCP is alive, the bridge is just
      // busy, not dead.
      const PING_MISS_THRESHOLD = 3;
      if (pingMs > 0) pingTimer = setInterval(() => {
        if (!wss) return;
        for (const client of wss.clients) {
          const misses = aliveMisses.get(client) ?? 0;
          if (misses >= PING_MISS_THRESHOLD) {
            // Check if the underlying TCP socket is still alive.
            // If the socket is writable, the connection is physically intact —
            // the bridge is just too busy to process pong frames.
            const socket = (client as any)._socket;
            const socketAlive = socket && !socket.destroyed && socket.writable;
            if (socketAlive) {
              // TCP alive but no pong — bridge is busy. Reset counter, keep alive.
              console.error(`[gateway] ping: ${misses} misses but TCP alive, keeping session (socket.destroyed=${socket?.destroyed} writable=${socket?.writable})`);
              aliveMisses.set(client, 0);
              client.ping();
              continue;
            }
            // TCP is dead — clean up
            console.error(`[gateway] ping: TCP dead (socket=${!!socket} destroyed=${socket?.destroyed} writable=${socket?.writable})`);
            
            for (const [sid, ws] of connections) {
              if (ws === client) {
                console.error(`[gateway] connection dead (ping timeout, ${misses} misses): ${sid}`);
                // Ping timeout — same family as heartbeat expiry.
                // See change: fix-ended-session-missing-endedat.
                sessionManager.unregister(sid, {
                  witnessed: false,
                  closedReason: carrierLossReason(sessionManager.get(sid)),
                });
                connections.delete(sid);
                const timer = heartbeatTimers.get(sid);
                if (timer) clearTimeout(timer);
                heartbeatTimers.delete(sid);
                heartbeatMeta.delete(sid);
                // MUST clear here, not lean on the close path: the routing
                // entry is dropped BEFORE `terminate()`, so the close
                // handler's ownership guard is already false and its clear
                // never runs for this id.
                hostPressure.clear(sid);
                break;
              }
            }
            client.terminate();
            aliveMisses.delete(client);
            checkEmpty();
            continue;
          }
          aliveMisses.set(client, misses + 1);
          client.ping();
        }
      }, pingMs);
  };

  /**
   * A frame that parsed but whose handling threw is a server bug: say so, never
   * drop it as "malformed". One line per message type per window (a per-token
   * event could otherwise flood the log); never the payload.
   * See change: harden-protocol-reconnect.
   */
  const handlerErrorLog = new Map<string, { at: number; suppressed: number }>();
  const logHandlerError = (msg: ExtensionToServerMessage, err: unknown): void => {
    const { type, sessionId } = (msg ?? {}) as { type?: unknown; sessionId?: unknown };
    // Peer-controlled key: anything but a plausible type name shares one slot.
    const name = typeof type === "string" && /^[\w-]{1,64}$/.test(type) ? type : "unknown";
    const now = Date.now();
    const prev = handlerErrorLog.get(name);
    if (prev && now - prev.at < HANDLER_ERROR_WINDOW_MS) {
      prev.suppressed++;
      return;
    }
    if (handlerErrorLog.size >= 256) handlerErrorLog.clear();
    handlerErrorLog.set(name, { at: now, suppressed: 0 });
    const session = typeof sessionId === "string" ? sessionId.slice(0, 64).replace(/[^\w-]/g, "?") : "n/a";
    console.error(`[gateway] handler error type=${name} session=${session} suppressed=${prev?.suppressed ?? 0}: ${errorSite(err)}`);
  };

  /**
   * One connection handler, shared by every transport (D10). Registered on a
   * `noServer` WebSocketServer for the unix socket and on the TCP listener
   * alike, so the transport is a per-bridge property rather than a
   * per-server mode. See change: add-pi-gateway-transport-identity.
   */
  const handleConnection = (ws: WebSocket, req: IncomingMessage | undefined, transport: ConnectionTransport) => {
      {
        // Origin evidence, derived ONLY from the connection and its credential
        // — never from anything the bridge says about itself. A unix peer
        // opened a file in this HOME's 0700 dir; a loopback TCP peer is on this
        // host; anything else is remote, attributable via its bridge ticket or
        // (failing closed) not at all.
        // Per CONNECTION, not per handler: when the TCP listener is enabled the
        // socket shares its `WebSocketServer` (D10), so this closure's label is
        // whichever transport attached the handler first — `tcp` in the shipped
        // container. Trusting it made every in-container session REMOTE, which
        // withholds Resume/Fork in the UI and is exactly backwards.
        // `local` = an in-process virtual connection (ACP host A): no upgrade
        // request exists, so without the explicit label it would fail closed to
        // remote. Same-host by construction, attributed like `unix`.
        // See change: add-acp-session-driver (D1).
        const tlsChannel = req ? tlsUpgrades.get(req) : undefined;
        const connTransport: ConnectionTransport = tlsChannel
          ? "tcp"
          : req && unixUpgrades.has(req)
            ? "unix"
            : transport;
        // The hub's own observation of how this socket was admitted, on EVERY transport.
        // See change: prove-vault-bridge-tls (D3).
        const channel: BridgeChannel = tlsChannel
          ?? (!req
            ? { admission: "in-process", provenTls: false, ticketTls: false }
            : unixUpgrades.has(req)
              ? { admission: "unix", provenTls: false, ticketTls: false }
              : (tcpChannels.get(req) ?? { admission: "grace", provenTls: false, ticketTls: false }));
        socketChannels.set(ws, channel);
        if (tlsChannel) {
          tlsSockets.add(ws);
          ws.once("close", () => tlsSockets.delete(ws));
        }
        const connDeviceId = req ? upgradeDeviceId.get(req) : undefined;
        if (connDeviceId) socketDeviceIds.set(ws, connDeviceId);
        const sessionOrigin = attributeOrigin({
          transport: connTransport === "tcp" ? "tcp" : "unix",
          // A ticket-admitted TLS connection is attributed to its ticket's device as REMOTE, whatever the
          // peer address: a loopback forwarder in front of the TLS port cannot make it hub-local.
          remote:
            connTransport === "tcp" &&
            (tlsChannel !== undefined ||
              !isLoopbackAddress(
                options?.peerAddressForTest ?? req?.socket?.remoteAddress ?? undefined,
              )),
          deviceId: connDeviceId,
          localInstanceId: options?.instanceId ?? "",
        });
        // `originDeviceId` is ABSENT for a local session (that is how every
        // pre-existing session keeps working), so a remote peer we could not
        // attribute still needs a value — otherwise "unattributable" would
        // silently read back as "local", which is the opposite of failing closed.
        const originDeviceId = sessionOrigin.local
          ? undefined
          : (sessionOrigin.deviceId ?? UNATTRIBUTED_REMOTE);
        let currentSessionId: string | null = null;
        // The session this socket holds an OPEN provisional for, if any. A
        // provisional announces intent and claims nothing, so this socket must
        // stay unrouted for that id until it commits.
        let provisionalSessionId: string | null = null;
        // What THIS socket declared at register (incl. a provisional one), carried to the move-commit.
        let declaredCertValidation: "enforced" | undefined;
        // Serializes this socket's messages. The contention decision is async
        // (it may probe the incumbent), and a bridge sends `session_register`
        // immediately followed by events; without this queue a later message
        // would overtake the deferred register and be dropped as unowned.
        let queue: Promise<void> = Promise.resolve();
        /** Replayed frames received since this socket's last register, for the log. */
        let replayed = { events: 0, bytes: 0 };
        // Set once this socket has been terminally refused; it must never
        // influence gateway state again, even for in-flight frames.
        let refused = false;
        // Origin-refused first frames on this socket (per socket, not per id).
        let originRefusedFirstFrames = 0;
        aliveMisses.set(ws, 0);
        ws.on("pong", () => { aliveMisses.set(ws, 0); });

        /**
         * Probe the incumbent for a pong within the bounded window, then apply
         * D1's two-factor rule. See change: fix-duplicate-bridge-registration.
         */
        function probeIncumbent(incumbent: WebSocket): Promise<boolean> {
          return new Promise((resolve) => {
            let settled = false;
            const onPong = () => {
              if (settled) return;
              settled = true;
              incumbent.off("pong", onPong);
              clearTimeout(timer);
              resolve(true);
            };
            const timer = setTimeout(() => {
              if (settled) return;
              settled = true;
              incumbent.off("pong", onPong);
              resolve(false);
            }, probeWindow);
            // Do not hold the event loop open for the probe window.
            (timer as any).unref?.();
            incumbent.on("pong", onPong);
            try {
              incumbent.ping();
            } catch {
              /* a socket that cannot even be pinged will fail the writability factor */
            }
          });
        }

        /**
         * Count + (rate-limited) log one origin refusal, on every path that takes a
         * routing entry. No pids, no payload, no full device id.
         * See change: harden-bridge-session-claim (D1).
         */
        function noteOriginRefusal(sessionId: string, recordedOrigin: string | undefined) {
          const emit = contention.record(sessionId);
          if (emit) {
            console.error(
              formatOriginRefusalLine(
                sessionId,
                originClass(recordedOrigin, auditPrefix),
                originClass(originDeviceId, auditPrefix),
              ),
            );
          }
        }

        /**
         * The shared origin decision for the first-frame and move-commit paths (the
         * register path reaches it through `decideClaim` in `claim()`). True = refused:
         * the caller must return before ANY side effect.
         */
        function originRefused(sessionId: string): boolean {
          const recorded = sessionManager.get(sessionId);
          if (!originMismatch(recorded, originDeviceId)) return false;
          noteOriginRefusal(sessionId, recorded?.originDeviceId);
          return true;
        }

        /** Terminally refuse this socket: tell it why, then close it. */
        function refuse(
          sessionId: string,
          incumbentPid?: number,
          newcomerPid?: number,
          reason = "another live bridge already serves this session id",
          originRefusal = false,
        ) {
          refused = true;
          // An origin refusal was already counted + logged by `noteOriginRefusal`.
          if (!originRefusal) {
            const emit = contention.record(sessionId, incumbentPid, newcomerPid);
            if (emit) {
              console.error(formatContentionLine(sessionId, incumbentPid, newcomerPid));
            }
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: "register_rejected",
                sessionId,
                reason,
              }),
            );
          }
          ws.close();
        }

        /**
         * Resolve whether `ws` may claim the routing entry for `sessionId`.
         * Returns false when the socket was refused (caller must return).
         */
        async function claim(sessionId: string, newcomerPid?: number, newcomerTarget?: PidTarget): Promise<boolean> {
          let attempt = 0;
          while (attempt < MAX_CLAIM_ATTEMPTS) {
          const incumbent = connections.get(sessionId);
          const session = sessionManager.get(sessionId);
          const decision = decideClaim({
            incumbent,
            newcomer: ws,
            recorded: session,
            newcomerOriginDeviceId: originDeviceId,
            incumbentSource: incumbent ? session?.source : undefined,
            incumbentPid: session?.pid,
            newcomerPid,
            // S3: same-pid fast-accept only within one local namespace.
            pidTargets: {
              incumbent: session?.pid !== undefined ? resolvePidTarget(session, pidCtx()) : undefined,
              newcomer: newcomerTarget,
              serverPlatform: pidCtx().platform,
            },
          });

          if (decision.outcome === "refuse" && decision.reason === "origin-mismatch") {
            noteOriginRefusal(sessionId, session?.originDeviceId);
            if (currentSessionId && connections.get(currentSessionId) === ws) {
              // Id change on a socket that already owns a session: the refusal must
              // not silence the owned session, so the socket stays open and keeps it.
              // Detail-free, non-terminal reply (the bridge ignores it outside a move).
              ws.send(
                JSON.stringify(
                  provisionalRegistry.refuseForWire({ sessionId, cause: "origin-mismatch" }),
                ),
              );
              return false;
            }
            refuse(
              sessionId,
              undefined,
              newcomerPid,
              "session id belongs to another origin; archive or remove the session record to re-register it from here",
              true,
            );
            return false;
          }

          if (decision.outcome === "accept") {
            // A same-pid displacement replaces a LIVE incumbent with no probe
            // and no refusal, so it is otherwise indistinguishable from an
            // ordinary re-register. Log it: the pid is self-reported, and this
            // is the one path that bypasses the contention rule.
            if (decision.reason === "same-pid") {
              console.error(
                `[gateway] same-pid reconnect replaces incumbent: ${sessionId} pid=${formatPid(newcomerPid)}`,
              );
            }
            return true;
          }

          // Contended: probe the incumbent within the bounded window.
          const held = incumbent as WebSocket;
          const ponged = await probeIncumbent(held);

          // The newcomer may itself have died during the probe window. Handing
          // it the routing entry would point the map at a dead socket and wedge
          // the session until the heartbeat grace path reaps it.
          if (ws.readyState !== WebSocket.OPEN) return false;

          // The holder may have changed during the probe: two newcomers have
          // independent message queues, so their claims race against one
          // incumbent. Accepting here on the strength of a probe against a
          // socket that no longer holds the entry would let the second
          // newcomer overwrite the first — reintroducing last-writer-wins,
          // precisely what this rule exists to prevent. Re-decide against the
          // CURRENT holder instead.
          if (connections.get(sessionId) !== held) {
            if (refused) return false;
            attempt++;
            continue;
          }

          const resolved = resolveProbe(held, ponged);
          if (resolved.outcome === "displace") {
            held.terminate();
            connections.delete(sessionId);
            return true;
          }
          refuse(sessionId, session?.pid, newcomerPid);
          return false;
          }

          // Bounded: each retry requires the holder to have changed mid-probe,
          // so this cannot spin on a stable incumbent.
          console.error(
            `[gateway] contention for ${sessionId} did not settle in ${MAX_CLAIM_ATTEMPTS} attempts; refusing newcomer`,
          );
          refuse(sessionId, sessionManager.get(sessionId)?.pid, newcomerPid);
          return false;
        }

        ws.on("message", (raw) => {
          // Any received message proves the connection is alive
          aliveMisses.set(ws, 0);
          // …and that the bridge's event loop is running: a blocked loop cannot
          // put a frame on the wire.
          //
          // Gated on OWNERSHIP, like the close handler: a displaced or refused
          // socket still carries the `currentSessionId` it named, and its
          // in-flight frames would otherwise keep clearing or postponing the
          // INCUMBENT's verdict — a liveness claim made by a socket that is no
          // longer serving that session.
          // See change: fix-false-unresponsive-badge.
          if (currentSessionId && connections.get(currentSessionId) === ws) {
            hostPressure.noteFrame(currentSessionId);
          }
          queue = queue.then(() => handleMessage(raw)).catch(() => {});
        });

        async function handleMessage(raw: unknown) {
          // A refused socket may never mutate gateway state again, not even
          // via frames already in flight when it lost.
          // See change: fix-duplicate-bridge-registration (D0).
          if (refused) return;
          let msg: ExtensionToServerMessage;
          try {
            msg = JSON.parse(String(raw)) as ExtensionToServerMessage;
          } catch {
            return; // malformed frame
          }
          if (typeof msg !== "object" || msg === null) return; // valid JSON, not a message
          try {

            if (msg.type === "session_register") {
              replayed = { events: 0, bytes: 0 };
              await handleRegister(msg);
              return;
            }

            // Track session identity from any message with a sessionId.
            // This is a claim on the routing table, so it is contention-checked
            // too — but a non-register message never displaces a live
            // incumbent, it is simply not routable.
            // D11 (task 9.3b): the commit is where routing ACTUALLY transfers.
              // Until this frame lands the origin is still the live bridge, so a
              // move that never commits is a no-op rather than an outage.
              if ((msg as { type?: string }).type === "session_move_commit") {
                const commit = msg as unknown as { sessionId: string; token: string };
                const verdict = provisionalRegistry.commit(commit.token);
                if (!verdict.ok) {
                  // Same detail-free refusal as the provisional itself: a cause
                  // here would re-open the enumeration oracle (task 9.3a-iv).
                  ws.send(
                    JSON.stringify(
                      provisionalRegistry.refuseForWire({
                        sessionId: commit.sessionId,
                        cause: verdict.cause,
                      }),
                    ),
                  );
                  return;
                }
                // The routing entry transfers for the id the TOKEN was minted
                // for — never the id on the wire. They are separate inputs, and
                // trusting the wire made this a hijack primitive: open a
                // provisional for a throwaway id, then commit naming a victim,
                // and the victim's routing followed. A mismatch is refused
                // outright rather than silently corrected, because a mover with
                // nothing to hide never sends one.
                const movedId = verdict.sessionId;
                if (commit.sessionId !== movedId) {
                  ws.send(
                    JSON.stringify(
                      provisionalRegistry.refuseForWire({
                        sessionId: commit.sessionId,
                        cause: "unknown-token",
                      }),
                    ),
                  );
                  return;
                }
                // A commit may never displace a LIVE incumbent. Nothing in the
                // protocol proves the mover is the session's origin — the token
                // is minted by whoever asked for it — so without this the move
                // path was a hijack primitive that skipped the contention and
                // liveness probe a plain register goes through.
                //
                // The invariant this restores: a move grants NOTHING a plain
                // `session_register` does not already grant. Adopting a session
                // this instance has never heard of is exactly what a register
                // does; taking one out of a live socket's hands is not.
                //
                // A genuine move never trips this — the session is live on the
                // ORIGIN, not here. Moving back to an instance that once held it
                // is still fine: that entry is gone once the socket closed.
                const incumbent = connections.get(movedId);
                if (incumbent && incumbent !== ws) {
                  ws.send(
                    JSON.stringify(
                      provisionalRegistry.refuseForWire({
                        sessionId: movedId,
                        cause: "session-live-elsewhere",
                      }),
                    ),
                  );
                  return;
                }
                // Origin binding (D1/D4): the commit takes the routing entry, so it is
                // bound to the record's origin like a register. Refused BEFORE any side
                // effect (no heartbeat reset, no routing change, no ack). A target that
                // never heard of the session (no record) still adopts it.
                if (originRefused(movedId)) {
                  ws.send(
                    JSON.stringify(
                      provisionalRegistry.refuseForWire({ sessionId: movedId, cause: "origin-mismatch" }),
                    ),
                  );
                  return;
                }
                // Hand over the routing entry. The previous holder is NOT probed or
                // refused — this is a cooperative handover the origin asked for,
                // not contention.
                currentSessionId = movedId;
                connections.set(movedId, ws);
                // Materialise the session if this instance never had one: a
                // routing entry with no session record would route frames to a
                // dashboard that cannot render the session.
                // An accepted commit onto a PLACEHOLDER (first-frame record, no sessionFile) replaces it with the
                // completed record carrying THIS socket's origin: leaving the placeholder would keep another
                // origin's (possibly hub-local) attribution on a session routed to this socket.
                const existingAtCommit = sessionManager.get(movedId);
                if ((!existingAtCommit || isPlaceholderRecord(existingAtCommit)) && verdict.register) {
                  sessionManager.register({
                    id: movedId,
                    originDeviceId,
                    cwd: verdict.register.cwd,
                    name: verdict.register.name,
                    source: verdict.register.source as never,
                    model: verdict.register.model,
                    sessionFile: verdict.register.sessionFile,
                    sessionDir: verdict.register.sessionDir,
                    firstMessage: verdict.register.firstMessage,
                    pid: verdict.register.pid,
                    pidNamespace: verdict.register.pidNamespace,
                  });
                }
                resetHeartbeat(movedId);
                console.log(`[gateway] session move committed: ${movedId}`);
                options?.onRoutingChanged?.(movedId, { certValidation: declaredCertValidation });
                // Tell the mover the transfer actually happened. It cannot
                // infer this from its own send: every refusal above is silent
                // by design, so no acknowledgement means "assume nothing moved".
                ws.send(JSON.stringify({ type: "session_move_committed", sessionId: movedId }));
                return;
              }

            // Context breakdown: accepted only from the socket that currently
            // owns the session it names; never auto-claims. Strict shape + size
            // gate; a failing frame is dropped silently.
            // See change: add-context-breakdown-view (D8).
            if (msg.type === "context_breakdown") {
              if (!currentSessionId || connections.get(currentSessionId) !== ws) return;
              if (msg.sessionId !== currentSessionId) return;
              if (!isValidContextBreakdown(msg) || !contextBreakdownWithinSize(msg)) return;
              handleOwnedMessage(msg);
              return;
            }

            // Dispatched ahead of the auto-placeholder claim below: that branch
            // handles ANY named message from a socket holding no entry and then
            // returns, so it would swallow the commit frame outright.
            if (!currentSessionId && "sessionId" in msg && (msg as any).sessionId) {
              const sid: string = (msg as any).sessionId;
              // A socket holding an open provisional for this id must NOT be
              // auto-claimed into owning it. Otherwise the very next frame a
              // move target sends laundered its "claims nothing" provisional
              // into a real routing entry, taking the session before the
              // commit that is meant to be the only transfer point.
              // Only observable across two instances: on a single gateway the
              // origin's ownership gate absorbed the frame and hid it.
              if (sid === provisionalSessionId) return;
              // Origin binding (D1/D4): a first frame naming an existing record of
              // ANOTHER origin claims nothing. The frame is dropped with none of a
              // refused register's side effects (no currentSessionId, heartbeat,
              // callbacks or event); the socket stays open but unrouted, and is closed
              // after 3 such frames so one socket cannot probe ids.
              if (originRefused(sid)) {
                if (++originRefusedFirstFrames >= MAX_ORIGIN_REFUSED_FIRST_FRAMES) {
                  refused = true;
                  ws.close();
                }
                return;
              }
              const incumbent = connections.get(sid);
              if (incumbent && incumbent !== ws && incumbent.readyState === WebSocket.OPEN) {
                // Held by a live socket: this socket never becomes the entry.
                currentSessionId = sid;
                return;
              }
              currentSessionId = sid;
              connections.set(sid, ws);
              // Auto-create a placeholder session so events aren't lost
              const existingAtFirstFrame = sessionManager.get(sid);
              if (existingAtFirstFrame && isPlaceholderRecord(existingAtFirstFrame) && existingAtFirstFrame.originDeviceId !== originDeviceId) {
                // A placeholder is claimable by any origin, but the record must then carry the claimant's origin,
                // never keep the previous creator's (possibly hub-local) attribution on a session routed here.
                sessionManager.update(sid, { originDeviceId });
              }
              if (!existingAtFirstFrame) {
                sessionManager.register({
                  id: sid,
                  // The placeholder records its creator's origin, so it no longer reads hub-local.
                  originDeviceId,
                  cwd: "",
                  source: "unknown",
                });
                onSessionCreated?.(sid);
              }
              resetHeartbeat(sid);
              onConnection?.();
            }

            // Ownership gate: a socket that does not hold the entry for the id
            // it names may not reset the incumbent's heartbeat, overwrite its
            // metrics, unregister it, or reach `onEvent`.
            //
            // `plugin_pi_message` is exempt from the NAMED-id form of this gate:
            // its body `sessionId` is not a routing claim, because the event is
            // attributed to the connection's own registered session (see the
            // `eventSessionId` note in `handleOwnedMessage`). Gating on the body
            // id would silently DROP a forged frame instead of re-attributing
            // it, so the spoof would never reach the plugin under its true
            // identity. The connection must still own its own entry, which
            // keeps refused/displaced sockets out.
            // See change: add-dashboard-mcp-server.
            if (msg.type === "plugin_pi_message" || msg.type === "plugin_request") {
              if (!currentSessionId || connections.get(currentSessionId) !== ws) return;
              handleOwnedMessage(msg);
              return;
            }

            const named = "sessionId" in msg ? (msg as any).sessionId : undefined;
            if (named && connections.get(named) !== ws) return;

            // What a replay costs on the wire. See change: negotiate-bridge-replay (D4).
            if (msg.type === "event_forward" && msg.replay === true) {
              replayed.events++;
              replayed.bytes += Buffer.isBuffer(raw) ? raw.length : 0;
            } else if (msg.type === "replay_complete") {
              console.log(`[replay] received ${named} events=${replayed.events} bytes=${replayed.bytes}`);
              replayed = { events: 0, bytes: 0 };
            }

            handleOwnedMessage(msg);
          } catch (err) {
            logHandlerError(msg, err);
          }
        }

        async function handleRegister(msg: Extract<ExtensionToServerMessage, { type: "session_register" }>) {
          // The contention decision runs BEFORE every register side effect:
          // the watchdog clear, the placeholder cleanup, `resetHeartbeat`, the
          // callbacks and `onEvent`. A refused newcomer that reached any of
          // them would strip the incumbent's `sessionFile`, consume its spawn
          // token, or reset its reconnect-grace timer.
          // See change: fix-duplicate-bridge-registration (D0).
          // D11 (task 9.3a): a PROVISIONAL register announces intent and stops
          // here — before `claim()`, before `connections.set()`, before every
          // register side effect. It takes no routing entry and no contention
          // slot, so the origin keeps serving until an explicit commit.
          if ((msg as { provisional?: boolean }).provisional) {
            // A move TARGET has never heard of the session — that is precisely
            // what makes it a move. Refusing an unknown session here made every
            // cross-instance move impossible while same-instance ones passed,
            // which is why the unit tests missed it: they modelled origin and
            // target as one gateway. Found by real two-instance verification.
            //
            // Refusing also LEAKED what the refusal was meant to hide: accepted
            // vs rejected told any local caller whether a session lived here.
            // Answering uniformly is both correct and quieter. A provisional
            // still claims nothing, so accepting one grants nothing; the payload
            // is carried so the commit can materialise the session.
            const opened = provisionalRegistry.open({
              sessionId: msg.sessionId,
              instanceId: options?.instanceId ?? "",
              register: {
                cwd: msg.cwd,
                source: msg.source,
                name: msg.name,
                model: msg.model,
                sessionFile: msg.sessionFile,
                sessionDir: msg.sessionDir,
                firstMessage: msg.firstMessage,
                pid: msg.pid,
                // Sanitised now: an oversized report is never held. See change: scope-pids-to-namespace.
                pidNamespace: sanitizePidNamespace(msg.pidNamespace),
              },
            });
            provisionalSessionId = msg.sessionId;
            declaredCertValidation = msg.certValidation === "enforced" ? "enforced" : undefined;
            ws.send(
              JSON.stringify({
                type: "provisional_accepted",
                sessionId: msg.sessionId,
                instanceId: opened.instanceId,
                token: opened.token,
              }),
            );
            return;
          }

          // The register's pid target, resolved once before every pid-keyed
          // decision (contention, watchdog). No own-entry evidence at register
          // time: never circular. See change: scope-pids-to-namespace.
          const registerTarget =
            msg.pid !== undefined
              ? resolvePidTarget(
                  { pid: msg.pid, cwd: msg.cwd, originDeviceId, pidNamespace: sanitizePidNamespace(msg.pidNamespace) },
                  pidCtx(),
                )
              : undefined;
          const ok = await claim(msg.sessionId, msg.pid, registerTarget);
          if (!ok) return;

          try {
            // Clear spawn-register watchdog BEFORE any throwing logic. See change: spawn-failure-diagnostics.
            // Priority: token > pid > cwd. Token is the strongest identity
            // (spawn-correlation-token); pid catches headless without token;
            // cwd is the legacy fallback for tmux/wt with neither.
            // Tier-aware, not an unconditional cascade: with two concurrent
            // same-cwd spawns, clearing A by its token and then falling through
            // to `clearByCwd` disarmed B's watchdog too, so a B that never
            // registered was never diagnosed and never reclaimed.
            // See change: fix-spawn-correlation-ttl-coupling (D4).
            const watchdog = getSpawnRegisterWatchdog();
            let cleared = msg.spawnToken ? watchdog.clearByToken(msg.spawnToken) : false;
            // The pid tier is skipped for a non-local register: another
            // namespace's pid number must not disarm a local spawn (S11 keeps
            // the cwd tier). See change: scope-pids-to-namespace.
            if (!cleared && msg.pid !== undefined && !(registerTarget && isNonLocalTarget(registerTarget))) {
              cleared = watchdog.clearByPid(msg.pid);
            }
            if (!cleared) watchdog.clearByCwd(msg.cwd);

            // If session ID changed (e.g., after /reload), clean up the old placeholder
            if (currentSessionId && currentSessionId !== msg.sessionId) {
                const oldSession = sessionManager.get(currentSessionId);
                // Clean up if it's an auto-created placeholder (source unknown)
                // or a ghost session (no sessionFile, created by duplicate bridge)
                if (oldSession && (oldSession.source === "unknown" || !oldSession.sessionFile)) {
                  sessionManager.unregister(currentSessionId);
                  connections.delete(currentSessionId);
                  // The placeholder id is gone for good after a /reload swap —
                  // release its tracker entry with it.
                  hostPressure.clear(currentSessionId);
                }
              }
              currentSessionId = msg.sessionId;
              connections.set(msg.sessionId, ws);

              // The origin overwrite below is reached only after `claim()` passed the
              // origin binding (a mismatching record is refused there), so it never
              // rewrites another origin's record. See change: harden-bridge-session-claim.
              sessionManager.register({
                id: msg.sessionId,
                // Derived from the credential, not from the payload.
                originDeviceId,
                cwd: msg.cwd,
                name: msg.name,
                source: msg.source,
                model: msg.model,
                thinkingLevel: msg.thinkingLevel,
                sessionFile: msg.sessionFile,
                sessionDir: msg.sessionDir,
                firstMessage: msg.firstMessage,
                pid: msg.pid,
                pidNamespace: msg.pidNamespace,
                // Forward registerReason so server.ts onChange can apply
                // the configured reattach placement policy.
                // See change: reattach-move-to-front.
                registerReason: msg.registerReason,
                // Fact-forwarding for the first-register auto-hide heuristic.
                // Normalize untrusted socket inputs to known types before
                // forwarding so a malformed payload cannot skew visibility.
                // See change: auto-hide-headless-worker-sessions.
                hasUI: typeof msg.hasUI === "boolean" ? msg.hasUI : undefined,
                visibilityIntent:
                  msg.visibilityIntent === "hidden" || msg.visibilityIntent === "visible"
                    ? msg.visibilityIntent
                    : undefined,
                // The auto-hide heuristic used to read `params.source`, which is
                // the bridge's PRE-decision self-report ("tui") — it cannot yet
                // be "dashboard", so a dashboard spawn reporting `hasUI:false`
                // was hidden from its own sidebar. Same strict-boolean
                // normalization as the untrusted inputs above.
                // See change: fix-spawn-correlation-ttl-coupling (D3).
                dashboardSpawned: msg.dashboardSpawned === true,
                // Untrusted socket input: only the known driver value, and a bounded
                // agent id. See change: add-acp-session-driver (D12).
                driver: msg.driver === "acp" ? "acp" : undefined,
                acpAgentId:
                  msg.driver === "acp" && typeof msg.acpAgentId === "string" && msg.acpAgentId.length > 0 && msg.acpAgentId.length <= 200
                    ? msg.acpAgentId
                    : undefined,
                // Untrusted socket input: normalized to finite non-negative
                // numbers or dropped. Applied by `register` only for an id the
                // server has no record of. See change: count-non-message-usage.
                usageSeed: normalizeUsageSeed(msg.usageSeed),
                // Untrusted socket input: only `btw: 1` survives; absent clears it.
                // See change: add-btw-side-thread (D2).
                capabilities: normalizeCapabilities(msg.capabilities),
              });
              console.error(`[gateway] session registered: ${msg.sessionId} cwd=${msg.cwd}`);

              resetHeartbeat(msg.sessionId);
              hostPressure.noteFrame(msg.sessionId);
              onConnection?.();
              onSessionRegistered?.(msg.sessionId, msg.cwd);
              onEvent?.(msg.sessionId, msg);
              // The routing entry now points at THIS socket: re-evaluate trust against its own channel.
              declaredCertValidation = msg.certValidation === "enforced" ? "enforced" : undefined;
              options?.onRoutingChanged?.(msg.sessionId, { certValidation: declaredCertValidation });
          } catch (err) {
            logHandlerError(msg, err);
          }
        }

        function handleOwnedMessage(msg: ExtensionToServerMessage) {
            if (msg.type === "session_heartbeat" && msg.sessionId) {
              resetHeartbeat(msg.sessionId);
              // Store process metrics on the session if provided
              if (msg.metrics) {
                sessionManager.update(msg.sessionId, {
                  processMetrics: { ...msg.metrics, updatedAt: Date.now() },
                });
              }
              // Respond with ack so the bridge can track server liveness
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: "heartbeat_ack" }));
              }
            }

            if (msg.type === "session_unregister" && msg.sessionId) {
              console.error(`[gateway] session unregistered: ${msg.sessionId} (explicit)`);
              // The one seam a graceful pi exit reaches (quit, OS signal,
              // reload, session replacement): tag it so the end write may
              // carry shutdown-window evidence.
              // See change: fix-recovery-pi-signal-unregister (D2).
              sessionManager.unregister(msg.sessionId, { endSource: "bridge_unregister" });
              connections.delete(msg.sessionId);
              hostPressure.clear(msg.sessionId);
              // Session end is one of the four D4 clearing triggers.
              contention.clear(msg.sessionId);
              const timer = heartbeatTimers.get(msg.sessionId);
              if (timer) {
                clearTimeout(timer);
                heartbeatTimers.delete(msg.sessionId);
              }
              heartbeatMeta.delete(msg.sessionId);
              checkEmpty();
            }

            if (msg.type === "model_update") {
              const session = sessionManager.get(msg.sessionId);
              if (session) {
                const updates: Partial<typeof session> = { model: msg.model };
                if (msg.thinkingLevel !== undefined) {
                  updates.thinkingLevel = msg.thinkingLevel;
                }
                sessionManager.update(msg.sessionId, updates);
              }
            }

            // Notify listeners.
            //
            // `plugin_pi_message` is attributed to the CONNECTION's registered
            // session (`currentSessionId`), not to `msg.sessionId`. The body
            // field is required by the protocol type and is therefore always
            // present, so preferring it would let a bridge attribute its
            // message to any session it names. Plugins make trust decisions on
            // this id — mcp-server-plugin mints a session-scoped credential
            // from it — so it must be the connection's own identity.
            //
            // The guarantee is exactly "the session this socket registered as",
            // which is the pi gateway's existing per-connection identity model;
            // it is not a claim about the gateway port's own authentication.
            // Every other message type keeps the previous precedence.
            // See change: add-dashboard-mcp-server.
            const eventSessionId =
              msg.type === "plugin_pi_message"
                ? currentSessionId
                : "sessionId" in msg
                  ? (msg as any).sessionId
                  : undefined;
            // Only `plugin_request` and `sessions_list` carry the sending socket's own
            // origin + channel; every other message keeps the two-argument form.
            const conn: GatewayConn | undefined =
              msg.type === "plugin_request" || msg.type === "sessions_list" || msg.type === "preview_path_request"
                ? { originDeviceId, channel }
                : undefined;
            if (conn) onEvent?.(eventSessionId ?? currentSessionId ?? "", msg, conn);
            else onEvent?.(eventSessionId ?? currentSessionId ?? "", msg);
        }

        // A frame `ws` rejects (over `maxPayload`, malformed) is emitted as an
        // `error` on this socket; `ws` closes it itself. Without a listener the
        // emit escapes as an `uncaughtException` naming no session. Log once,
        // attributed. See change: bound-bridge-event-payloads (D3).
        let rejectionLogged = false;
        ws.on("error", (err: Error & { code?: string }) => {
          if (rejectionLogged) return;
          rejectionLogged = true;
          console.error(
            `[gateway] frame rejected session=${currentSessionId ?? connTransport} code=${err?.code ?? "unknown"} reason=${err?.message ?? String(err)}`,
          );
        });

        ws.on("close", () => {
          // Identity-scoped cleanup: only the socket that still OWNS the routing
          // entry may run id-keyed teardown. A displaced or refused socket
          // closing must not raise a disconnect on a live session, clear the
          // incumbent's heartbeat/reconnect-grace timers, or finalize an
          // finalize-on-socket-close session another socket is serving.
          // See change: fix-duplicate-bridge-registration (D3).
          if (currentSessionId && connections.get(currentSessionId) === ws) {
            console.error(`[gateway] connection closed: ${currentSessionId}`);
            // Sessions that declared `finalizeOnSocketClose` (machine-fronted,
            // one-shot, never reconnect — e.g. automation runs) treat a WS
            // close as terminal, finalizing immediately instead of holding
            // them in the human-oriented reconnect-grace path (which would
            // leave the session `running` for the full heartbeat window and
            // starve `concurrency: skip`). Every other session keeps the grace
            // behavior unchanged. The flag is a core-owned lifecycle field set
            // from the spawn-time declaration — core names no plugin here.
            // See change: detach-automation-goal-from-core.
            const session = sessionManager.get(currentSessionId);
            if (session?.finalizeOnSocketClose && session.status !== "ended") {
              console.error(`[gateway] finalize-on-close session ${currentSessionId} closed; finalizing now (no reconnect grace)`);
              const timer = heartbeatTimers.get(currentSessionId);
              if (timer) clearTimeout(timer);
              heartbeatTimers.delete(currentSessionId);
              heartbeatMeta.delete(currentSessionId);
              connections.delete(currentSessionId);
              onDisconnect?.(currentSessionId);
              // unregister LAST: it fires onUnregister → plugin onSessionEnded
              // → engine finalize; do it after local cleanup so the death
              // signal sees a fully torn-down connection.
              sessionManager.unregister(currentSessionId);
              checkEmpty();
            } else {
              // Don't immediately unregister - wait for heartbeat timeout
              // This handles temporary disconnects
              onDisconnect?.(currentSessionId);
            }
            // An OPEN bridge socket is a PRECONDITION of the silence signal: a
            // closed carrier is not host pressure, and reporting it as such
            // would double-badge a disconnect the heartbeat/status machinery
            // already owns.
            //
            // A verdict ALREADY raised is RETRACTED, not merely forgotten. A
            // partition with no FIN raises degraded/unresponsive on a still
            // half-open socket; once the close finally lands the server knows
            // this is carrier loss, but the row still carries the verdict and
            // the card's local ticker keeps counting it up for the whole
            // reconnect grace. Dropping the entry silently makes that
            // unrecoverable, because the tracker can no longer transition.
            // See change: fix-false-unresponsive-badge.
            if (hostPressure.clear(currentSessionId)) {
              options?.onHostPressure?.(currentSessionId, null);
            }
            // The incumbent leaving is one of the four D4 clearing triggers.
            contention.clear(currentSessionId);
          }
          aliveMisses.delete(ws);
        });
      }
  };

  const attachConnectionHandler = (target: WebSocketServer, transport: "unix" | "tcp") => {
    target.on("connection", (ws, req) => handleConnection(ws, req, transport));
  };

  const startTcp = (
    port: number,
    host: string | undefined,
    tcpOpts: { kind: "tcp" | "loopback" | "loopback-fallback"; requireLocalCredential?: boolean },
  ): Promise<void> => {
    // A listener already exists (socket transport): replacing `wss` here
    // would orphan it and silently re-route socket upgrades into the TCP
    // server's client set. Both transports are meant to SHARE one
    // WebSocketServer (D10), so refuse the ordering that cannot.
    if (wss) {
      throw new Error(
        "pi-gateway: start() after startOnSocket() would orphan the socket listener; " +
          "start the TCP listener first, or serve the socket transport alone",
      );
    }
    // Every TCP upgrade passes the bridge-auth gate; the unix socket does
    // not (the kernel already decided — D5). `verifyClient` refuses BEFORE
    // the socket exists, so no unauthenticated bridge connection is ever
    // accepted and then closed.
    const bridgeAuth = options?.bridgeAuth;
    const credential = bridgeAuth?.verifyCredential;
    // Taken immediately BEFORE the bind below: a proof minted earlier cannot be
    // for this listener (design D3).
    const boundAt = Date.now();
    const verifyClient = bridgeAuth
      ? (info: { req: IncomingMessage }, done: (ok: boolean, code?: number, msg?: string) => void) => {
          // A unix-socket peer is exempt (D5): the socket is 0600 inside a
          // 0700 directory, so the kernel decided before we were asked, and
          // there is no address to authenticate anyway. The gate below is
          // written for TCP and hardcodes `transport: "tcp"` — running it
          // here would refuse every local bridge in any deployment that also
          // enables TCP, which is the shipped container.
          if (unixUpgrades.has(info.req) || tlsUpgrades.has(info.req)) {
            done(true);
            return;
          }
          // A browser Origin is refused below whatever it carries, so skip the
          // HMAC (and the nonce burn) for it.
          const stamped =
            info.req.headers.origin === undefined
              ? credential?.stamp(info.req, { kind: "bridge", boundAt, port })
              : undefined;
          const verdict = decideBridgeUpgrade({
            transport: "tcp",
            remoteAddress: info.req.socket.remoteAddress ?? undefined,
            headers: info.req.headers,
            url: info.req.url,
            secWebSocketProtocol: info.req.headers["sec-websocket-protocol"],
            // The fallback has no tokenless grace: a squatter must not register.
            requireTicketOnLoopback: tcpOpts.requireLocalCredential ? true : bridgeAuth.requireTicketOnLoopback,
            consumeTicket: bridgeAuth.consumeTicket,
            localCredential: stamped
              ? stamped.kind === "proof"
                ? "valid"
                : stamped.kind
              : "absent",
            invalidCause: stamped?.kind === "invalid" ? stamped.cause : undefined,
          });
          const log = bridgeAuth.log ?? ((m: string) => console.warn(m));
          if (!verdict.allow) {
            // Logged server-side only: the client is told nothing beyond
            // "401", so the named cause is not an oracle.
            log(`[pi-gateway] ${verdict.reason}`);
            done(false, 401, "unauthorised bridge upgrade");
            return;
          }
          if (verdict.deprecated) log(`[pi-gateway] ${verdict.reason}`);
          // Counter-proof only for an admission the PROOF carried (not ticket,
          // legacy, grace), so a relay or squatter can never produce one.
          if (verdict.viaProof && stamped?.kind === "proof") {
            proofAdmissions.set(info.req, { binding: stamped.binding, nonce: stamped.nonce, mac: stamped.mac });
          }
          if (verdict.deviceId) upgradeDeviceId.set(info.req, verdict.deviceId);
          // The hub's own observation, on the plain TCP listener: never proven TLS.
          tcpChannels.set(info.req, {
            admission: verdict.admission,
            provenTls: false,
            ticketTls: verdict.ticketTls === true,
            ...(verdict.admission === "device-ticket" && verdict.deviceId ? { ticketDeviceId: verdict.deviceId } : {}),
          });
          done(true);
        }
      : undefined;
    wss = new WebSocketServer(
      host ? { port, host, verifyClient } : { port, verifyClient },
    );
    // The only WebSocketServer serving TCP: append the counter-proof to the 101
    // for proof admissions. Unix-socket upgrades share this wss, so exclude them.
    if (credential) {
      wss.on("headers", (headers: string[], req: IncomingMessage) => {
        const proof = proofAdmissions.get(req);
        if (proof && !unixUpgrades.has(req)) headers.push(`X-Pi-Local-Proof-Server: ${credential.counterProof(proof)}`);
      });
    }
    attachConnectionHandler(wss, "tcp");
    tcpKind = tcpOpts.kind;
    startHeartbeat();
    // Bind outcome (#978): without an `error` listener a held port surfaced as an
    // uncaught exception the crash safety net swallowed, leaving no bridge listener.
    const server = wss;
    const bound = new Promise<void>((resolve, reject) => {
      server.once("listening", () => {
        server.off("error", reject);
        // Post-bind errors are reported loudly instead of escaping as uncaught.
        server.on("error", (err) => console.error(`[pi-gateway] TCP listener error on port ${port}: ${String(err)}`));
        resolve();
      });
      server.once("error", reject);
    }).catch((err: unknown) => {
      // A refused bind must leave no half-started listener behind.
      server.close();
      if (wss === server) {
        wss = null;
        tcpKind = null;
      }
      throw err;
    });
    bound.catch(() => undefined);
    return bound;
  };

  return {
    set onEvent(handler: ((sessionId: string, msg: ExtensionToServerMessage, conn?: GatewayConn) => void) | undefined) {
      onEvent = handler;
    },

    set onEmpty(handler: (() => void) | undefined) {
      onEmpty = handler;
    },

    set onConnection(handler: (() => void) | undefined) {
      onConnection = handler;
    },

    set onDisconnect(handler: ((sessionId: string) => void) | undefined) {
      onDisconnect = handler;
    },

    set onSessionCreated(handler: ((sessionId: string) => void) | undefined) {
      onSessionCreated = handler;
    },

    set onSessionRegistered(handler: ((sessionId: string, cwd: string) => void) | undefined) {
      onSessionRegistered = handler;
    },

    address() {
      // BOTH listeners can be bound at once (socket + opt-in TCP, D10). The
      // numeric port is the load-bearing answer — `server.piPort()` feeds it to
      // spawned sessions and the health endpoint — so a bound TCP listener is
      // reported in preference to the socket path, which `transport()` still
      // reports for display.
      // `ws` THROWS on address() in noServer mode (socket-only), so this is a
      // question that must be asked defensively, not a value to read.
      let tcpAddr: ReturnType<NonNullable<typeof wss>["address"]> | null = null;
      try {
        tcpAddr = wss?.address() ?? null;
      } catch {
        tcpAddr = null;
      }
      if (tcpAddr && typeof tcpAddr === "object") return tcpAddr.port;
      const addr = socketServer?.address() ?? tcpAddr;
      if (addr && typeof addr === "object") return addr.port;
      // A UDS listener's address() is the socket PATH, not an object. Returning
      // null here blanked the gateway endpoint in the settings UI (task 2.9),
      // so the path is reported as-is and the accessor is transport-aware.
      if (typeof addr === "string") return addr;
      return null;
    },
    /** Test seam: tracked-session count, the exit-path leak oracle (X3). */
    hostPressureTrackedCount() {
      return hostPressure.size();
    },
    clearHostPressure(sessionId: string) {
      hostPressure.clear(sessionId);
    },
    transport() {
      if (socketPath) return { transport: "unix" as const, path: socketPath };
      // `ws` throws on address() in noServer mode (e.g. after a failed socket
      // bind); this accessor must never throw.
      let addr: ReturnType<http.Server["address"]> = null;
      try {
        addr = socketServer?.address() ?? wss?.address() ?? null;
      } catch {
        addr = null;
      }
      if (addr && typeof addr === "object") return { transport: "tcp" as const, port: addr.port };
      return null;
    },
    /**
     * Bind the local unix-domain socket (POSIX). Separate from `start()`
     * because binding a socket path is asynchronous and may legitimately
     * REFUSE (a live incumbent must never be unlinked — D9).
     *
     * Shares one `WebSocketServer({ noServer: true })` and therefore one
     * upgrade/connection handler with the TCP listener, so the transport is a
     * per-bridge property rather than a per-server mode (D10).
     */
    channelOf(sessionId: string): BridgeChannel | undefined {
      const ws = connections.get(sessionId);
      return ws ? socketChannels.get(ws) : undefined;
    },
    closeTlsBridges() {
      for (const ws of [...tlsSockets]) {
        try {
          ws.close(1008, "tls-bridges-off");
        } catch {
          ws.terminate();
        }
        // A peer that ignores the close handshake must not keep a withdrawn channel open.
        const timer = setTimeout(() => ws.terminate(), 2000);
        timer.unref?.();
        ws.once("close", () => clearTimeout(timer));
      }
    },
    handleTlsUpgrade(req, socket, head) {
      const refuseWith = (status: string, cause: string) => {
        console.warn(`[pi-gateway] tls bridge upgrade refused (${cause})`);
        socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
        socket.destroy();
      };
      const target = wss;
      const bridgeAuth = options?.bridgeAuth;
      // Nothing is created lazily: the gateway's start order is unaffected. No gateway → no admission.
      if (!target || !bridgeAuth) {
        refuseWith("503 Service Unavailable", "tls-gateway-not-ready");
        return;
      }
      // Ticket-only: no loopback grace and no local credential on this path.
      const verdict = decideBridgeUpgrade({
        transport: "tcp",
        remoteAddress: req.socket.remoteAddress ?? undefined,
        headers: req.headers,
        url: req.url,
        secWebSocketProtocol: req.headers["sec-websocket-protocol"],
        requireTicketOnLoopback: true,
        consumeTicket: bridgeAuth.consumeTicket,
        localCredential: "absent",
      });
      if (!verdict.allow) {
        refuseWith("401 Unauthorized", verdict.reason);
        return;
      }
      // The TLS path is for paired devices only: a bridge on the hub host uses its local socket.
      if (verdict.admission !== "device-ticket" || !verdict.deviceId) {
        refuseWith("401 Unauthorized", "tls-deviceless-ticket");
        return;
      }
      tlsUpgrades.set(req, {
        admission: "device-ticket",
        provenTls: isProvenTls(req),
        ticketTls: verdict.ticketTls === true,
        ticketDeviceId: verdict.deviceId,
      });
      upgradeDeviceId.set(req, verdict.deviceId);
      target.handleUpgrade(req, socket as never, head, (ws) => {
        target.emit("connection", ws, req);
      });
    },
    closeDeviceSockets(deviceId: string) {
      return closeDeviceSockets(wss?.clients ?? [], deviceId, (ws) => socketDeviceIds.get(ws as WebSocket));
    },
    attachLocalConnection(socket: LocalGatewaySocket) {
      handleConnection(socket as unknown as WebSocket, undefined, "local");
    },
    async startOnSocket(path: string) {
      let createdWss = false;
      if (!wss) {
        wss = new WebSocketServer({ noServer: true });
        attachConnectionHandler(wss, "unix");
        createdWss = true;
      }
      let server: http.Server;
      try {
        server = await bindGatewaySocket({ socketPath: path });
      } catch (err) {
        // A refused bind must leave no half-started listener behind: a stale
        // `noServer` wss makes `start()` refuse and `transport()` throw.
        if (createdWss) {
          wss?.close();
          wss = null;
        }
        throw err;
      }
      // Capture the CURRENT wss: routing socket upgrades through a mutable
      // binding would send them to whatever server a later start() installed.
      const target = wss;
      server.on("upgrade", (req, socket, head) => {
        // Mark the request as having arrived over the socket BEFORE handing it
        // to the shared server, whose `verifyClient` is a property of the
        // SERVER and therefore also runs for these. Without the mark, enabling
        // the TCP listener silently revokes D5 for every socket bridge.
        unixUpgrades.add(req);
        target.handleUpgrade(req, socket as never, head, (ws) => {
          target.emit("connection", ws, req);
        });
      });
      socketServer = server;
      socketPath = path;
      startHeartbeat();
    },
    start(port: number, host?: string, startOpts?: { kind?: "tcp" | "loopback" }) {
      tcpBound = startTcp(port, host, { kind: startOpts?.kind ?? "tcp" });
    },
    tcpListening() {
      return tcpBound;
    },
    async startLoopbackFallback(port: number, reason: "occupied" | "unsupported") {
      if (!options?.bridgeAuth) {
        // Fail closed: the fallback is only defensible behind an auth gate.
        throw new Error("pi-gateway: the loopback fallback requires bridge auth");
      }
      await startTcp(port, "127.0.0.1", { kind: "loopback-fallback", requireLocalCredential: true });
      fallbackReason = reason;
    },
    bridgeListeners() {
      const listeners: Array<"unix" | "tcp" | "loopback" | "loopback-fallback"> = [];
      if (socketServer) listeners.push("unix");
      if (tcpKind) listeners.push(tcpKind);
      return { listeners, ...(fallbackReason ? { fallbackReason } : {}) };
    },

    stop() {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      for (const timer of heartbeatTimers.values()) {
        clearTimeout(timer);
      }
      heartbeatTimers.clear();
      heartbeatMeta.clear();
      hostPressure.stop();
      aliveMisses.clear();
      // Forcibly terminate every accepted socket, not just the ones holding a
      // routing entry — `wss.close()` does not terminate clients, so a socket
      // outside `connections` would survive teardown and re-register against
      // the fresh server. See change: fix-duplicate-bridge-registration (D3).
      for (const client of wss?.clients ?? []) {
        client.terminate();
      }
      connections.clear();
      wss?.close();
      wss = null;
      tcpKind = null;
      fallbackReason = undefined;
      // Remove the socket file on clean shutdown; idempotent w.r.t. a file
      // that is already gone (task 2.5).
      if (socketPath) {
        // `stop()` is synchronous by contract, so the teardown cannot be
        // awaited here — but it must still be OWNED: an unobserved rejection
        // would leave the socket path behind with no trace of why.
        const pending = unbindGatewaySocket(socketServer, socketPath);
        const path = socketPath;
        pendingTeardown = pending.catch((err: unknown) => {
          console.error(`[gateway] failed to remove socket ${path}: ${String(err)}`);
        });
        socketServer = null;
        socketPath = null;
      }
    },

    stopped(): Promise<void> {
      return pendingTeardown;
    },

    sendToSession(sessionId: string, msg: ServerToExtensionMessage): boolean {
      // The ONE side-thread gate: browser, REST, plugin and initial-prompt sends
      // all land here, so a `/btw` prompt never reaches a session without the
      // `btw` capability. Callers explain the refusal to their sender.
      // See change: add-btw-side-thread (D2).
      if (msg.type === "send_prompt" && btwSendRefusal(sessionManager.get(sessionId), msg) !== null) {
        console.warn(`[gateway] refused /btw prompt for session ${sessionId}: no side-thread capability`);
        return false;
      }
      const ws = connections.get(sessionId);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
        return true;
      }
      return false;
    },

    broadcast(msg: ServerToExtensionMessage): void {
      const payload = JSON.stringify(msg);
      for (const ws of connections.values()) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(payload);
        }
      }
    },

    connectionCount(): number {
      return connections.size;
    },

    isSessionConnected(sessionId: string): boolean {
      const ws = connections.get(sessionId);
      return ws !== undefined && ws.readyState === WebSocket.OPEN;
    },

    findSessionByCwd(cwd: string): string | undefined {
      // Find a connected session whose cwd matches or is a prefix
      for (const sid of connections.keys()) {
        const session = sessionManager.get(sid);
        if (session && (session.cwd === cwd || session.cwd.startsWith(cwd + "/") || cwd.startsWith(session.cwd + "/"))) {
          return sid;
        }
      }
      return undefined;
    },

    findSessionsByCwd(cwd: string): string[] {
      // Plural of findSessionByCwd: every OPEN-socket session governed by `cwd`.
      // Mirrors getConnectedSessionIds' readyState filter so stale sockets
      // never inflate a folder-scoped reload. See change:
      // folder-resource-activation-toggle.
      const ids: string[] = [];
      for (const sid of connections.keys()) {
        if (connections.get(sid)?.readyState !== WebSocket.OPEN) continue;
        const session = sessionManager.get(sid);
        if (session && (session.cwd === cwd || session.cwd.startsWith(`${cwd}/`) || cwd.startsWith(`${session.cwd}/`))) {
          ids.push(sid);
        }
      }
      return ids;
    },

    getConnectedSessionIds(): string[] {
      return [...connections.keys()].filter(
        (sid) => connections.get(sid)?.readyState === WebSocket.OPEN,
      );
    },

    closeSession(sessionId: string): boolean {
      const ws = connections.get(sessionId);
      if (ws) {
        ws.close();
        connections.delete(sessionId);
        contention.clear(sessionId);
        // Same guard-defeat as the ping reaper: the routing entry is gone
        // before the close event, so the close path can neither clear NOR
        // retract this id. Retract explicitly — dropping the entry silently
        // would destroy the only state that can still produce the recovery
        // transition, stranding a raised badge on a row that outlives the call.
        if (hostPressure.clear(sessionId)) {
          options?.onHostPressure?.(sessionId, null);
        }
        return true;
      }
      return false;
    },

    contention,

    findLiveSessionBySessionFile(sessionFile: string): string | undefined {
      // Liveness is D1's definition, not raw `readyState`: a half-open
      // incumbent must NOT lock out a resume.
      // See change: fix-duplicate-bridge-registration (D5).
      if (!sessionFile) return undefined;
      for (const [sid, ws] of connections) {
        if (ws.readyState !== WebSocket.OPEN) continue;
        if (!isSocketAlive(ws as unknown as ProbeableSocket)) continue;
        const session = sessionManager.get(sid);
        if (session?.sessionFile === sessionFile) return sid;
      }
      return undefined;
    },
  };
}
