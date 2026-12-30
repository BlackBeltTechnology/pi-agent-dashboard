# Design

## D1. When the server may answer `none`

Even on a register that keeps the store, the server uses replayed events for two things: it passes them to plugin `onEvent` subscribers, and it derives `currentTool` / `compacting` from them. `none` is allowed only when neither can matter:

| Condition | Why |
|---|---|
| the skip reason is `bridge-learned` (same count and leaf as the last register) | the store came from this bridge's replay. A disk-hydrated store never went through plugin subscribers |
| `liveTailOpen === false` | with no call in flight, the replay leaves the session record as the register set it |
| the last replay that filled the store ended with `replay_complete` | a socket lost mid-replay leaves a store with a hole behind a matching count |
| the session was not unregistered since | on session end, plugins drop state they rebuild from the replay |

Everything else is `full`. The wipe decision does not change, so a bridge that ignores the plan gets today's behaviour.

A register that keeps the store of an incomplete replay does not become provable by its own `replay_complete`: the server dropped those events.

## D2. When the bridge waits

The bridge sets `awaitsReplayPlan` and waits only if the agent is idle and `dashboard_identity.features` of the last connection contained `replay-plan`. It waits at most 2 s, below the server's 5 s idle exit, then replays in full.

`replay_plan` is dispatched outside the serialized inbound queue: a slow handler ahead of it must not turn every reconnect into a timeout.

## D3. Nothing may be lost while waiting

- Frames sent while waiting are buffered and flushed after `replay_complete`, in order.
- The replay uses the branch as it was at the register. If it used the current branch, an entry persisted while waiting would be replayed (and dropped by a server that kept its store), and its live row discarded as already replayed: lost on both paths.
- A plan or timer belongs to one socket. After a disconnect it does nothing, and the buffer waits for the next reconnect.
- A frame that ends or replaces the session (`session_unregister`, `session_moved`, another `session_register`) ends the wait first, with a full replay. Buffered, a quit would lose it, and a session switch would push the next session's replay through the bounded buffer.
- When the socket is closing as the wait ends, the buffer is kept: `ws` drops such sends silently.
- An error while finishing is logged; the buffer is still flushed.

```mermaid
sequenceDiagram
  participant B as Bridge
  participant S as Server
  B->>S: session_register (count, leaf, awaitsReplayPlan)
  Note over B: live frames are buffered
  S->>B: replay_plan none / full
  B->>S: branch as of the register (only for full)
  B->>S: pending prompts, replay_complete
  B->>S: buffered live frames
```

## D4. Measuring

The server logs `plan=` on the register line, and the gateway logs `[replay] received <session> events=<n> bytes=<b>` at `replay_complete`.

## D5. Not done here: sending only new entries

After one live turn the server cannot name its real leaf, so any new entry since the last register still causes a full replay. Closing that needs either entry ids on the live stream or a rewind to the last register. Decide with the numbers from D4.
