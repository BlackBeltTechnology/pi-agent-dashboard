# memory-session-manager.ts — index

Pure in-memory session registry; replaces SQLite-backed session-manager. Exports `RegisterSessionParams`, `OnChangeContext`, `SessionManager`, `createMemorySessionManager`. `register` carries over accumulated tokens/cost/context on reattach, auto-hides headless non-dashboard workers, resets `pendingQueues`. Hooks `onChange` (with `registerReason`/`priorStatus`), `onUnregister` — the transport-independent death signal fanned to plugin `onSessionEnded`. See change: finalize-automation-run-on-session-death.

See change: fix-spawn-correlation-ttl-coupling (D3). `RegisterSessionParams.dashboardSpawned` replaces `params.source` in the auto-hide heuristic: `source` is the bridge's SELF-REPORT, evaluated before `decideDashboardSource` stamps `"dashboard"`, so it could never carry the value the heuristic tested for and a dashboard spawn reporting `hasUI:false` was hidden from its own sidebar. Final branch is `hasUI === false && dashboardSpawned !== true`; reattach and `visibilityIntent` precedence unchanged.

`register()` also carries `gitWorktree` over from an existing record when `existing.cwd === params.cwd` (different cwd → `undefined`, starts unresolved). A same-cwd reattach (server restart / bridge reconnect / resume) therefore keeps resolved parentage, so the reconnect cache reset's forced `gitWorktree: null` cannot re-open the removed-worktree clear. Mirrors the `hidden` reattach-preserve pattern. Tests: E7/E8 in `__tests__/memory-session-manager.test.ts`, E9 in `__tests__/event-wiring-worktree-rekey.test.ts`. See change: fix-worktree-grouping-lost-on-remove.

`unregister()` AND `update()` both stamp the exact `→ ended` transition with `closedReason` (default `unknown`, explicit from sites that know it; a stale reason is never overwritten) and both fire `onEnded` — the shared eager persistence point wired in `event-wiring.ts`. `update()` also re-stamps when an explicit `undefined` key clears the reason on an already-ended record. See change: stop-discarding-known-session-state (review fix).

`register` applies `params.usageSeed` (all five totals + current `statsExtractorVersion`) ONLY for an unknown id; known id carries totals + version over; no seed ⇒ all five totals 0 (cache pinned too). Exports `normalizeUsageSeed`. See change: count-non-message-usage.

- `register` hidden decision: reattach → keep `existing.hidden`; else `visibilityIntent`; else `existing.pluginHidden === true` → hidden (restart RESPAWN re-registers as "spawn", no token); else headless heuristic. Carries `pluginHidden` over. See change: fix-plugin-hidden-across-restart.

`UnregisterOptions.endSource?: "bridge_unregister"`; manager-private `bridgeUnregistered` set, written in `unregister()` before `onEnded` (new endings only), cleared by `register`/`remove`; read via `wasEndedByBridgeUnregister(id)`. Never on `DashboardSession`. See change: fix-recovery-pi-signal-unregister.

- `register()` carries `archiveOnEnd` across a same-id re-register (reattach). See change: archive-service-sessions-on-end.

`onRemoved?(sessionId)` hook fires after `remove()` (archive evict). See change: distinguish-tool-result-pending-vs-gone.

- `register()` stamps server-only in-memory `pidRecordedAt = Date.now()` whenever `params.pid` is set (cleared when a re-register carries no pid); never persisted, no protocol change. The shared terminator's identity guard compares `processStartedAt(pid)` to it. See change: fix-session-reclaim-tmux.

`register()` stores sanitised `pidNamespace` atomically with `pid` as NON-ENUMERABLE property: no JSON egress carries it, `update()` keeps it. Register without pid clears it. Never persisted (pid is not persisted either). See change: scope-pids-to-namespace.

Side thread (change: add-btw-side-thread). `RegisterSessionParams.capabilities` + `normalizeCapabilities(raw)`: `register` sets `session.capabilities` from the params only (never carried from the prior record), so a later register can enable or clear `btw`.
