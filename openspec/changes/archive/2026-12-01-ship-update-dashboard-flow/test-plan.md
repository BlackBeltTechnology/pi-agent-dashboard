# Test Plan: ship-update-dashboard-flow

Stage: design   Generated: 2026-12-01

Level homes:
- L1 = vitest project `.pi/flows/flows/dashboard/update/` (`vitest.config.ts` + `__tests__/*.test.ts`), registered in the root `vitest.config.ts` like `.pi/skills/ship-batch`. Handlers are driven directly with a fake `Symbol.for("pi-dashboard.flow-tools")` facade on `globalThis`, and real git runs in `mkdtemp` repos.
- pi-flows is not in the repo's `node_modules`, so engine runtime behaviour is covered by static `flow.yaml` assertions plus handler units. Live end-to-end runs that restart the maintainer's real dashboard are `manual-only`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | D1 restart condition | decision-table | L1 | automated | `decideRestart({runsStopped, piGone, completed, noLiveRun, aliveMsSinceCompleted})` over all 2^4 flag combinations with alive=60 000 ms | call | `restart:true` exactly when `runsStopped && (piGone \|\| (completed && noLiveRun && alive>=60000))`; returned `branch` is `"piGone"` or `"hand-run"` accordingly, else `restart:false` |
| E2 | D1 grace boundary | BVA | L1 | automated | `runsStopped, !piGone, completed, noLiveRun`; `aliveMsSinceCompleted` = 59 999 / 60 000 / 60 001 | call `decideRestart` | 59 999 → `restart:false`; 60 000 and 60 001 → `restart:true, branch:"hand-run"` |
| E3 | D1 live-run age boundary | BVA | L1 | automated | tmp `projectRoot/.pi/automation/runs/<p>/<c>/run.json` `{status:"running", startedAt: now-1 799 000}`, then `now-1 800 001` | `scanLiveRuns(projectRoot, now)` | 29m59s → `noLiveRun:false`; 30m00.001s → `noLiveRun:true` (stale, ignored) |
| E4 | D1 live run of ANY automation, nested, appearing after watcher start | state-transition | L1 | automated | empty runs dir at t0; at t1 write `runs/2026-12-01-ship-dispatch-00001/2026-12-01-ship-dispatch-00002/run.json` `{name:"ship-dispatch", status:"running", startedAt:t1}` | `scanLiveRuns` at t0, then at t1 | t0 → `noLiveRun:true`; t1 → `noLiveRun:false` (re-scan at decision time, any automation name) |
| E5 | D1 completion requires a fresh results file | EP | L1 | automated | `status.json.reportedAt` set; `resultsRoot/.pi/flows/results/dashboard:update.json` with mtime = watcherStart-1 s, then watcherStart+1 s | `isCompleted(resultsRoot, flowName, watcherStart, status)` | stale mtime → `false`; fresh mtime → `true`; fresh file but no `reportedAt` → `false` |
| E6 | D2 gate role predicate | decision-table / EP | L1 | automated | tmp HOME `providers.json` roles.coding ∈ {`"anthropic/x"`, `"anthropic/x:high"`, `""`, absent, `"no-provider"`}, plus garbled JSON and missing file | run `gate` handler (homeDir injected) | `"anthropic/x"` and `"anthropic/x:high"` → `{branch:"ok"}`; every other input → `{branch:"no-role"}` with reason mentioning `@coding` |
| E7 | D2 import failure | fault-injection (abort) | L1 | automated | role-config module import stubbed to throw | run `gate` | `{branch:"no-role"}`, reason contains `role check unavailable`; the handler does not throw |
| E8 | D2 never leaks credentials | invariant | L1 | automated | `providers.json` holding roles.coding unset and `apiKey: "SENTINEL-7f3a"` in another key | run `gate` | the string `SENTINEL-7f3a` appears in none of: return value, `ctx.logger` calls, `ctx.setSummary` calls, `status.json`, `last-error.log` |
| E9 | D2 `no-role` aborts an in-progress rebase | state-transition | L1 | automated | mkdtemp repo with upstream and a conflicting local commit, `git rebase @{u}` stopped on conflict; no `coding` role | run `gate` | `{branch:"no-role"}`; `git rev-parse --git-path rebase-merge` dir is absent afterwards; local commit still at HEAD; reason contains `rebase aborted` |
| E10 | D2 gate position keeps the loop caps | static structure | L1 | automated | parsed `flow.yaml` | load + index steps | `steps[2].id === "gate"`; `check.branches.retry === "gate"` and `build.branches.fail === "gate"` with target index ≤ source index (backward); `check.max_iterations === 3`, `build.max_iterations === 3`; `gate.branches = {ok:"resolve", "no-role":"report"}`; `rebase.branches.conflict === "gate"`, `rebase.on_error === "gate"`; no edge targets `resolve` except `gate.ok` |
| E11 | D2 `resolve` is not reachable without the gate | static structure | L1 | automated | parsed `flow.yaml` | collect every `branches` value and `on_error` | the only reference to `resolve` is `gate.branches.ok` |
| E12 | D4b cwd guard | EP | L1 | automated | mkdtemp dir whose `package.json` is `{name:"other-project"}`, and one with no `package.json` | run `pull` | throws an error containing `not a pi-agent-dashboard checkout`; neither `.pi/flows/state` nor `.pi/automation` is created in that dir; no `git` command reaches the facade |
| E13 | D4b no upstream branch | fault-injection | L1 | automated | mkdtemp repo (correct `package.json` name) on a branch with no upstream | run `rebase` | throws (it is not the `conflict` branch); error contains `no upstream`; no rebase-merge dir exists |
| E14 | D4 never launch an unbuilt tree | decision-table | L1 | automated | `status.json` without `built`, then with `built:true`; fake facade answering `pi-dashboard status` = not running and `start`/`open` = ok | run `launch` | without `built` → throws `build did not succeed` and the facade received no `pi-dashboard start`; with `built` → facade received `pi-dashboard start` |
| E15 | D3 report surfaces detail | EP | L1 | automated | `status.json` = `{detail:"no @coding role"}` (not launched); `{launched:true, detail:"ok"}` | run `report` | first → throws, message contains `no @coding role`; second → returns `{status:"ok"}`-shaped output, summary contains `ok` |
| E16 | D5 writers create dir + merge keys | state-transition | L1 | automated | `stateDir` absent | `markBuilt` → `markLaunched` → `setDetail` → `markReported` | dir is created; final `status.json` holds `built`, `launched`, `detail` and `reportedAt` together |
| E17 | Contract: no `.pi/automation` writes | invariant | L1 | automated | mkdtemp dashboard-named checkout, fake facade making every command succeed, dashboard "not running" | run `pull` → `build` → `launch` → `report` | `.pi/automation` does not exist under the temp root afterwards; `.pi/flows/state/update-dashboard/status.json` exists |
| E18 | D1 watcher arguments | EP | L1 | automated | `ctx.cwd = /tmp/A`, `process.cwd()` = `/tmp/B`, `ctx.flowName = "dashboard:update"`, fake facade with dashboard "running", `child_process.spawn` mocked | run `launch` | spawn argv carries `projectRoot=/tmp/A`, `resultsRoot=/tmp/B`, `flowName=dashboard:update`; spawned `detached:true` |
| E19 | D6 gitignore contract | EP | L1 | automated | repo root `.gitignore` | `git check-ignore --no-index` on `.pi/flows/agents/other.md`, `.pi/flows/agents/dashboard-update-resolver.md`, `.pi/flows/state/update-dashboard/status.json` | exit codes 0, 1, 0 respectively |
| E20 | Wording | static | L1 | automated | `flow.yaml` + `dashboard-update-resolver.md` text | regex `/daily/i` | no match |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | D1 hand-run restart, live | live run | — | manual-only | dashboard running; run `/dashboard:update` by hand in an interactive pi | flow reaches `report` | within about 60 s + SETTLE_MS of completion `restart.log` shows `branch=hand-run`, the dashboard serves a new `/api/health` pid, and the interactive session is still alive |
| X2 | Contract 3 automation path, live | live run | — | manual-only | local `update-dashboard` automation "Run now" | run completes | `restart.log` shows `branch=piGone`; the run card is terminal before the restart timestamp; no `session ended before completion` error on the run |
| X3 | D6 post-merge local upgrade | live run | — | manual-only | merged `develop`; local untracked copies deleted; `git pull` | next automation run | the run reaches `report` successfully; `git ls-files .pi/flows/flows/dashboard/update` lists the tracked files |

---

## Coverage summary

- Requirements covered: D1, D2, D3, D4, D4b, D5, D6, contract 1/3/5 → 10/10
- Scenarios by class: edge 20 · perf 0 · frontend 0 · error 3
- Scenarios by level: L1 20 · L2 0 · L3 0 · manual 3
- Scenarios by disposition: automated 20 · manual-only 3

## New infra needed

- Vitest project for the flow handlers: `.pi/flows/flows/dashboard/update/vitest.config.ts` (include `__tests__/**/*.test.ts`, environment node, pool forks), plus one entry in the root `vitest.config.ts` projects list. Precedent: `.pi/skills/ship-batch`. Unverified: whether pi-flows discovery tolerates `__tests__/` and `vitest.config.ts` inside a flow folder. Check this with the flow showing in the catalog after the first task.
- Testability: the watcher's decision logic moves into an importable `_restart-decision.mjs` exporting `decideRestart`, `scanLiveRuns` and `isCompleted`, which `_deferred-restart.mjs` imports. `gate` accepts an injectable `homeDir` for tests.
