import {
  setSender as setPluginActionSender,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { clearAccessToken } from "@blackbelt-technology/pi-dashboard-client-utils/identity/token-store";
import type { BrowserToServerMessage, ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { WS_MESSAGE_TIERS } from "@blackbelt-technology/pi-dashboard-shared/ws-message-tiers.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { getApiBase } from "../lib/api/api-context.js";
import { isLoopbackHost } from "../lib/gateway/gateway-connection.js";
import { appendWsTicket, getApiBearer, isDevicePaired, mintWsTicket } from "../lib/pairing/device-auth.js";

export type ConnectionStatus = "connected" | "connecting" | "offline" | "auth_required";

const OFFLINE_THRESHOLD = 3;

/**
 * How many CONSECUTIVE `/auth/status` probe rejections it takes to conclude
 * `offline` (D17/R2). A single transient probe failure must never flip the UI
 * to the outage surface — that replaces the sign-in affordance with a dead
 * end while auth may be the actual problem.
 */
const PROBE_OFFLINE_THRESHOLD = 3;

/**
 * Close code the server fires when a socket's identity token lapses (§9.4,
 * `identity/socket-lifetime.ts`). Distinct from a transport drop: the client
 * re-acquires a token and reconnects rather than treating it as an outage.
 */
export const IDENTITY_EXPIRED_CLOSE_CODE = 4001;

/** How many refused messages the outbox retains before evicting oldest-first. */
export const OUTBOX_CAPACITY = 100;

/**
 * How long a queued action survives. Strictly below the 30 000 ms
 * pending-prompt safety deadline (`usePendingPromptTimeout.ts`) so a queued
 * prompt can never flush after the UI has already declared it failed — see
 * design D3.
 */
export const OUTBOX_EXPIRY_MS = 10_000;

/**
 * A read or subscription (`observe` tier) changes nothing on the server, so it
 * may wait out an outage. Everything else is an action the user took at a moment:
 * a `shutdown` or `abort` must not run on a reconnect minutes later. Fail-closed:
 * an unlisted (plugin) type expires. See change: harden-protocol-reconnect.
 */
export const isOutboxAction = (msg: { type: string }): boolean => WS_MESSAGE_TIERS[msg.type] !== "observe";

/**
 * What happened to a message handed to `send`. Deliberately avoids the word
 * "delivered": a write to an OPEN socket hands bytes to the OS and proves
 * nothing about receipt.
 */
export type SendVerdict =
  | { status: "handed" }
  | { status: "queued"; /** Correlates the queued message with its outbox entry. */ entryId: number }
  | { status: "rejected"; reason: "no_socket" | "send_failed" };

/**
 * Rejection for a send that must NOT enter the outbox: no socket at all, a
 * secret-bearing / answer-once `sudo_credential_*` or `cli_sign_in_*` frame — a replay after
 * reconnect could deliver a stale password or answer a different prompt — or a
 * `worktree_init_confirm`, whose trust must not be granted by a reconnect the
 * user has forgotten. The caller must see the rejection and retry explicitly.
 * See change: add-sudo-credential-prompt, worktree-init-confirm-over-ws.
 */
function refuseUnqueueable(socket: WebSocket | null, msg: BrowserToServerMessage): SendVerdict | null {
  if (!socket || msg.type.startsWith("sudo_credential_") || msg.type.startsWith("cli_sign_in_") || msg.type === "worktree_init_confirm") return { status: "rejected", reason: "no_socket" };
  return null;
}

interface OutboxEntry {
  /** Process-unique id; the caller keys late drop reports on it, NOT on text. */
  id: number;
  msg: BrowserToServerMessage;
  /** Epoch ms after which the entry is dropped instead of flushed. */
  expiresAt: number;
}

/**
 * Notified when a queued entry is dropped WITHOUT being flushed — it expired, or
 * capacity evicted it. This is the "never transmitted" half of the delivery
 * verdict: without it a queued prompt that outlives the reconnect window is
 * dropped silently and only surfaces later as the ambiguous 30 s wording.
 * See change: stop-discarding-known-session-state.
 */
export type OutboxExpiryListener = (msg: BrowserToServerMessage, entryId: number) => void;

export function useWebSocket(url: string, onIdentityExpired?: () => void | Promise<void>) {
  const wsRef = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  // The live socket, exposed for consumers that attach their OWN `message`
  // listener instead of routing through `onMessage` (the plugin runtime's
  // `usePluginMessage`). State, not the ref, so a (re)connect re-attaches them.
  // See change: add-browser-relay.
  const [ws, setWs] = useState<WebSocket | null>(null);
  const handlersRef = useRef<((msg: ServerToBrowserMessage) => void)[]>([]);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoffRef = useRef(1000);
  const failCountRef = useRef(0);
  // Consecutive `/auth/status` probe rejections (D17/R2). Reset on any probe
  // verdict and on a successful connect.
  const probeFailRef = useRef(0);
  // Holds the latest `connect` so the onclose reconnect timer always re-runs
  // the current ticket-minting path (avoids capturing a stale closure).
  const connectRef = useRef<() => void>(() => {});
  // Bumped by every connect and by teardown: asynchronous connect work (a ticket
  // mint, an identity re-acquire) that finishes under an older generation must
  // not open a second socket. See change: harden-protocol-reconnect.
  const connectGenRef = useRef(0);
  // Latest identity-expiry callback, kept in a ref so the long-lived `onclose`
  // closure always calls the current one (§12.4).
  const onIdentityExpiredRef = useRef(onIdentityExpired);
  onIdentityExpiredRef.current = onIdentityExpired;
  // Messages refused while the socket was not OPEN. Holds ONLY never-sent
  // messages; a handed-off message is never retained (see design D3).
  const outboxRef = useRef<OutboxEntry[]>([]);
  // Listeners told when a queued entry is dropped undelivered (expiry/eviction).
  const expiryListenersRef = useRef<OutboxExpiryListener[]>([]);
  // One timer per expiring entry; entry identity decides whether it is still
  // queued when the timer fires (a flushed entry no-ops).
  const expiryTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  // Monotonic id source for outbox entries (never reused, never persisted).
  const nextEntryIdRef = useRef(1);

  const notifyUndelivered = useCallback((entry: OutboxEntry) => {
    for (const listener of expiryListenersRef.current) {
      try {
        listener(entry.msg, entry.id);
      } catch {
        // A listener must never break the sweep.
      }
    }
  }, []);

  /**
   * Arm a drop timer for a queued entry. The callback removes the entry only if
   * it is STILL in the outbox — a flushed entry was already popped, so it must
   * not be reported as undelivered.
   */
  const scheduleEntryExpiry = useCallback(
    (entry: OutboxEntry) => {
      if (entry.expiresAt === Number.POSITIVE_INFINITY) return;
      const timer = setTimeout(() => {
        expiryTimersRef.current.delete(timer);
        const idx = outboxRef.current.indexOf(entry);
        if (idx === -1) return;
        outboxRef.current.splice(idx, 1);
        notifyUndelivered(entry);
      }, Math.max(0, entry.expiresAt - Date.now()));
      expiryTimersRef.current.add(timer);
    },
    [notifyUndelivered],
  );

  /** Subscribe to undelivered-entry notifications. Returns an unsubscriber. */
  const onOutboxExpiry = useCallback((listener: OutboxExpiryListener) => {
    expiryListenersRef.current.push(listener);
    return () => {
      expiryListenersRef.current = expiryListenersRef.current.filter((l) => l !== listener);
    };
  }, []);

  // Flush refused messages on (re)connect. The outbox is cleared BEFORE the
  // writes so a write that throws can never leave an entry to be re-sent —
  // `send_prompt` is forwarded straight to the bridge and is not idempotent.
  const flushOutbox = useCallback(
    (socket: WebSocket) => {
      const pending = outboxRef.current;
      if (pending.length === 0) return;
      outboxRef.current = [];
      const now = Date.now();
      for (const entry of pending) {
        if (entry.expiresAt <= now) {
          // Expired in the same tick the socket reopened — never transmitted, so
          // say so rather than dropping it silently.
          notifyUndelivered(entry);
          continue;
        }
        if (socket.readyState !== WebSocket.OPEN) {
          // The socket closed mid-flush; the entry was popped and not written.
          notifyUndelivered(entry);
          continue;
        }
        try {
          socket.send(JSON.stringify(entry.msg));
        } catch {
          // A failed flush is a rejected message, never a retry.
          notifyUndelivered(entry);
        }
      }
    },
    [notifyUndelivered],
  );

  const openSocket = useCallback((finalUrl: string) => {
    try {
      const ws = new WebSocket(finalUrl);
      wsRef.current = ws;
      setWs(ws);

      ws.onopen = () => {
        setStatus("connected");
        // The package-queue mirror re-reads the server queue on every (re)connect.
        window.dispatchEvent(new Event("pi-ws-open"));
        backoffRef.current = 1000;
        failCountRef.current = 0;
        probeFailRef.current = 0;
        // This tab renders the negotiated preview tiers (same token set a mint sends): the server counts it as a
        // tier-5 viewer only with this announcement. See change: serve-live-previews-on-capability-origin (D9).
        try {
          ws.send(JSON.stringify({ type: "live_preview_accept", accept: ["origin", "preview"] }));
        } catch {
          // a socket that closed during open: the reconnect re-announces
        }
        flushOutbox(ws);
      };

      ws.onmessage = (ev) => {
        let msg: ServerToBrowserMessage;
        try {
          msg = JSON.parse(ev.data) as ServerToBrowserMessage;
        } catch {
          return; // malformed frame
        }
        // Isolated per handler: a throw is a client bug to report, and must not
        // hide the frame from the handlers after it.
        for (const handler of handlersRef.current) {
          try {
            handler(msg);
          } catch (err) {
            console.error("[ws] message handler failed type=%s", (msg as { type?: string } | null)?.type, err);
          }
        }
      };

      ws.onclose = (ev) => {
        setWs(null);
        // Identity lapsed server-side (§9.4). Drop the stale in-memory token so
        // the next ticket mint never presents it, let the app re-acquire, then
        // reconnect promptly — an auth refresh, not an outage, so no backoff
        // escalation and no `offline`/`auth_required` flicker.
        if (ev?.code === IDENTITY_EXPIRED_CLOSE_CODE) {
          clearAccessToken();
          backoffRef.current = 1000;
          failCountRef.current = 0;
          setStatus("connecting");
          const gen = connectGenRef.current;
          void Promise.resolve(onIdentityExpiredRef.current?.()).finally(() => {
            if (gen !== connectGenRef.current) return;
            reconnectTimerRef.current = setTimeout(() => connectRef.current(), 0);
          });
          return;
        }
        failCountRef.current++;
        if (failCountRef.current >= OFFLINE_THRESHOLD) {
          // Check if it's an auth issue before marking as offline. A probe
          // REJECTION is not an outage verdict (D17/R2): keep "connecting"
          // and re-probe on the existing backoff; only PROBE_OFFLINE_THRESHOLD
          // consecutive rejections conclude offline. `authenticated:false`
          // always wins — the sign-in affordance must stay reachable.
          fetch(`${getApiBase()}/auth/status`)
            .then((res) => res.json())
            .then((data) => {
              probeFailRef.current = 0;
              if (data.authenticated === false) {
                setStatus("auth_required");
              } else {
                setStatus("offline");
              }
            })
            .catch(() => {
              probeFailRef.current++;
              setStatus(probeFailRef.current >= PROBE_OFFLINE_THRESHOLD ? "offline" : "connecting");
            });
        } else {
          setStatus("connecting");
          // Signed out is not an outage (D24): ask on the FIRST refusal so the
          // sign-in dialog shows at once instead of after N backoff retries.
          // Only `authenticated:false` acts here; errors/true are left to the
          // threshold path above (D17/R2). A socket that opened meanwhile
          // (failCount reset) makes the answer stale ⇒ ignored.
          fetch(`${getApiBase()}/auth/status`)
            .then((res) => res.json())
            .then((data) => {
              if (data?.authenticated === false && failCountRef.current > 0) setStatus("auth_required");
            })
            .catch(() => {});
        }
        reconnectTimerRef.current = setTimeout(() => {
          backoffRef.current = Math.min(backoffRef.current * 2, 30000);
          connectRef.current();
        }, backoffRef.current);
      };

      ws.onerror = () => {
        // onclose will handle reconnection
      };
    } catch {
      failCountRef.current++;
      if (failCountRef.current >= OFFLINE_THRESHOLD) {
        setStatus("offline");
      } else {
        setStatus("connecting");
      }
    }
  }, [flushOutbox]);

  // A browser holding an API bearer — either a paired-device token (localStorage)
  // or an identity-plane access token (in-memory, PKCE, §12.3) — can't set an
  // Authorization header on a WebSocket, and a durable/bearer token must never
  // ride the socket (F6). Mint a FRESH single-use ticket per (re)connect and
  // present only that. Browsers with neither (cookie/loopback auth) skip
  // ticketing — unchanged path.
  // A non-loopback page with neither may still hold a device cookie planted out of
  // band (Electron server window): probe a cookie ticket so the socket is admitted.
  const connect = useCallback(() => {
    const gen = ++connectGenRef.current;
    const openIfCurrent = (finalUrl: string): void => {
      if (gen === connectGenRef.current) openSocket(finalUrl);
    };
    const credentialed = Boolean(getApiBearer()) || isDevicePaired();
    const probeCookie = !credentialed && !isLoopbackHost(window.location.hostname);
    if (credentialed || probeCookie) {
      mintWsTicket("browser", { probeCookie })
        .then((ticket) => openIfCurrent(ticket ? appendWsTicket(url, ticket) : url))
        .catch(() => openIfCurrent(url));
    } else {
      openSocket(url);
    }
  }, [url, openSocket]);
  connectRef.current = connect;

  useEffect(() => {
    connect();
    return () => {
      connectGenRef.current++;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      for (const timer of expiryTimersRef.current) clearTimeout(timer);
      expiryTimersRef.current.clear();
      // A `url` change (server switch) means queued entries were addressed to a
      // DIFFERENT server: they must not flush to the new one. Drain and report
      // them as undelivered rather than carrying intent across endpoints.
      const stranded = outboxRef.current;
      if (stranded.length > 0) {
        outboxRef.current = [];
        for (const entry of stranded) notifyUndelivered(entry);
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        // Frames still in flight belong to the server being left.
        wsRef.current.onmessage = null;
        wsRef.current.close();
      }
    };
  }, [connect, notifyUndelivered]);
  // (plugin-action-bridge registration is set up below in another useEffect
  // after `send` is defined.)

  const send = useCallback((msg: BrowserToServerMessage): SendVerdict => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify(msg));
        return { status: "handed" };
      } catch {
        // An OPEN socket can still throw on a closing race; surface it as a
        // rejection rather than letting the exception escape the caller.
        return { status: "rejected", reason: "send_failed" };
      }
    }
    const refused = refuseUnqueueable(socket, msg);
    if (refused) return refused;
    // A socket exists but is CONNECTING/CLOSING/CLOSED: retain the message for
    // flush on reconnect. Actions expire (see `isOutboxAction`); reads and
    // subscriptions wait for the reconnect or capacity eviction.
    const entry: OutboxEntry = {
      id: nextEntryIdRef.current++,
      msg,
      expiresAt: isOutboxAction(msg) ? Date.now() + OUTBOX_EXPIRY_MS : Number.POSITIVE_INFINITY,
    };
    outboxRef.current.push(entry);
    scheduleEntryExpiry(entry);
    while (outboxRef.current.length > OUTBOX_CAPACITY) {
      const evicted = outboxRef.current.shift();
      // An evicted entry was never transmitted either — say so rather than
      // letting the caller keep believing it may still flush.
      if (evicted) notifyUndelivered(evicted);
    }
    return { status: "queued", entryId: entry.id };
  }, [scheduleEntryExpiry, notifyUndelivered]);

  // Register `send` as the global plugin-action sender so the
  // IntentRenderer's action wiring can route through this connection.
  // See change: adopt-server-driven-intent-rendering.
  useEffect(() => {
    setPluginActionSender(send);
    return () => setPluginActionSender(null);
  }, [send]);

  const onMessage = useCallback((handler: (msg: ServerToBrowserMessage) => void) => {
    handlersRef.current.push(handler);
    return () => {
      handlersRef.current = handlersRef.current.filter((h) => h !== handler);
    };
  }, []);

  return { send, onMessage, status, ws, onOutboxExpiry };
}
