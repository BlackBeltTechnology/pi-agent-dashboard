# Test Plan — dashboard-grant-pipeline-trust

Stage: design   Generated: 2026-12-10

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | pipeline-trust-approval: built from disk | EP | L1 | automated | untrusted config `verify.test = "npm test"`; create body adds `lines: ["x"]`, `reason: "evil"` | `POST /api/pipeline-trust/requests` (Fastify inject, local proof) | announced payload `lines` contains `verify.test = "npm test"`; serialized payload contains neither `"x"` nor `"evil"` |
| E2 | built from disk: worktree config | EP | L1 | automated | linked worktree whose config `verify.test` differs from the main checkout | create with `cwd` = worktree | payload hash = worktree's `commandsHash`; after approve, trust key = `<mainRoot>\0<hash>` |
| E3 | built from disk: bounded root | BVA | L1 | automated | admitted non-git folder `/tmp/a/b` without config; `/tmp/a/.pi/openspec-pipeline.json` exists | create with `cwd=/tmp/a/b` | 4xx `no_config`; registry pending count 0 |
| E4 | built from disk: subdirectory of checkout | EP | L1 | automated | git repo with config at root; `cwd` = `<repo>/packages/x` | create | request created with `projectRoot` = repo root |
| E5 | creation refusals | decision-table | L1 | automated | each of: caller `trustFile` ≠ server realpath; supplied hash ≠ computed; hash already trusted; no config; invalid config; git timeout | create | codes `other_trust_file`, `hash_mismatch`, `already_trusted`, `no_config`, `config_invalid` (with resolver lines), `git_unavailable`; no request created, no `pipeline_trust_request` broadcast |
| E6 | creation refusals: trustFile symlink | EP | L1 | automated | HOME reached through a symlink; caller passes the symlinked path | create | accepted (realpath-equal), not `other_trust_file` |
| E7 | creation refusals: ladder | decision-table | L1 | automated | kill switch on / host gate `report` / zero operators and no live boot parent / prompting disabled (HTTP vs WS open) | create | eligibility reason returned; prompting-disabled refuses HTTP create only, WS open still creates |
| E8 | keyed, bounded | state-transition | L1 | automated | pending request A (projectRoot R, hash H1) | create again with R+H1; then R+H2 | first returns A's id, pending count 1; second: A state `superseded`, new B pending |
| E9 | keyed, bounded: HTTP slots | BVA | L1 | automated | 0/1/2/3 HTTP creates for distinct roots | create | 1st and 2nd accepted, 3rd refused (slots full) |
| E10 | keyed, bounded: rate limit | BVA | L1 | automated | same projectRoot, HTTP, fake clock | 3 creates within 10 min (each superseding), then a 4th | 4th refused rate-limited; at 10 min + 1 ms accepted |
| E11 | keyed, bounded: human slots | BVA | L1 | automated | both HTTP slots full | WS `pipeline_trust_open` ×2 then ×3 | first two open; third refused; HTTP slot usage unchanged |
| E12 | keyed, bounded: TTL | BVA | L1 | automated | pending request, fake clock | approve at 9:59.999 vs 10:00.001 | first approved; second refused `expired`, trust file unchanged |
| E13 | web approval: capability gate | decision-table | L1 | automated | pending request; sockets: capability+operate, no capability, capability+observe-tier | send `pipeline_trust_response` approve with correct phrase | only capability+operate records trust; others dropped (drop counter +1), request still pending |
| E14 | web approval: phrase | BVA | L1 | automated | hash `6af91300…`; phrases `trust 6af9130`, `trust 6af91300`, `trust 6af913000`, `Trust 6af91300`, `` | approve | only `trust 6af91300` records; others → `pipeline_trust_reply` code `phrase`, file unchanged |
| E15 | web approval: no HTTP settle | EP | L1 | automated | route table | enumerate registered `/api/pipeline-trust/*` routes | no route other than `native-result` takes a decision; `native-result` with `trusted` while untrusted leaves state pending |
| E16 | approval re-verifies | state-transition | L1 | automated | pending request; config edited after create | approve with original phrase | reply `hash_mismatch`; file unchanged |
| E17 | approval re-verifies: first transition wins | state-transition | L1 | automated | request denied (or expired, superseded) | late approve | refused; state unchanged |
| E18 | approval writes shared store | EP | L1 | automated | approved request in main checkout | run `trust --check` (CLI, cwd = main checkout and a same-config worktree) | both exit 0 |
| E19 | native-only | decision-table | L1 | automated | env `PI_DASHBOARD_ELECTRON_INSTANCE` set/unset × boot parent alive true/false | capability socket approves | refused `native_only` only for set+alive; accepted otherwise |
| E20 | native routes: verified proof only | decision-table | L1 | automated | callers: loopback+verified proof; loopback no proof; bearer device; OAuth cookie; trusted-network peer; loopback+`X-Forwarded-For` | `GET native/pending`, `POST native-result` | only the first is admitted; others refused, no state change |
| E21 | native-result cannot approve | EP | L1 | automated | pending, hash not trusted | `native-result {result:"trusted"}` with valid proof | state stays pending, file unchanged; with hash trusted beforehand → `approved` |
| E22 | status surface | decision-table | L1 | automated | folders: no config / invalid config / untrusted / trusted | `GET /api/pipeline-trust/status?cwd=` | `{hasConfig,valid,trusted}` = (F,-,-), (T,F,-), (T,T,F), (T,T,T); no config command spawned (spawn spy count 0) |
| E23 | status surface: admission | EP | L1 | automated | unadmitted `cwd`; indeterminate admission | status | refused; indeterminate → 503 `cwd-admission-unavailable`; admission released in both |
| E24 | trust --request: no untrusted value used | EP | L1 | automated | config `dashboard.url = "http://evil.test"`; fetch spy | run `trust --request` | no fetch to `evil.test`; dials `localDialHost(bindHost)` literal |
| E25 | trust --request: host discovery | decision-table | L1 | automated | `PI_DASHBOARD_HOST` set/unset × `bindHost` `::1` / absent | run | dial URL host = env value, else `[::1]`, else `127.0.0.1`; proof header present |
| E26 | trust --request: exit codes | state-transition | L1 | automated | mocked dashboard sequences: pending→trusted; pending→denied; →expired; →superseded; 404; 3 connection errors; no token; 11 min deadline (fake clock) | run | exit 0 only for trusted; all others exit 4 with stderr naming `trust --grant` |
| E27 | trust --request: other trust file | EP | L1 | automated | server responds `other_trust_file` | run | exit 4; server pending count unchanged |
| E28 | trust --grant stays TTY-only | EP | L1 | automated | non-TTY stdin | `trust --grant` | exit 4, file unchanged (existing behaviour preserved) |
| E29 | skills step 0 | EP | L1 | automated | plan-proposal / ship-it / ship-change SKILL.md | skill-contract test reads step 0 | text runs `trust --request` only in interactive runs, continues only on exit 0, headless path keeps `SHIP_IT_BLOCKED.md` |
| E30 | Electron main approval | state-transition | L1 | automated | injected dialog/fetch/timers; pending request from launched server | box → Show all → close → Trust | Show all window created with no preload and a `file:` bundled page; box re-shown after close; `recordTrust` called once after a state re-read |
| E31 | Electron main: default deny + timeout | decision-table | L1 | automated | injected dialog returning cancel id / Escape; fake clock 120 s with Show all open | approval | no write; `native-result denied` posted; Show all window closed at 120 s |
| E32 | Electron main: stale request | state-transition | L1 | automated | request becomes expired/superseded/denied while the box is open | Trust | no `recordTrust`; no `native-result trusted` |
| E33 | Electron main: one approval per id | EP | L1 | automated | same pending id in two consecutive polls | poll ×2 | `showMessageBox` called once |
| E34 | Electron main: only the launched server | EP | L1 | automated | attach-mode launch | start module | no native-pending polling; no requests served |
| E35 | trust-core export | EP | L1 | automated | `@blackbelt-technology/pi-dashboard-openspec-pipeline/trust-core.js` | import from a server test | resolves the source module; `findMainRootAsync` on timeout rejects `git_unavailable` (no fallback) |
| E36 | vendored copies | EP | L1 | automated | `src/vendored/` proof helpers + trust writer (pipeline) and Electron's writer copy | drift test | byte-equal to sources after the header line |
| E37 | bundle-server | EP | L1 | automated | `BUNDLED_WORKSPACE_PKGS` + a fixture manifest with `scripts.prepare` | run the manifest-rewrite step | `openspec-pipeline` included; `scripts.prepare` absent in the bundled manifest |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | status surface (fail-closed git, async) | threshold | L1 | automated | `git` stub that sleeps 30 s, 5 parallel status calls | each call returns `git_unavailable` ≤ 5.5 s; a concurrent `/api/health` inject answers ≤ 100 ms (event loop not blocked) | one run |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | web dialog | state-transition | L1 | automated | `PipelineTrustDialog` (RTL) with hash `6af91300…` | type `trust 6af9130`, then `0` | Trust disabled, then enabled; Deny / Escape / close each send `pipeline_trust_response` deny |
| F2 | web dialog: native-only | EP | L1 | automated | request with `nativeOnly: true` | render | no phrase input, no Trust; text "Approve in the desktop app" |
| F3 | web dialog: refusal replies | decision-table | L1 | automated | replies `hash_mismatch` / `expired` / `phrase` / `native_only` | receive reply | matching notice shown; `hash_mismatch` offers Copy command `openspec-pipeline trust --grant` |
| F4 | trust settled elsewhere | async-convergence | L1 | automated | dialog open for id X | `pipeline_trust_state {id:X, state:"approved"}` arrives | dialog closes; folder row no longer untrusted after status refetch |
| F5 | reload restores dialog | state-transition | L1 | automated | pending request; gateway test socket reconnects and gets a capability | capability issued | snapshot `pipeline_trust_request` sent to that socket only |
| F6 | per-folder surface | decision-table | L3 | automated | docker harness with two folders: untrusted config, trusted config | open Settings → OpenSpec | only the untrusted folder shows "Pipeline config untrusted" + Review & trust; click opens the dialog |
| F7 | native box look | visual | — | manual-only | macOS, Electron app with a 19-line config | agent runs `trust --request` | box shows project, full hash, 8 lines, "…and 11 more", Deny default; Show all window readable, scrolls, Back returns to the box [judgment: OS dialog rendering] |
| F8 | dialog look, both themes | visual | — | manual-only | web dialog, dark + light, phone width | open dialog | long lines wrap, nothing clipped [judgment: visual] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | trust settled elsewhere (2 s observer) | fault-injection (external write) | L1 | automated | pending request; trust written by the terminal path (direct `recordTrust`) | advance fake clock 2 s | state `approved`; `pipeline_trust_state` broadcast |
| X2 | trust --request wait | fault-injection (abort) | L1 | automated | dashboard stops after create (connection refused) | wait loop | exits 4 after the 3rd consecutive connection error |
| X3 | trust --request wait | fault-injection (restart) | L1 | automated | server restart drops the registry | poll | 404 → exit 4 |
| X4 | atomic write | fault-injection (crash) | L1 | automated | writer killed between temp write and rename (simulated throw) | `loadTrust` | previous map intact; no truncated file; temp file name unique per write |
| X5 | atomic write (Windows) | fault-injection (EPERM) | L1 | automated | `rename` throws EPERM twice then succeeds | `recordTrust` | succeeds on the 3rd try; a 4th consecutive EPERM rejects |
| X6 | Electron main | fault-injection (abort) | L1 | automated | launched server unreachable during poll | poll | no dialog; next poll retries; no crash |
| X7 | create path (HTTP) | fault-injection (abort) | L1 | automated | admission throws / indeterminate | HTTP create | 503 `cwd-admission-unavailable`; token released |
| X8 | create path (WS) | fault-injection (abort) | L1 | automated | admission throws / indeterminate | WS `pipeline_trust_open` | `pipeline_trust_reply` with the admission code; token released |

---

## Coverage summary

- Requirements covered: 11/11 (pipeline-trust-approval 10, openspec-pipeline-config 1)
- Scenarios by class: edge 37 · perf 1 · frontend 8 · error 8
- Scenarios by level: L1 50 · L2 0 · L3 1 · manual 2
- Scenarios by disposition: automated 52 · manual-only 2

## New infra needed

- none (Electron main logic is tested through injected seams under `packages/electron/src/**/__tests__`)
