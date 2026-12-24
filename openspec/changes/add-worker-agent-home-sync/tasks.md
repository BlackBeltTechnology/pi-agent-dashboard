# Tasks

## 1. Agent-home mirror and text sync down

Blocked by: none (within this change; the change as a whole is blocked by add-remote-worker-delegation)

- [ ] 1.1 Tests first on the `worker-protocol.ts` codec seam: hello `capabilities.agentHome: 1` + `agentHomeCache` (≤ 16 heads), `worker_spawn.agentHome`, `worker_task_status` phase `agent_home`, `worker_agent_home_checkpoint`/`_ack` round-trip with `v`; unknown fields ignored; change 1 codec tests unchanged. Add the frames and fields additively in `packages/shared/src/worker-protocol.ts` and the types in new `packages/shared/src/agent-home-manifest.ts`; verify all codec tests pass.
- [ ] 1.2 Tests first on the `buildMirrorTree(agentDir, scope)` seam (new) over fixture agent dirs:
  - D1 scope: context files, `agents/`, `prompts/`, `themes/`, hermes Markdown and `skills/`, `projects-memory/**`;
  - exclusions: `sessions/`, `*.bak*`, `*.old`, `*.corrupt-*`, `settings*.json`, `npm/`, `skills/`, `extensions/`, `trust.json`, unlisted roots;
  - credential files never opened (fs spy);
  - a credential-detection hit removes only that `§` entry;
  - ancestor context files folded with `<!-- host: <path> -->` markers.

  Implement `packages/server/src/worker/agent-home/agent-home-mirror.ts` (`hash-object` + `mktree`, commit only when the tree changes) and verify the tests pass.
- [ ] 1.3 Add `worker.agentHome.enabled` (default `false`), `required`, `snapshotMaxAge`, `checkpointInterval` and `excludeProjects` to server config. Add the optional paired-device field `memoryAccess` (absent = `none`) and `PUT /api/agent-home/workers/:workerId/policy` at `operate`. Verify on the fastify `inject` route seam:
  - flag off → no `agentHome` in `worker_spawn`, agent-home routes `agent_home_disabled`;
  - a worker-kind bearer on `/api/agent-home/*` → refused;
  - `read-write` without the confirm token → 400.
- [ ] 1.4 Implement `GET /api/worker/tasks/:taskId/agent-home/bundle` (bundle `main ^<advertised heads that pass cat-file -e>`, task-owner only, 404 otherwise, 32 MiB cap). Add it to `route-tiers.ts` (`operate`) and change 1's D5 worker allowlist. Verify with route tests (foreign worker 404, full bundle when nothing is advertised, empty delta when the head is current) and the route-tier table test.
- [ ] 1.5 Worker side, `packages/worker/src/agent-home/mirror-cache.ts`: fetch the bundle into `<workerHome>/agent-home.git` (`init --bare` + `fetch <bundle>`, never `clone`), advertise heads in hello, and quarantine a corrupt cache as in change 1. Verify with tests against a fake server: warm spawn transfers 0 text bytes; one added host entry transfers only its objects.
- [ ] 1.6 Observability: one `worker.agentHome` log line per down-sync (`direction:"down"`, store `text`, bytes, ms, outcome; no content), plus a latency histogram. Verify with a log-capture test.
- [ ] 1.7 Update `packages/server/src/worker/AGENTS.md` (new `agent-home/` subdir AGENTS.md scaffolded), `packages/shared/src/AGENTS.md` and `packages/worker/src/AGENTS.md` rows; verify `kb dox lint` is clean.

## 2. Per-task copy-on-write home, baseline and container mounts

Blocked by: 1

- [ ] 2.1 Tests first on the worker `assembleTaskHome()` seam (new), on temp dirs:
  - the text tree is checked out at the mirror commit into `<workerHome>/homes/<taskId>/`;
  - reflink is used when the FS supports it, else a full copy with `copyMs` reported;
  - two concurrent task homes are isolated, and the cache is byte-identical afterwards;
  - `.baseline.json` holds `{mirrorCommit, stores, generation}`.

  Implement and verify.
- [ ] 2.2 Mount layout (D5): after change 3's agent-dir generation, add the down-only files; bind-mount `pi-hermes-memory/`, `projects-memory/` and `context-mode/`; set `CONTEXT_MODE_DATA_DIR`. Never write `settings.json` or a change-3 path (collision → reported). Verify with the change 1 runtime-adapter stub seam: argv/mount golden test, `settings.json` untouched, and change 3 still wins on collision.
- [ ] 2.3 Store the baseline in the server task store (optional `agentHome` fields, atomic write as change 1 D10). On change 4 resume, create a fresh home and a new baseline tagged with the new generation. Verify with task-store tests: an old store file loads, and a resume gets a new baseline.
- [ ] 2.4 Status phase `agent_home` with per-store progress. A failed store starts the task without it unless `required` (`agent_home_failed`). Verify on the fake-worker-socket `worker-ws-handler` seam.
- [ ] 2.5 Update `packages/worker/src/agent-home/AGENTS.md` rows; verify they are present.

## 3. Text merge-back engine with scan, journal, quarantine and rollback

Blocked by: 2

- [ ] 3.1 Tests first on the `mergeCheckpoint()` engine seam (new) with the text adapter:
  - hermes `§` entry-wise 3-way: worker add → appended once;
  - worker delete applies only when host = baseline;
  - both-edited → host kept + worker entry under `<!-- worker <id> task <taskId> -->` + conflict counted;
  - other files use `git merge-file --diff3` host-wins;
  - a worker-deleted file is kept;
  - a down-only path change → `down_only_changed`;
  - `read` level → `merge_skipped_read_only`.

  Implement `merge-engine.ts` + `adapters/text.ts` and verify.
- [ ] 3.2 Host write discipline (D11): acquire the hermes lease in `.pi-hermes-locks.sqlite` (`mutation:<canonical path>`) only for a supported lock-DB fingerprint, else `merge_pending`; temp file + rename. Verify with a test that holds the lease and checks deferral, and with a test that a concurrent hermes-style writer never sees a torn file.
- [ ] 3.3 Implement `memory-scan.ts` (dashboard credential detection + injection/exfiltration patterns + invisible unicode) and quarantine storage. Tests first: an "ignore all previous instructions" entry and an API-key entry are quarantined with provenance, and approve applies through the adapter.
- [ ] 3.4 Journal + rollback (D12, D14): append-only `journal/<store>.jsonl` after commit, per-store FIFO, `(taskId, generation, seq)` replay → zero work, last-5 rollback for text with a `rollback_conflict` check. Verify with tests: a duplicate checkpoint applies nothing, and a rollback restores pre-merge entries.
- [ ] 3.5 Worker side: checkpoint commit `refs/agent-home/tasks/<taskId>/<gen>`, `bundle ^baseline`, `POST …/agent-home/checkpoints/:seq/text`, `worker_agent_home_checkpoint`, and re-send of unacked checkpoints after reconcile. Checkpoint at interval, on stop, on daemon SIGTERM, and in change 4 D8's ladder when present (bounded at 20 s). Verify with the fake-server test (kill after 2 checkpoints → both merged; replay is idempotent) and the server route test (bundle verify, ancestry, path allowlist, 32 MiB cap).
- [ ] 3.6 Run the `security-hardening` review on the merge path (untrusted bundles, scan bypass via unicode, operator-route isolation from worker bearers) and the `doubt-driven-review` on journal and mirror formats; record findings in this change; update AGENTS.md rows.

## 4. SQLite snapshot and chunk-delta transfer

Blocked by: 2

- [ ] 4.1 Probe `node:sqlite` `backup()` on the dashboard's Node floor, with fallback to the `sqlite3 .backup` CLI, else `snapshot_unavailable`. Tests first on the `snapshotStore()` + `chunkManifest()` seam (new): a snapshot under a concurrent WAL writer passes `integrity_check`; 64 KiB page-aligned chunks; whole-file sha256; a second snapshot after appending 1 % rows reuses ≥ 95 % of chunks. Implement `store-snapshot.ts` and verify.
- [ ] 4.2 Snapshot cache: re-cut only when the `(db, -wal)` size/mtime changed and the snapshot is older than `snapshotMaxAge`; keep the last 3 manifests per store. Verify with a fake clock.
- [ ] 4.3 Implement `GET /api/worker/tasks/:taskId/agent-home/stores/:storeId?have=<snapshotId>` (manifest + missing chunks stream, full when `have` is unknown, owner-only) in `route-tiers.ts` and the D5 allowlist. Verify with route tests.
- [ ] 4.4 Worker chunk store: verify each chunk and the assembled file, refetch once, then discard (`chunk_verify_failed`); keep the last 2 snapshots; LRU chunk GC (10 GB). Verify with a corrupted-chunk test and a GC test that never evicts a live task's snapshot.
- [ ] 4.5 Budget gate (`performance-optimization`): on a copy of a 400+ MB hermes DB, replay a day of synthetic hermes writes and assert delta ≤ 5 % of size; record the result in this change. Log `delta_ratio` on every ship.
- [ ] 4.6 Update AGENTS.md rows for the new server and worker files.

## 5. Project identity mapping

Blocked by: 2, 4

- [ ] 5.1 Tests first on the `deriveIdentity()` seam (new, shared): golden cases run the installed pi-hermes-memory `detectProject` and context-mode `resolveProject` derivations on fixture layouts and must match:
  - a host checkout;
  - a host linked worktree;
  - the cwd-basename migration bridge;
  - a change 1 worker worktree over `<workerHome>/cache/<repoKey>.git`, which must yield `<repoKey>.git` and `sha256(realpath(common dir))[:16]`.

  Implement `project-identity.ts`, version-gated per adapter, and verify.
- [ ] 5.2 Down translation in `assembleTaskHome()`: rename `projects-memory/<host>` to `<worker>`, update `memories.project`/`sessions.project` in the task copy only, and place the context-mode DB at `projects/<workerKey>/context.db`. Verify with a test: the cache snapshot is unchanged, and hermes, run against the task home, loads the host project memory.
- [ ] 5.3 Up translation helpers (project, cwd prefix, worktree) used by the adapters in groups 6–7. Verify with unit tests, including subdirectory cwds and other projects' rows left untouched.

## 6. hermes adapter merge-back

Blocked by: 3, 4, 5

- [ ] 6.1 Exporter script `/app/worker-agent-home-export.mjs` (image-provided). Tests first on the exporter seam over crafted DBs:
  - `memories` replaced by a view → `export_invalid`;
  - oversized text field → rejected;
  - rows above `max(HWM, ackedHWM)` only;
  - stats rows for memories at or below the HWM hit after baseline;
  - fingerprint emitted.

  Implement and verify.
- [ ] 6.2 Worker launches the exporter via the change 1 runtime adapter (`--network none`, non-root, task home only, readonly open). Verify with the runtime-adapter stub argv golden test.
- [ ] 6.3 Tests first on the `mergeCheckpoint()` seam with `adapters/hermes.ts`:
  - NDJSON schema validation and caps;
  - fingerprint gate → `schema_drift` sidecar;
  - memories `NOT EXISTS` on `(target, project, category, content)`, no id;
  - stats sum/max;
  - `sessions`/`messages` `INSERT OR IGNORE`, FTS hit via `message_fts`;
  - `extension_metadata`/`session_files` untouched;
  - ≤ 500 rows/txn with `busy_timeout`, `SQLITE_BUSY` → `merge_pending`;
  - rollback deletes the inserted keys and restores stats.

  Implement and verify.
- [ ] 6.4 Convergence test with the installed pi-hermes-memory: after the text and row merge, run its Markdown reconcile on the host fixture and assert no merged row is removed or duplicated (the D8 assumption).
- [ ] 6.5 Merge budget: a typical checkpoint (≤ 200 rows, ≤ 20 entries) merges in ≤ 2 s on a 400+ MB DB while a writer loops; the writer never errors. Record the result.
- [ ] 6.6 Update AGENTS.md rows.

## 7. context-mode adapter

Blocked by: 4, 5, 6

- [ ] 7.1 Extend the exporter for context-mode (`user_version = 7`; `events` with `seq` above the HWM). Tests first on the exporter seam.
- [ ] 7.2 Tests first on the `mergeCheckpoint()` seam with `adapters/context-mode.ts`: re-insert without `seq`, `worktree` rewritten to the host path, `NOT EXISTS` on `(session_id, kind, created_at, tool, key)`, unique cost index honoured, `sources`/`chunks*`/`line_units`/`meta` untouched, fingerprint gate. Implement and verify.
- [ ] 7.3 Down sync ships only the spawn repo's project DB (host key from 5.1). Verify that other project DBs are never read and that the legacy `~/.pi/context-mode` is not shipped.
- [ ] 7.4 Generic adapter: list unknown files in the task home (path, size, sha256), sidecar ≤ 16 MiB, never merged. Verify with a unit test.
- [ ] 7.5 Update AGENTS.md rows.

## 8. Config, models and MCP sanitize + rewrite

Blocked by: 1

- [ ] 8.1 Tests first on the `sanitizeConfig()` seam (new), golden JSON:
  - literal `apiKey`/headers/env and `!command` dropped; `$NAME`/`${NAME}` kept and collected into `requiredEnv`;
  - mcp stdio `npx`/`node` kept, a manifest-artifact command rewritten, a host-only absolute command → `enabled:false` `mcp_command_unavailable`;
  - loopback URL → `mcp_host_loopback`;
  - OAuth server → `mcp_oauth_not_delivered`, with `mcp-auth.json` never opened (fs spy);
  - home paths rewritten to `/home/pi`.

  Implement `config-rewrite.ts` and verify.
- [ ] 8.2 Wire `config/*` into the mirror (group 1) and the mount (group 2). Without change 3 present, manifest-artifact rewriting degrades to `mcp_command_unavailable`. Verify with a mirror-tree test.
- [ ] 8.3 Boundary test: with change 3's manifest resolved, no path is shipped by both capabilities (`provided_by_extension_manifest` reported). With the flag off, change 3 D6 exclusions hold verbatim.
- [ ] 8.4 Update AGENTS.md rows.

## 9. Secrets via vault bindings

Blocked by: 8 (runtime integration with add-worker-session-broker D12 when present)

- [ ] 9.1 Tests first: `requiredEnv` is resolved per worker against the vault bindings and change 4's `vaultDelivery` → `bound`/`unbound`, with no value ever read into the agent-home path (vault read spy). Expose it in `worker_task_status` and the policy GET. Verify on the route seam.
- [ ] 9.2 Security test across groups 1–8: run a full sync over a fixture agent dir with `auth.json`, `mcp-auth.json`, `plugin-credentials.json` containing sentinel values, and assert that no sentinel appears in the mirror objects, bundles, chunk packs, task home, exports or logs.
- [ ] 9.3 Run the `security-hardening` review on D10 (refresh tokens never delivered, no file synthesis) and record the findings.

## 10. UI: sync status, conflicts, provenance review, rollback

Blocked by: 3, 6, 9

- [ ] 10.1 Implement the operator routes `GET /api/agent-home/merges` (observe), `POST /api/agent-home/merges/:mergeId/rollback` and `POST /api/agent-home/quarantine/:entryId/{approve,reject}` (control). Verify on the route seam: tiers, worker bearer refused, unknown id 404.
- [ ] 10.2 Settings → Workers: `memoryAccess` selector with a risk confirm for `read-write`, and the unbound `requiredEnv` list with the vault remedy. Verify with component tests: the confirm is required and the keyboard path is accessible.
- [ ] 10.3 Task card agent-home badge (phase, per-store state, `merge_pending`, conflicts, quarantined) and the "Agent home merges" panel (provenance, conflict view, approve/reject, rollback with `rollback_conflict` shown). Verify with component tests and i18n parity (`scripts/i18n-parity`).
- [ ] 10.4 Update `packages/client` AGENTS.md rows for touched components.

## 11. Docs and integration gate

Blocked by: 1–10, 12

- [ ] 11.1 Docker E2E (existing harness, opt-in): a `read-write` worker task adds a memory and a failure, runs a context-mode tool, and stops. Then:
  - the host `MEMORY.md`/`failures.md`, hermes search and context-mode events show them once;
  - a replayed checkpoint changes nothing;
  - rollback removes them;
  - a warm re-spawn after a text-only host change has `agent_home` ≤ 3 s (p95 over 10 runs, reflink FS).

  Record the results.
- [ ] 11.2 Delegate to DocScribe (caveman style rule passed verbatim): promote D1 (scope/direction), D3 (snapshot + chunk delta), D6 (identity translation), D7 (sandboxed exporter), D8 (adapters), D13/D14 (trust, quarantine, rollback) and D18–D22 (session history) into `docs/architecture.md`. Add the docs-site remote-workers section (what syncs, trust levels, session history and its no-redaction warning, review/rollback, unbound env). Verify `kb dox lint` is clean.
- [ ] 11.3 Docker E2E for session history (existing harness, opt-in): a `historyAccess: read-write` worker task runs a history-mining command over `~/.pi/agent/sessions` and sees host sessions of two projects; pi `/resume` for the cwd lists the host cwd's sessions; a write to a host file fails; the task's new session appears on the host under the host-cwd dir with the translated header, provenance and one dashboard entry with the worker badge; a replay writes nothing; a warm history sync after appended host sessions transfers only the appended bytes within 2 s. Record the results.

## 12. Session history sync (two-way, all projects)

Blocked by: 1, 2 (the protocol codec, flag/policy route and per-task mount seam); change 4 D6 optional (without it the worker creates `<workerHome>/sessions/<taskId>` itself)

- [ ] 12.1 Tests first on the `encodeSessionDir()` + `readSessionHeader()` seam (new, shared): golden cases against the installed pi `session-manager.js` encoding (leading separator removed, `/` `\` `:` → `-`, `--…--` wrapping) and the v3 header schema; lossy names are never decoded. Implement and verify.
- [ ] 12.2 Tests first on the codec seam: hello `capabilities.sessionHistory: 1` + `historyCache {manifestId}`, `worker_spawn.agentHome.history`, checkpoint part `history`; old frames unchanged. Add `historyAccess` to the paired-device row and the policy route (separate confirm, worker bearer refused) and `worker.agentHome.history.*` config. Verify on the codec and fastify `inject` seams: flag off or level `none` → no history in `worker_spawn` and history routes refused.
- [ ] 12.3 Tests first on the `buildHistoryManifest()` seam (new, server) over fixture session trees: size ends at the last newline (partial line held back); 1 MiB block hashes; unchanged `(size, mtime)` not read (fs spy); growth re-hashes only the old last block and new bytes; shrink, same-size-new-mtime and first-block change → full re-hash; include/exclude globs on header `cwd`; header-less files skipped and counted; a new `manifestId` only on change. Implement `history/history-manifest.ts` and verify.
- [ ] 12.4 Tests first on the `planHistoryDelta()` seam: identical → `skip`, verified prefix → `append from`, prefix mismatch → `whole`, host-deleted → `delete`, known `manifestId` diff vs posted file states. Implement `history/history-plan.ts` and the routes `POST …/agent-home/history/plan` + `GET …/agent-home/history/files` (zstd probe with gzip fallback, cursor resume, owner-task only) in `route-tiers.ts` and change 1's D5 allowlist. Verify with route tests (foreign worker 404, cursor resume sends no earlier byte) and the route-tier table test.
- [ ] 12.5 Worker `applyHistoryStream()` in `packages/worker/src/agent-home/history-cache.ts`: `.partial` resume, per-range block verify, whole-file refetch once then `history_verify_failed`, temp + rename or in-place append, mode `0444`, LRU by dir under `history.cacheCap` with the task's host dir pinned (`history_truncated`). Tests first with a fake server: corrupted range, interrupted stream, cap eviction never drops the pinned dir.
- [ ] 12.6 Tests first on the worker `assembleSessionView()` seam with the runtime-adapter stub: writable root `<workerHome>/sessions/<taskId>` (created if change 4 is absent), one read-only bind per cached host dir, the `.sessions-host` fallback with dir symlinks above `history.maxMounts`, the worker-cwd alias dir of relative file symlinks that never shadow a regular file. Run the installed pi `SessionManager` listing over the assembled tree (alias sessions listed for the worker cwd) and assert a write through a link fails. Implement and verify.
- [ ] 12.7 Tests first on the `mergeWorkerSessions()` seam (new, server): regular files only (symlinks, empty mountpoint dirs skipped); strict header schema, id = file name, worktree containment (`history_outside_worktree`), 512 MiB / 2 GiB caps; header `cwd` and in-root `parentSession` rewritten, other lines byte-identical; host dir = `encodeSessionDir(hostCwd)`; provenance index entry (atomic, serialized); same size → skip; growth with matching prefix → append at `workerBytes + headerDelta`; foreign or locally edited host file, or changed worker prefix → `<timestamp>_<id>.worker-<taskId>.jsonl` + `history_conflict`; rollback moves unchanged files to trash, else `rollback_conflict`. Implement `history/history-merge.ts` + `history/session-provenance.ts` and the worker checkpoint part; verify.
- [ ] 12.8 Tests first on the `scanAllSessions()` / `discoverSessionsForCwd()` seams: a merged file gets `workerProvenance`; with a live or retained remote session of the same id, the scan attaches `hostSessionFile` and creates no second entry; `*.worker-*.jsonl` not listed. Then the client: worker badge + task link on merged sessions, Settings → Workers `historyAccess` selector with its confirm (no-redaction warning), history conflicts and rollback in the merges panel; component tests and i18n parity.
- [ ] 12.9 Budget gate (`performance-optimization`): on a 4 GB+ synthetic history, measure the cold ship once, then a day of synthetic appends: warm sync transfers only appended bytes (plus framing) and completes ≤ 2 s p95 on LAN; manifest refresh reads no unchanged file. Record the results in this change. Log one `worker.agentHome` line per history sync and merge (files, bytes, ranges, ms, outcome; no content).
- [ ] 12.10 Run the `security-hardening` review on history (default `none`, filter applied host-side, untrusted JSONL handling, no overwrite, audit log, the no-redaction statement in the confirm) and record the findings.
- [ ] 12.11 Update AGENTS.md rows for `packages/server/src/worker/agent-home/history/`, `packages/worker/src/agent-home/`, `packages/shared/src/` and `packages/server/src/session/` (scanner/discovery sidecars); verify `kb dox lint` is clean.

## 13. Model subscriptions through the worker relay

Blocked by: none

- [x] 13.1 Spike first: pi with a placeholder credential and a proxied `baseUrl`, a relay that swaps the authorization header, one real turn, then a second turn after the relay's token is replaced without restarting pi. If it fails, use the D24 fallback and revise the spec before 13.2. Done in S8 on macOS with pi 1.10.0.
- [ ] 13.2 Tests first (seam: worker-ws-handler with a fake socket): `worker_model_token` is sent only with opt-in + live task + observed TLS, renewed before expiry, never contains a refresh token, and stops on opt-out or revoke. Then implement on top of the existing provider-auth refresh.
- [ ] 13.3 Tests first (seam: relay HTTP): `/model/<provider>/*` reaches only that provider's fixed origin, replaces the authorization header, streams responses, and answers 503 `model_token_unavailable` without a token. Verify that no token appears in logs, `docker inspect`, container files or worker state on disk. Repeat the S8 turns, plus one with tool calls, in a task container with the worker image's pi version.
- [ ] 13.4 Opt-in with confirm in Settings › Workers (`modelSubscription`, tier `operate`) and task-card state; verify route and component tests.
- [ ] 13.5 Run `security-hardening` and `doubt-driven-review` on D24 and record the findings.

## Workflow follow-up

- Dashboard "continue locally" action for a finished worker session (check out `refs/worker/<taskId>`, then `pi --fork <hostFile>`), per design D23.
- Path-identical worker layout as an alternative to boundary translation (rejected for now in D20).

- Archive with `ship-change` after the E2E gate passes and the flag default is reviewed.
