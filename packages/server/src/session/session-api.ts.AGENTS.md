# session-api.ts — index

REST wrappers for session control. Exports `registerSessionApi(fastify, deps)`. Routes: `/api/session/:id/{prompt,abort,shutdown,rename,hide,unhide,resume,model,thinking-level,attach-proposal,detach-proposal}` and `/api/session/spawn`. Tags user-resume intent; handles fork-empty-session degrade.

`POST /api/session/:id/shutdown` delegates to `browserGateway.shutdownSession(id)` — the SAME body the browser `shutdown` message runs. As a parallel implementation it omitted `setLiveness(closedReason:"manual")` (#449: REST-closed sessions came back as cold-start recovery candidates) and killed headless-only, leaking a tmux-spawned `pi` after the WS path was fixed (#452). See change: fix-tmux-session-shutdown-leak (task 7.4).

See change: fix-spawn-correlation-ttl-coupling (D7). `POST /api/session/:id/prompt` mints a `promptId`, sends it on `send_prompt`, records it in `pendingPromptAcks` on the derived spawn window, and reports `transmitted` on EVERY branch (`false` + 502 with no bridge). The contended branch no longer asserts `delivered: true` — a socket write is not an acknowledgement, and that branch is exactly the displaced-bridge case least able to know. Fork bookkeeping and the resume arm share one config read (`armSpawnWatchdog` returns the timeout it armed with).

- REST rename tags `user` (`userRenameUpdates`); attach/detach renames tagged `origin:"system"` (`systemRenameUpdates`). See change: investigate-auto-name-provenance-relabel.

See change: add-spawn-model-choice. `POST /api/session/spawn` body `RestSpawnSessionRequest` (`cwd, agent?, model?, thinkingLevel?, initialPrompt?, attachProposal?`). `validateRestSpawnBody` + `resolveSpawnChoice` → 400 before owner token / enqueue / spawn (non-string field, invalid model, unknown role, bad level, agent + choice). Enqueues `initialPrompt` (new dep `pendingInitialPromptRegistry`) + `attachProposal`; `withdraw` both on failure/throw.

Side thread (change: add-btw-side-thread). `POST /api/session/:id/prompt`: a `/btw…` text for a session without `capabilities.btw` → 409 `{success:false, transmitted:false, error:"Side thread unavailable…"}` before `sendToSession`; capable sessions and non-btw text unchanged (REST `/btw:inject` is forwarded, no preview).

**`POST /api/session/:id/prompt` reload gate:** optional dep `routeReloadPrompt(sid, msg, forward)`; bare `/reload` → `dispatchReload` (queued when busy), answer `{success, transmitted:false, data:{reload}}`; arg-form `/reload …` forwarded only while not busy. See change: fix-reload-during-run.
