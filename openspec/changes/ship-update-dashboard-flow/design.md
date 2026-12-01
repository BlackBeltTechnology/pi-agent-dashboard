# Design: ship-update-dashboard-flow

## Context

See proposal.md (Why). The flow was built to be started by an automation. These parts break for a hand-run in someone else's checkout:

- `_lib.ts:7` `stateDir` → `.pi/automation/update-dashboard/`.
- `launch.ts:17-36`: if the dashboard is up, it spawns `_deferred-restart.mjs` detached. The watcher loop (`_deferred-restart.mjs:121-149`) exits only on `piGone && runsStopped()`. The run-record half is nearly inert: 26 of 31 logged watcher starts tracked `0 running run record(s)` (`restart.log`), because records finalize before the watcher samples them. The real gate is that the automation engine kills the pi it spawned after `flow_complete`. A hand-run's interactive pi never exits, so after `OVERALL_CAP_MS` (60 min) the watcher gives up without restarting.
- Resolver agent `model: @coding`. pi-flows skips an unresolvable `@role` and falls back to the parent model (`pi-flows/.../model-roles.ts:300-356`).
- `report.ts:9-15` shows `status.json.detail` only when `launched` is set. Otherwise it throws a bare "see last-error.log".
- `build` has `max_iterations: 3`. At the cap, the engine falls through to the next segment (`flow-execution.ts:789-791`, per the reviewer; the exact target is unverified), which is `launch`, so a still-broken tree could be restarted.

## Goals / Non-Goals

**Goals:** a hand-run `/dashboard:update` works end to end on any source checkout, the automation path keeps its current safety, and the commit contains only flow files.

**Non-Goals:** shipping or documenting an automation; a configurable port; Windows; a published package flow; README/FAQ docs; protecting against two updates running at once.

## Decisions

### D1: Infer the restart timing from the invoking pi's behaviour after completion

No mode flag. `launch` passes the watcher named arguments: `projectRoot` (`ctx.cwd`, used for `RUNS_DIR` and the restart command, as today), `resultsRoot` (`process.cwd()`, used only for the results lookup) and `flowName` (`ctx.flowName`). The watcher's exit condition becomes:

```
completed   := reportedAt set
               AND <resultsRoot>/.pi/flows/results/<flowName>.json mtime > watcher start
noLiveRun   := no run.json under <projectRoot>/.pi/automation/runs (any automation, re-scanned
               at decision time) has status "running" AND startedAt younger than 30 min
restartable := runsStopped() AND ( piGone
                                   OR (completed AND noLiveRun AND pi alive EXIT_GRACE_MS after completed) )
```

The `noLiveRun` re-scan is what makes the hand-run branch safe. Fast automation runs finalize before the watcher's start snapshot, but a slow one keeps a `running` record until it finalizes (`run-store.ts:369-399`). The engine kills the rpc pi only after finalizing on `flow_complete` (`engine.ts:1436-1455`; `flows.run` completion binding `automation-actions.ts:113-135`). The 30 min age limit matches the stale-run sweep default (`index.ts:290`), so a crashed record cannot block forever.

- **Automation run:** the engine finalizes on `flow_complete` and kills its pi, so `piGone` becomes true within seconds. This is the same path and the same timing as today.
- **Hand-run:** the interactive pi stays alive. `EXIT_GRACE_MS` (60 s) after completion, the watcher treats it as a hand-run and restarts.
- Either path then applies the existing `SETTLE_MS` and the existing viewer/health/open logic. `runsStopped()` stays as an extra conservative condition. If nothing qualifies by `OVERALL_CAP_MS`, the watcher gives up without restarting, as today.

`flow-summary` writes `results/<flowName>.json` on `flow:complete` into `process.cwd()` (`pi-flows/extensions/flow-summary/index.ts:98-102`). `flowName` is the discovery id, `dashboard:update` (`discovery.ts:232-236`). `flow.yaml` `name:` is ignored.

*Alternatives:*
- An explicit `scheduled` flow input set by the automation (the previous draft). Rejected:
  - a missing or pruned input defaults to the unsafe fast path;
  - the automation editor prunes `payload.inputs` keys the flow does not declare (`FlowInputWiring.tsx:93-121`);
  - an absent input reaches a code node as `""`.
- Guess from run records. Rejected: they are empty in practice, as the log counts above show.
- Read the host's `automationRun` stamp. Rejected: a code node cannot read that server-side metadata.

### D2: Gate the resolver on `@coding` resolution only

A new code-decision node `gate` (`ok` → `resolve`, `no-role` → `report`). Every edge that targets `resolve` today targets `gate` instead: `rebase.conflict`, `rebase.on_error`, `check.retry`, `build.fail`.

- **Position:** `gate` sits at step index 2, after `rebase` and before `resolve`. pi-flows applies `max_iterations` only on backward edges (`flow-execution.ts:755-790`). With this position, `check.retry → gate` and `build.fail → gate` stay backward, so both existing caps and `${{loop.check.iteration}}` keep working, and `gate.ok → resolve` is forward.
- On `no-role` while a rebase is in progress, `gate` runs `git rebase --abort` (autostash restores local changes) and says so in the reason.

- `ok` iff `resolveDefaultModel("@coding", readRoleConfigFromDisk()).kind === "role"`. `readRoleConfigFromDisk` is in `packages/shared/src/role-config-disk.ts:17` and reads only the role slice. `resolveDefaultModel` is in `role-schema.ts:232`. The bridge resolver reads the same `roles` map (spec `role-model-bindings`).
- The import of `@blackbelt-technology/pi-dashboard-shared/role-config-disk.js` resolves in a source checkout through the hoisted workspace link. It is wrapped in try/catch, and an import failure goes to `no-role` with the reason "role check unavailable".
- Assumption (stated in proposal Impact): the pi-dashboard bridge extension is loaded in the session, since it provides `model:resolve`. The gate does not require the dashboard server to be running.
- `gate` returns only the branch and a reason. It never logs or returns file content.

### D3: One `status.json` writer and a clear `report`

- `_lib.ts` gains `setDetail(cwd, text)` and `markBuilt(cwd)`, next to `markLaunched` and `markReported`. All writes go through `_lib`.
- `report.ts` puts `status.json.detail` into the thrown failure message when present. A `no-role` run therefore reads clearly in the flow card.

### D4: Never launch an unbuilt tree

`build.ts` calls `markBuilt` on success. `launch.ts` throws "build did not succeed" unless `status.json.built` is set. That throw goes to `report` via `on_error`. This covers the loop-cap fall-through whatever its exact engine target turns out to be.

### D4b: Preflight guards in the existing nodes

- `pull` first requires `<ctx.cwd>/package.json` `name === "@blackbelt-technology/pi-agent-dashboard"`. Otherwise it throws "not a pi-agent-dashboard checkout" → `report`. This stops a hand-run from another project building and writing there.
- `rebase` throws (→ `report`, not the resolver) when `git rev-parse @{u}` fails (no upstream branch).

### D5: Flow-owned state

`stateDir` → `.pi/flows/state/update-dashboard/`, gitignored as `.pi/flows/state/`, matching the ignored `.pi/flows/results/`. The resolver prompt path moves in the same edit. Every `_lib` writer runs `mkdirSync(stateDir, {recursive: true})` first and merges into the existing `status.json` (`{...readStatus(), ...}`), so a run that mixes old and new code cannot fail with ENOENT or drop keys. The `.ts.default` files are pi-flows generator output (`flow-generate.ts`), committed by the same precedent as `test-capabilities`. Running two updates at once is unsupported (see Risks).

### D6: Commit only the flow, from a worktree

- Upstream `.gitignore`: `.pi/flows/agents/` → `.pi/flows/agents/*` + `!.pi/flows/agents/dashboard-update-resolver.md`, plus `.pi/flows/state/`. Nothing else.
- The flow files are untracked in the main checkout. The implementation worktree first copies `.pi/flows/flows/dashboard/update/` and `.pi/flows/agents/dashboard-update-resolver.md` from the main checkout.
- Commit by pathspec. Verify the commit's file list against an allowlist, because unrelated files may be staged in the index.
- Right after the merge, the maintainer deletes the local untracked copies and runs `git pull` by hand. Otherwise the 09:20 run's `git pull` refuses to overwrite untracked files and falls into rebase → resolver. This step is mandatory, not optional.
- The maintainer adds `.pi/automation/` and `.pi/flows/flows/custom/` to the local `.git/info/exclude`. This step is mandatory.

## Risks / Trade-offs

- [The automation engine takes longer than `EXIT_GRACE_MS` to kill its pi after `flow_complete`] → while the run is not yet finalized, its `running` record blocks the restart (`noLiveRun`). Once it is finalized, a restart is harmless to it.
- [The gate checks that `@coding` is *assigned*, not that its model is *available*] → an assigned but unavailable model makes pi-flows fall back to the session model (`model-roles.ts:304-360`). Accepted as a known limit; the user's requirement is "role is set".
- [Two updates at once (two hand-runs, or a hand-run overlapping the 09:20 automation)] → shared state and checkout. Unsupported and documented. The automation's `concurrency: skip` only covers automation runs.
- [A hand-run restart drops the dashboard connection of the invoking session] → the same effect as a manual `pi-dashboard restart`. Bridges reconnect. Live automation runs in this repo block the restart (`noLiveRun`). Global-scope automation runs are not seen.
- [The resolver agent's deny-list is pattern-based (`git push*`, `rm -rf *`) and can be bypassed by variants] → existing behaviour. The agent only runs on an explicit hand-run or the maintainer's own automation.
- [pi-flows stops writing `results/<flowName>.json`] → a hand-run never qualifies for restart and the watcher logs the manual instruction. It fails safe.
- [Existing behaviour shipped as-is] → `bash -lc` / `spawnSync` when the dashboard facade is absent, rebase treats every failure as a conflict, port `8000`, `lsof`. Listed as limits in the proposal.
