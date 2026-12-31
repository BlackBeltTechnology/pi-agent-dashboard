# directory-service.ts — index

Server-side directory-scoped ops. Exports `createDirectoryService`, `DirectoryService` interface,… → see `directory-service.ts.AGENTS.md` Adds readiness fold: memoized config-root skills stat, per-generation signature memo (`invalidateOpenSpecSignatureCache`), `finalizeOpenSpecData` on every pollOne exit, opt-out poll gate, `reconfigurePolling` readiness-key diffing (broadcast-only-changed). See change: add-openspec-init-affordances. Replayed events stamped with resolved `groupId` post-pool (`options.customEventGroupResolver`) — same resolver + helper as live. See change: add-custom-event-group-filters. Adds `getOrPollOpenSpec(cwd)` (gated cache-hit / cold-miss pull, per-cwd shared in-flight poll) and the `pollAndBroadcastIfChanged(cwd)` extraction shared by the scheduler tick and the pull. See change: fix-connect-snapshot-frame-loss. Adds `ensureLoadWorkerPool()` (shared hydration pool; returns `SessionLoadWorkerPool` or `null` once `stopPolling` disposes it). See change: fix-session-diff-durable-source.
 Wall `slow tick` alarm subtracts the tick's largest `phaseOffsetMs` delay (`maxPhaseDelayMs`): warns on work beyond the jitter stagger only.

## add-welcome-tutorial

- `isOptedOutCwd` is true for the welcome dir (`isWelcomeDir`) → readiness `OPTED_OUT`, never polled, no OpenSpec-init offer.

Slow-turn warning: `slow turn: <turn> <wall>ms cpu=<thread CPU>ms [steps: name=Nms …]`; steps on `tickOpen` (`piResources folderHeads reconcileWatchers knownDirectories`) and `dirPollPre` (`serializePrev pollPrefix`). CPU far below wall = waiting/suspension, not computation. See change: reduce-server-main-thread-work.

`hasOpenSpecSkillsFor`: `<configRoot>/.pi/skills` → `<configRoot>/.agents/skills` → `~/.agents/skills` (`openspec-explore`); null root → false. See change: upgrade-openspec-cli-2.
