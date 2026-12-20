# Tasks

## 1. Locality seam, broker transport and fs/grep/open

Blocked by: none (within this change; the change as a whole is blocked by add-remote-worker-delegation)

- [ ] 1.1 Tests first on the `resolveLocality` seam (new): local session → `local`; a session bound to a task → `worker`; a cwd under a task worktree → `worker` even when the same path exists on the host; a foreign paired device → `remote`; the flag off → `worker_broker_disabled`. Implement `packages/server/src/worker/session-locality.ts` over the task store and `originOf`, then verify the tests pass.
- [ ] 1.2 Tests first on the `worker-protocol.ts` codec seam: `worker_broker_request|response|progress|cancel` round-trip, `v` enforced, frames over 64 KiB rejected, unknown op → `worker_unsupported`, hello capability `broker: 1` and the `brokerOps` list. Add the frames additively and verify the existing change 1 codec tests still pass.
- [ ] 1.3 Add `/ws/worker/stream/:streamId` to `routeScopeForUrl` (scope `worker`), the single-use 10 s stream-id registry, and the routes `GET /api/worker/broker/:reqId/payload` and `POST /api/worker/broker/:reqId/result` (`operate`, owner-only, 404 otherwise) in `route-tiers.ts` and the D5 worker allowlist. Verify on the `POST /api/ws-ticket` + upgrade seam (replay refused, foreign worker refused) and with the route-tier table test.
- [ ] 1.4 Implement `worker-broker-client.ts`: pending map, per-op deadlines with `worker_broker_cancel`, immediate `worker_offline` rejection on control close, and the generation check. Verify with the fake-worker-socket `worker-ws-handler` seam: a disconnect mid-read rejects at once, and a timeout returns 504 `worker_op_timeout`.
- [ ] 1.5 Worker side, `packages/worker/src/broker/fs.ts`: `fs.read/list/stat/write/grep` using `shared/containment-guard.ts` against the worktree root only (`O_NOFOLLOW`, fstat match, temp-file + rename write, `rg --no-config --no-follow` or the bounded scan in a worker thread with 10 s timeout, progress batches). Tests first on temp worktrees: planted symlink to the secrets file refused, swap-after-check race refused, cache path refused, atomic write survives a kill, grep caps honoured.
- [ ] 1.6 Branch `routes/file-routes.ts`, `routes/file-write-binary-routes.ts`, `/api/session-file`, `routes/grep-routes.ts` and `/api/open-in-system` (`system-open-capability.ts`: worker → `worker_unsupported`) at the top of each handler on locality. Verify through fastify `inject` with a fake broker: local responses are byte-identical to before (snapshot tests), worker responses have the same shape, and a large file streams through the result route without full buffering.
- [ ] 1.7 Audit and metrics: a `worker.broker` structured log line per op (no content, worktree-relative paths) plus per-op latency histograms. Verify with a log-capture test that a read and a write produce exactly two lines with no file bytes.
- [ ] 1.8 Update `packages/server/src/worker/AGENTS.md`, `packages/shared/src/AGENTS.md` and `packages/worker/src/AGENTS.md` rows for the new and changed files; verify the rows are present.

## 2. Terminal broker

Blocked by: 1

- [ ] 2.1 Tests first on the worker runtime-adapter stub seam (change 1, extended): Engine API exec create (`Tty:true`, `User:"pi"`, `WorkingDir`), hijacked start, `/exec/{id}/resize`; no API socket → `term` omitted from `brokerOps`. Implement `packages/worker/src/broker/term.ts` over docker / podman-compatible sockets from worker config and verify.
- [ ] 2.2 Back-pressure: pause the exec stream above 1 MiB `bufferedAmount`, resume below 256 KiB; keep the exec for 30 s re-attach after stream loss, then kill it. Verify with a flood test that worker memory stays bounded and that the exec is reaped after the grace period.
- [ ] 2.3 Add `RemoteTerminalSession` implementing `TerminalSession` in `terminal/terminal-manager.ts`; `create_terminal` / `open_inline_terminal` for a worker locality use it, and the browser path `/ws/terminal/:id` is unchanged. Verify on the `TerminalManager` seam: replay ring, resize forwarding, the disconnected state with transcript kept, and tier `operate` enforced. Also verify that local terminal tests pass unchanged.

## 3. Git reads and session-diff enrichment

Blocked by: 1

- [ ] 3.1 Tests first on the adapter stub seam: `git.exec` runs only allowlisted verbs, inside the container, with `-c core.fsmonitor=false -c core.pager=cat --no-ext-diff --no-textconv`. A non-allowlisted verb or a stopped container gives `worker_unsupported` / `worker_task_not_running`. Implement `packages/worker/src/broker/git.ts` and verify that no git process is spawned on the worker host.
- [ ] 3.2 Branch `routes/git-routes.ts`: read routes (`status`, `branches`, `changed-files`, `head`) go to the worker; mutations (`commit`, `checkout`, `stash-pop`, `commit-draft`, `init`) → `worker_unsupported`. Verify through fastify `inject` with a fake broker, plus unchanged local snapshots.
- [ ] 3.3 Route `session/session-diff.ts` `enrichWithGitDiff` through `cwdAccess.git` for worker localities (one batched diff plus numstat, same caps). Diff events come from the retained transcript (`resolveDiffSource` unchanged for remote). Verify the session-diff-extraction scenarios "Worker session enrichment comes from the task container" and "Worker unavailable degrades to event-based changes" on the `/api/session-diff` seam.

## 4. Live preview port-forward

Blocked by: 1

- [ ] 4.1 Add the image-provided `/app/worker-portfwd.mjs` connector (loopback-only, refuses other hosts) and `packages/worker/src/broker/port.ts` (exec stdio ↔ stream WS). Test the connector in isolation: non-loopback refused, bytes piped both ways.
- [ ] 4.2 In `live-server/live-server-manager.ts`, a worker-session port target uses an HTTP agent whose `createConnection` returns a stream-backed Duplex (keep-alive ≤ 6 per preview); static targets use `fs.read`. Verify on the preview proxy seam with a fake broker: the host loopback is never contacted for a worker target with the same port, capability/tier/sandbox rules are unchanged, and the non-loopback target is refused.

## 5. Persistence, resume/fork and the force-kill ladder

Blocked by: 1

- [ ] 5.1 Tests first on the worker-task-store seam: the optional fields `sessionId`, `sessionFile`, `generation`, `resumable`, `retainUntil` round-trip; a legacy store loads; ended worker sessions are listed after restart without a host scan (`session-discovery.ts` untouched for local). Implement and verify.
- [ ] 5.2 Worker: mount `<workerHome>/sessions/<taskId>` as the container's sessions directory; stop keeps it and `pi/<taskId>` until `retainUntil`; the GC sweeps after it. Verify with the daemon-against-fake-server test: the directory survives stop and is removed after retention.
- [ ] 5.3 `session.resume`: `stopped → preparing` on the same task id, generation + 1, worktree from `pi/<taskId>`, `pi --session <file>`, watchdog armed at `starting`. Branch the resume handler in `session-action-handler.ts` and `decideResume` callers on locality. Verify on the resume handler seam: same worker resumes; offline worker → `worker_offline` with `offerFork`; a stale-generation request → `stale_task`.
- [ ] 5.4 Fork and fork-from-entry: force-return, local branch `pi/<T2>` from `pi/<T>` with a copied `.jsonl` on the same worker, or `baseRef refs/worker/<T>` plus a jsonl seeded from `remote-transcript-store` on another worker. Verify the session-resume "Fork to a new task" and "Original worker gone" scenarios.
- [ ] 5.5 `proc.kill` ladder (SIGTERM → wait 2 s → `stop -t 5` → `kill`, then the change 1 stop path) and the `forceKillSession` locality branch. Verify on the `forceKillSession` seam: no host signal for worker sessions, `success` only after confirmation, `worker_offline` leaves the session live, and the existing remote-origin refusal still holds for non-worker devices.
- [ ] 5.6 Point `attachments/original-store.ts` `findOriginalInTranscript` at the retained transcript for worker sessions. Verify by E2E that a worker session's retained transcript is complete through the relay (closes the contract's "UNVERIFIED" item).

## 6. In-session spawn locality inheritance

Blocked by: 1

- [ ] 6.1 Tests first on the `spawnPiSession` seam: no target with a worker parent session or worker cwd → `target = worker(T.workerId)`, `baseRef = refs/worker/<T>` after a forced return; explicit worker target honoured; explicit `local` with a worker cwd → `worker_cwd_not_local`; host cwd unchanged. Implement in `spawn-process/process-manager.ts` before change 1's D8 branch.
- [ ] 6.2 Verify the callers inherit without per-caller edits: `createPluginSpawnHook` (`server.ts`), `agent-teams-plugin/src/server/driver.ts`, `automation-plugin/src/server/action-registry.ts` and `mcp-server-plugin/src/server/spawn-session-tool.ts`, each with one integration test driving a worker-session cwd.
- [ ] 6.3 Point the pi-dashboard skill's spawn instructions to the `delegate` tool when `PI_WORKER_RELAY` is set (the relay allowlist is unchanged). Verify with a skill text test and a relay test that `POST /api/session/spawn` still gets 403 `relay_path_not_allowed`.

## 7. Plugin `cwdAccess` facade and migrations

Blocked by: 1, 3

- [ ] 7.1 Add `cwdAccess(ref)` to `ServerPluginContext` (`packages/dashboard-plugin-runtime/src/server/server-context.ts`): `readFile`, `list`, `stat`, `writeFile` (requires the existing cwd write admission), `git`. Add a manifest flag declaring worker support. Tests first: the local branch calls the existing guarded functions, the worker branch calls the broker, and an untrusted plugin gets no-op access.
- [ ] 7.2 OpenSpec: in `openspec/openspec-poll-worker-pool.ts` / `routes/openspec-routes.ts`, worker directories use local derivation over `cwdAccess` with no CLI spawn, a one-`fs.list` mtime gate, a 15 s poll while subscribed, and task toggle via `writeFile`. Verify the server-openspec-polling scenarios "Worker session shows its OpenSpec changes" and "Unchanged tree skips derivation", and that the local status-all parity tests pass unchanged.
- [ ] 7.3 Flows: `flows-plugin/src/server/flow-files.ts` opens through `cwdAccess`. Verify with a plugin test against a fake broker.
- [ ] 7.4 The KB (`kb-plugin/src/server/index.ts`, `reindex-runner.ts`), CodeGraph (`codegraph-plugin/src/server/codegraph-routes.ts`), automation file triggers (`automation-watcher.ts`, `file-trigger.ts`) and MCP client live list (`mcp-client-plugin/src/server/pi-runner.ts`) declare no worker support. Their routes answer `worker_unsupported` for worker cwds without touching the host filesystem. Verify one route test per plugin.

## 8. Vault delivery over the worker relay

Blocked by: 1

- [ ] 8.1 Tests first on the `vault-delivery-hub` decide seam: a relayed session with hub-proven TLS, task binding and `vaultDelivery` → delivered; each missing condition → `worker-relay-plain` / `worker-task-unbound` / `worker-not-opted-in`; deactivating the worker withdraws. Implement in `vault/vault-delivery-hub.ts` and add `vaultDelivery` to worker paired-device rows (absent = false).
- [ ] 8.2 Settings → Workers: a `vaultDelivery` toggle with a confirm naming the exfiltration risk, at tier `control`. Verify with a client component test and with the audit line on change.

## 9. "Not available on worker" UI states

Blocked by: 1

- [ ] 9.1 Add a shared client `WorkerUnavailable` state that maps codes `worker_offline`, `worker_op_timeout`, `worker_unsupported`, `worker_task_not_running`, `worker_task_gone`, `stale_task` and `worker_broker_disabled` to a one-line reason plus a retry/refetch where it applies. Tests first: a component test per code.
- [ ] 9.2 Wire it into the file viewer, search panel, terminal tabs, git panel (mutation buttons hidden), session diff, live preview, open-in-system, `/editor/`, KB, CodeGraph, automation and MCP client panels, and macOS-only tool surfaces for worker sessions. Verify with Playwright on the docker harness: a worker session shows no generic error toast for any listed feature.
- [ ] 9.3 The resume button on an offline-worker session offers "Fork onto another worker". Verify with a client test on `resume_result {code: worker_offline, offerFork}`.

## 10. Docs and integration gate

Blocked by: 2, 3, 4, 5, 6, 7, 8, 9

- [ ] 10.1 Delegate to DocScribe (caveman style): a feature-parity table and unavailable list in `packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx`; resume/fork/kill on workers in `sessions/start-stop-sessions.mdx`; the session locality seam in `docs/architecture.md`. Verify the docs-site build passes and the pages render.
- [ ] 10.2 Opt-in E2E budget gate (Playwright + docker worker): file read p50 ≤ 150 ms, keystroke echo p50 ≤ 100 ms, first grep result ≤ 500 ms on LAN; one round trip per family (fs, terminal, port-forward, resume). Verify that all pass before flipping the `worker.broker.enabled` default.

## Workflow follow-up

- Run the `review-code` and `Audit` subagents on the diff (security-hardening: containment, git-in-container, stream ids, vault opt-in).
- Archive the change after review, once the E2E gate passes.
