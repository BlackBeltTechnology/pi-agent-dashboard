# Proposal

## Why

A review of the bridge / server / browser protocol found five recovery defects. Two were confirmed at runtime.

- **Duplicate chat rows.** On reconnect the bridge replays the whole branch, then flushes the live frames it buffered. A turn that finished while the socket was down is sent twice: `Q1 | A1 | Q2 | A2 | Q2 | A2` (reproduced with the real `ConnectionManager` and reducer).
- **Laptop sleep reads as a dead server.** In one `server.log`, 206 of 230 watchdog force-closes followed more than 2 minutes of "silence", in bursts across 23-28 sessions. The socket was healthy; every bridge re-registered and replayed, and at least 36 replays wiped the store.
- **Old commands run after a reconnect.** The browser outbox expired only `send_prompt`. A `shutdown`, `abort` or `force_kill` clicked while offline ran whenever the connection returned. The existing spec already requires every entry to expire.
- **Handler errors vanish.** The pi gateway and the browser socket caught handler exceptions as "malformed" frames and logged nothing. In the browser one throwing handler also hid the frame from the handlers after it.
- **Two live sockets after a server switch.** A ticket mint or identity re-acquire still in flight opened a socket to the old server.

## What Changes

- After a reconnect replay, the bridge drops buffered live rows (user, assistant, custom) the replay already carried, matched by identity. Tool results, `turn_end` and `agent_end` always go out: they carry usage and status.
- The bridge watchdog does not count time its own process was not running as peer silence.
- Every queued browser action expires after 10 s; only reads and subscriptions (`observe` tier) wait. A dropped action shows a toast.
- Handler exceptions are logged (rate-limited and without payload in the gateway) and isolated per handler in the browser.
- Asynchronous connect work is discarded when a newer connect or a server switch supersedes it.
- Mockup: skipped — one standard toast, no new surface.

Non-goals: incremental replay, a protocol version exchange, and command acknowledgements. They change the wire format and are planned separately.

Known limit: a compaction divider and the per-turn usage chart can still repeat for work done while the bridge was disconnected. Their frames also carry server state, so they cannot be dropped without a wire change.

## Capabilities

### New Capabilities

- `ws-handler-error-isolation`: what happens when handling a well-formed frame throws.

### Modified Capabilities

- `bridge-extension`: rows covered by the reconnect replay are not resent.
- `bridge-heartbeat-watchdog`: suspended time is not silence.
- `user-action-delivery-verdict`: which outbox entries expire, and how a dropped action is reported.

## Discipline Skills

- `stable-tests`: new tests use timers and real sockets.
- `observability-instrumentation`: new gateway error line.
- `review-code`: before commit.

## Impact

- Bridge: `connection.ts`, `session-sync.ts`, `bridge.ts`, new `replay-coverage.ts`. Server: `pi/pi-gateway.ts`. Client: `hooks/useWebSocket.ts`, `App.tsx`, one i18n key.
- No wire-format, storage or dependency change. Old and new bridges, servers and browsers mix freely.
- Migration: none. Rollback: revert the commit; run `npm run reload` so bridges drop the new code.
- Trade-off: after a wake, a bridge whose peer really is gone notices up to 60 s later than before.
- Docs: none - recovery behaviour only; the one visible string is an error toast.
