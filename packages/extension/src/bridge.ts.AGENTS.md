# bridge.ts — index

Main bridge extension entry (default export). Connects to dashboard server, forwards pi events via… → see… → see `bridge.ts.AGENTS.md` `onReconnect` computes `liveTailOpen` once, passes it to `sendStateSync({liveTailOpen})` and the replay. See change: fix-large-session-resume-replay.

Builds `inst.btw` (side-thread controller: registry model + `loadStreamSimple`, `pi.appendEntry`, follow-up delivery), passes `btw` to the command handler (step 8b), adds `btwCapabilities` to `syncBc`, sends `btw_state` after `replay_complete` on reconnect. See change: add-btw-side-thread.
