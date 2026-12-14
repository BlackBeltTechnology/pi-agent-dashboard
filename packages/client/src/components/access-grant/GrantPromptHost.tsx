/**
 * Mounts the access-grant dialog for the whole app (change:
 * add-access-grant-dialog, tasks 7.1-7.3).
 *
 * - `grant_channel`  -> hold the capability in memory (`setGrantChannel`);
 *   the socket closing (`ws === null`) clears it.
 * - `grant_request`  -> queue; one dialog at a time, the rest counted.
 * - `grant_dismiss`  -> remove without interaction (settled elsewhere/expired).
 * - An answer is sent only if the prompt is still open (`store.claim`), so a
 *   late local answer after a dismissal never reaches the server.
 * - Expired prompts are dropped on a 1 s tick, which also drives the countdown.
 * - On every (re)connect the queue reconciles against `GET /api/access/prompts`
 *   (prompted entries only): settled-meanwhile prompts vanish, pending ones
 *   re-render.
 */
import type {
  BrowserToServerMessage,
  GrantRequestMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { fetchAccessPrompts } from "../../lib/access-grants/access-prompts-api.js";
import { clearGrantChannel, setGrantChannel } from "../../lib/access-grants/grant-channel.js";
import { type GrantPromptStore, grantPromptStore } from "../../lib/access-grants/grant-prompt-store.js";
import { notifyAccessGrantsChanged } from "../../lib/chat/link-resolution-store.js";

// Grant dialog + FileGrantDialog + YoloActivation stay off the cold landing entry chunk (mdi-chunk-size cap);
// the host stays eager so WS `grant_channel`/`grant_request` frames are never missed on connect.
const GrantPromptDialog = lazy(() =>
  import("./GrantPromptDialog.js").then((m) => ({ default: m.GrantPromptDialog })),
);

export interface GrantPromptHostProps {
  onMessage(handler: (msg: ServerToBrowserMessage) => void): () => void;
  send(msg: BrowserToServerMessage): unknown;
  /** The live socket; `null` while disconnected. */
  ws: WebSocket | null;
  store?: GrantPromptStore;
  /** Server's prompted pending entries; `null` = unavailable (skip reconcile). */
  loadPending?: () => Promise<GrantRequestMessage[] | null>;
  /** The session's own folder for a prompt (relative to its project when inside it), for the body sentence. */
  sessionFolderFor?: (prompt: GrantRequestMessage) => string | undefined;
}

/** Filesystem denials of one project root (same plane, action and mode) are ONE prompt; others stand alone. */
function groupOf(queue: readonly GrantRequestMessage[]): GrantRequestMessage[] {
  const first = queue[0];
  if (!first) return [];
  if (first.plane !== "filesystem" || !first.groupRoot) return [first];
  return queue.filter(
    (q) => q.plane === first.plane && q.action === first.action && q.groupRoot === first.groupRoot && q.copy.mode === first.copy.mode,
  );
}

/** True when `rung` is the prompt's own subject or one of its offered ladder rungs. */
function coversRung(p: GrantRequestMessage, rung: string): boolean {
  return p.subject === rung || (p.copy.ladder ?? []).some((r) => r.subject === rung);
}

/** An allow-always for a joined member (not the lead) the chosen rung does not cover. */
function skipsRung(p: GrantRequestMessage, lead: GrantRequestMessage, verdict: string, rung: string): boolean {
  return verdict === "allow-always" && p !== lead && !coversRung(p, rung);
}

/** Prompted pending entries from the Access API, as `grant_request` frames. */
async function loadPromptedPending(): Promise<GrantRequestMessage[] | null> {
  try {
    const res = await fetchAccessPrompts();
    if (!res.ok || !res.data) return null;
    return res.data.pending
      .filter((p) => p.prompted)
      .map((p) => ({
        type: "grant_request",
        promptId: p.promptId,
        plane: p.plane,
        subject: p.subject,
        expiresAt: p.expiresAt,
        ttlMs: p.ttlMs,
        copy: p.copy,
      }));
  } catch {
    return null;
  }
}

export function GrantPromptHost({
  onMessage,
  send,
  ws,
  store = grantPromptStore,
  loadPending = loadPromptedPending,
  sessionFolderFor,
}: GrantPromptHostProps) {
  const queue = useSyncExternalStore(store.subscribe, store.getQueue);
  const [now, setNow] = useState(() => Date.now());

  useEffect(
    () =>
      onMessage((msg) => {
        if (msg.type === "grant_channel") setGrantChannel(msg.capability);
        else if (msg.type === "grant_request" || msg.type === "grant_dismiss") {
          store.apply(msg);
          setNow(Date.now());
        }
      }),
    [onMessage, store],
  );

  // Capability lifecycle + reconnect reconcile.
  useEffect(() => {
    if (ws === null) {
      clearGrantChannel();
      return;
    }
    let cancelled = false;
    const before = store.snapshotIds();
    void loadPending().then((pending) => {
      if (!cancelled && pending) store.reconcile(pending, before);
    });
    return () => {
      cancelled = true;
    };
  }, [ws, store, loadPending]);

  // Countdown tick + expiry, only while something is open.
  const open = queue.length > 0;
  useEffect(() => {
    if (!open) return;
    const tick = () => {
      const t = Date.now();
      store.expire(t);
      setNow(t);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [open, store]);

  const group = groupOf(queue);
  const current = group[0];
  if (!current) return null;

  return (
    <Suspense fallback={null}>
      <GrantPromptDialog
        key={group.map((g) => g.promptId).join("|")}
        prompt={current}
        joined={group.slice(1)}
        sessionFolder={sessionFolderFor?.(current)}
        now={now}
        queued={queue.length - group.length}
        onAnswer={(verdict, subject, piTrust) => {
          // Each joined denial is answered on its own (never widening: the server re-checks every
          // answer against that entry's own offered rungs; an uncovered one stays pending).
          for (const p of group) {
            // allow-always writes the chosen rung: a joined denial whose own ladder lacks it stays queued
            // (the server would leave it pending too) and re-prompts as its own prompt.
            if (skipsRung(p, current, verdict, subject)) continue;
            if (!store.claim(p.promptId)) continue;
            const own = p === current || verdict === "allow-always" ? subject : p.subject;
            send({
              type: "grant_response",
              promptId: p.promptId,
              plane: p.plane,
              subject: own,
              verdict,
              ...(piTrust === undefined ? {} : { piTrust }),
            });
          }
          notifyAccessGrantsChanged(); // transcript links re-resolve against the new grants (rich-chat-links D2)
        }}
      />
    </Suspense>
  );
}
