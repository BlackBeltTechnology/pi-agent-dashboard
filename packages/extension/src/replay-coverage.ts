/**
 * Which buffered live frames a history replay already covers.
 *
 * A reconnect replays the whole branch and then flushes what was buffered while
 * the socket was down, so a message persisted in that window would reach the
 * server twice and render as two rows. Both sides are keyed by identity: pi
 * persists the SAME message object it emitted, so role + creation timestamp
 * match; custom rows carry their entry id.
 *
 * Only frames whose sole effect is a chat row are keyed. A tool-result
 * `message_end` and `turn_end` are the server's only live usage sources, and
 * `agent_end` drives status and unread, so they always go out.
 * See change: harden-protocol-reconnect.
 */

const MESSAGE_EVENTS: ReadonlySet<string> = new Set(["message_start", "message_update", "message_end"]);

function messageKey(message: unknown): string | undefined {
  const m = message as { role?: unknown; timestamp?: unknown } | null | undefined;
  if (m?.role !== "user" && m?.role !== "assistant") return undefined;
  return typeof m.timestamp === "number" ? `message:${m.role}:${m.timestamp}` : undefined;
}

const entryKey = (id: unknown): string | undefined => (typeof id === "string" && id !== "" ? `entry:${id}` : undefined);

/** Row identity of a LIVE `event_forward` frame; `undefined` = not a row, never dropped. */
export function liveRowKey(frame: unknown): string | undefined {
  const f = frame as
    | {
        type?: unknown;
        replay?: unknown;
        event?: { eventType?: unknown; data?: { entryId?: unknown; message?: { role?: unknown } | null } | null };
      }
    | null
    | undefined;
  if (f?.type !== "event_forward" || f.replay === true) return undefined;
  const { eventType, data } = f.event ?? {};
  if (eventType === "custom_entry") return entryKey(data?.entryId);
  if (typeof eventType !== "string" || !MESSAGE_EVENTS.has(eventType)) return undefined;
  return data?.message?.role === "custom" ? entryKey(data?.entryId) : messageKey(data?.message);
}

/** Row identities a replay of `entries` puts on the wire. */
export function replayedRowKeys(entries: readonly unknown[]): Set<string> {
  const keys = new Set<string>();
  for (const e of entries as Array<{ type?: unknown; id?: unknown; message?: unknown } | null | undefined>) {
    const key =
      e?.type === "message"
        ? messageKey(e.message)
        : e?.type === "custom" || e?.type === "custom_message"
          ? entryKey(e.id)
          : undefined;
    if (key) keys.add(key);
  }
  return keys;
}
