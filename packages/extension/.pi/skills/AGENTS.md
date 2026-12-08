# DOX — packages/extension/.pi/skills

Files in this directory. One row per file. Non-source area. Skills bundled with the
pi-dashboard bridge extension; ship inside the published package. Rows relocated from
`.pi/skills/AGENTS.md`, which indexed them at a path they never occupied.

| File | Purpose |
|------|---------|
| `browser/SKILL.md` | Router for bundled `browser` skill. Step 0a preflight (`pi-dashboard-ensure`, registry check, never auto-install); Step 1 challenge hook → `references/challenge.md`;… → see `browser/SKILL.md.AGENTS.md` |
| `browser/references/challenge.md` | AUTHORED. Pause/resume discipline for interactive anti-bot challenges (Turnstile, hCaptcha, reCAPTCHA, browser check); keep the same session, hand completion to the user, resume it. → see `browser/references/challenge.md.AGENTS.md` |
| `browser/references/dashboard-relay.md` | AUTHORED. Drive user's real logged-in Chrome via Pi Dashboard browser relay (same host): Playwright Chrome Extension pairs with dashboard, returns loopback CDP URL for `agent-browser connect`. |
| `browser/references/desktop.md` | AUTHORED. Native desktop control via `agent-desktop` (agent-browser.dev/desktop): install, TCC responsible process = `pi-dashboard.app` (not node/terminal), `tccd` log + TCC.db diagnosis, unsigned-app `-67050` fix (ad-hoc `codesign` + `tccutil reset` + re-grant), verify. |
| `browser/references/electron.md` | Vendored agent-browser Electron-app automation reference. → see `browser/references/electron.md.AGENTS.md` |
| `browser/references/own-browser.md` | AUTHORED. Drive the user's own logged-in browser via Panerelay… → see `browser/references/own-browser.md.AGENTS.md` |
| `browser/references/web.md` | Vendored agent-browser core reference (CLI 0.41.2). Core loop: `snapshot -i` → @eN refs; waits, semantic `find`, tabs,… → see `browser/references/web.md.AGENTS.md` |
| `browser/scripts/check-panerelay.sh` | AUTHORED. Panerelay diagnostic; key=value + `NEXT=`… → see `browser/scripts/check-panerelay.sh.AGENTS.md` |
| `browser/UPSTREAM.md` | Vendoring provenance + refresh procedure. Records upstream tag/SHA/CLI version; marks `own-browser.md`, `challenge.md` + `check-panerelay.sh` authored, exempt from refresh. |
| `canvas-webapp/SKILL.md` | Bundled skill: render a web app on the dashboard canvas. Canvas loopback `kind:"url"` loads under… → see `canvas-webapp/SKILL.md.AGENTS.md` |
| `pi-dashboard/commands/` | `/dashboard:*` slash-command templates (33 `dashboard-*.md`). → see `pi-dashboard/commands/.AGENTS.md` |
| `pi-dashboard/commands/dashboard-flow-abort.md` | LLM-bound command. Runs generic bus verb `plugin flows flow.abort --session <id-prefix>` (bus has no flows-specific verb; REST twin POST /api/plugins/flows/control). See change: externalize-flows-and-subagents. Reports result. Usage `/dashboard:flow-abort <id-prefix>`. |
| `pi-dashboard/commands/dashboard-git-branches.md` | LLM-free bash command. curl `$PI_DASHBOARD_BASE/api/git/branches?cwd=$PWD`, jq prints branches, current marked `*`. |
| `pi-dashboard/commands/dashboard-git-init.md` | LLM-bound command. POST /api/git/init body {"cwd":"<cwd>"}. Defaults cwd to `$PWD` if no arg. Usage `/dashboard:git-init [cwd]`. |
| `pi-dashboard/commands/dashboard-git-stash-pop.md` | LLM-bound command. POST /api/git/stash-pop body {"cwd":"<cwd>"}. Defaults cwd to `$PWD` if no arg. Usage `/dashboard:git-stash-pop [cwd]`. |
| `pi-dashboard/commands/dashboard-list-models.md` | LLM-bound command. GET $BASE/api/models; `annotated` arg → /api/models?annotated=1 adds `excludedReason`… → see `pi-dashboard/commands/dashboard-list-models.md.AGENTS.md` |
| `pi-dashboard/commands/dashboard-peer-list.md` | LLM-free bash command. curl `$PI_DASHBOARD_BASE/api/known-servers`, jq prints `label host:port`. |
| `pi-dashboard/commands/dashboard-peer-scan.md` | LLM-free bash command. POST `$PI_DASHBOARD_BASE/api/discover-servers`, jq prints `host:port v<version> (local)`. |
| `pi-dashboard/commands/dashboard-pin-list.md` | LLM-free bash command. curl `$PI_DASHBOARD_BASE/api/pinned-dirs`, jq prints each pinned dir. |
| `pi-dashboard/commands/dashboard-proposal-archive.md` | LLM-free bash command. curl `$PI_DASHBOARD_BASE/api/openspec-archive?cwd=$PWD`, jq prints `date name` newest first. |
| `pi-dashboard/commands/dashboard-proposal-attach.md` | LLM-bound command. Resolve `<id-prefix>`, POST /api/session/<full-id>/attach-proposal body {"changeName":"<change-name>"}. Usage `/dashboard:proposal-attach <id-prefix> <change-name>`. |
| `pi-dashboard/commands/dashboard-proposal-detach.md` | LLM-bound command. Resolve `<id-prefix>`, POST /api/session/<full-id>/detach-proposal body {}. Usage `/dashboard:proposal-detach <id-prefix>`. |
| `pi-dashboard/commands/dashboard-server-config.md` | LLM-free bash command. curl `$PI_DASHBOARD_BASE/api/config`, jq pretty-prints (secrets redacted). |
| `pi-dashboard/commands/dashboard-server-health.md` | LLM-free bash command. curl `$PI_DASHBOARD_BASE/api/health`, jq prints `ok pid uptime`. |
| `pi-dashboard/commands/dashboard-server-tunnel-off.md` | LLM-bound command. POST /api/tunnel-disconnect, then GET /api/tunnel-status confirms inactive. Usage `/dashboard:server-tunnel-off`. |
| `pi-dashboard/commands/dashboard-server-tunnel-on.md` | LLM-bound command. POST /api/tunnel-connect, then GET /api/tunnel-status reports public URL. Usage `/dashboard:server-tunnel-on`. |
| `pi-dashboard/commands/dashboard-server-tunnel-status.md` | LLM-free bash command. curl `$PI_DASHBOARD_BASE/api/tunnel-status`, jq prints `status url serverOs`. |
| `pi-dashboard/commands/dashboard-session-abort-all.md` | LLM-bound command. GET /api/sessions lists streaming/active; confirms scope with user (all / current cwd /… → see `pi-dashboard/commands/dashboard-session-abort-all.md.AGENTS.md` |
| `pi-dashboard/commands/dashboard-session-abort.md` | LLM-bound slash command `/dashboard:session-abort <id-prefix>`. Resolves id-prefix via GET /api/sessions, POSTs /api/session/<full-id>/abort. |
| `pi-dashboard/commands/dashboard-session-diff.md` | LLM-free bash slash command `/dashboard:session-diff <id-prefix>`. Resolves id then curls /api/session-diff?sessionId=, prints per-file gitDiff. |
| `pi-dashboard/commands/dashboard-session-fork.md` | LLM-bound slash command `/dashboard:session-fork <id-prefix>`. POSTs /api/session/<full-id>/resume with body {"mode":"fork"}, reports new session id. |
| `pi-dashboard/commands/dashboard-session-hide.md` | LLM-bound slash command `/dashboard:session-hide <id-prefix>`. POSTs /api/session/<full-id>/hide to hide session from dashboard list. |
| `pi-dashboard/commands/dashboard-session-info.md` | LLM-free bash slash command `/dashboard:session-info <id-prefix>`. Fetches /api/sessions and prints every field of the matched session. |
| `pi-dashboard/commands/dashboard-session-kill.md` | LLM-bound slash command `/dashboard:session-kill <id-prefix>`. DESTRUCTIVE: confirms with user then POSTs /api/session/<full-id>/shutdown to terminate session process. |
| `pi-dashboard/commands/dashboard-session-list-active.md` | LLM-free bash slash command `/dashboard:session-list-active`. Filters /api/sessions for status streaming|active, prints 8-char id status name cwd. |
| `pi-dashboard/commands/dashboard-session-list-here.md` | LLM-free bash slash command `/dashboard:session-list-here`. Filters /api/sessions for cwd==$PWD, prints 8-char id status name. |
| `pi-dashboard/commands/dashboard-session-list.md` | LLM-free bash slash command `/dashboard:session-list`. Prints /api/sessions rows: 8-char id status name cwd. |
| `pi-dashboard/commands/dashboard-session-model.md` | LLM-bound slash command `/dashboard:session-model <id-prefix> <provider/modelId>`. Splits arg on '/', POSTs /api/session/<full-id>/model {provider, modelId}. |
| `pi-dashboard/commands/dashboard-session-rename.md` | LLM-bound slash command `/dashboard:session-rename <id-prefix> <name>`. POSTs /api/session/<full-id>/rename {name}. |
| `pi-dashboard/commands/dashboard-session-resume.md` | LLM-bound slash command `/dashboard:session-resume <id-prefix>`. POSTs /api/session/<full-id>/resume {"mode":"continue"}. |
| `pi-dashboard/commands/dashboard-session-spawn.md` | LLM-bound slash command `/dashboard:session-spawn [cwd]`. POSTs /api/session/spawn {cwd}; defaults cwd to current working directory. Reports new session id. |
| `pi-dashboard/commands/dashboard-session-tell.md` | LLM-bound slash command `/dashboard:session-tell <id-prefix> <text>`. POSTs /api/session/<full-id>/prompt {text}; reports 404 not found / 502 no bridge on failure. |
| `pi-dashboard/commands/dashboard-session-thinking.md` | LLM-bound slash command `/dashboard:session-thinking <id-prefix> <level>`. POSTs /api/session/<full-id>/thinking-level {level} (off|low|medium|high). |
| `pi-dashboard/commands/dashboard-session-unhide.md` | LLM-bound slash command `/dashboard:session-unhide <id-prefix>`. POSTs /api/session/<full-id>/unhide to restore a hidden session to the list. |
| `pi-dashboard/commands/README.md` | Documents `/dashboard:*` slash commands. Naming `/dashboard:<resource>-<verb>[-<modifier>]`; files… → see `pi-dashboard/commands/README.md.AGENTS.md` |
| `pi-dashboard/references/api-reference.agent.md` | Pull-only condensed map of `api-reference.md`. Includes Access Provisioning (`/api/access/provision*`). See change: add-access-provisioning. |
| `pi-dashboard/references/api-reference.md` | Complete REST API reference for skill. Access Provisioning section: `POST/GET /api/access/provision`, `GET .../:id`, operator-only `settle`/`dismiss-all`; refusal codes. See change: add-access-provisioning. |
| `pi-dashboard/references/recipes.md` | Multi-step orchestration recipes |
| `pi-dashboard/references/slash-commands.md` | Reference catalog of every `/dashboard:*` slash command with args and LLM-free vs LLM-bound classification. Naming grammar `/dashboard:<resource>-<verb>[-<modifier>]`. |
| `pi-dashboard/scripts/dashboard-api.sh` | Helper script with port auto-detection + auth |
| `pi-dashboard/SKILL.md` | Bundled skill: monitor + control dashboard from any pi session. Updated for archive/unarchive verbs and `/api/sessions/archived` endpoints. See change: archive-sessions-lazy-load. Quick reference gains Access Provisioning rows (add-access-provisioning). → see `pi-dashboard/SKILL.md.AGENTS.md` |
| `pi-dashboard/scripts/implement-it/decide.ts` | Pure implement-it dispatch decisions: `isChangeName`, `conventionFor` (`.worktrees/os-<c>` on `os/<c>`), `createBody`, `classifyCreate` (`created`/`registered`/`orphan`/`branch_exists`/`fatal`), `reuseCheck` (porcelain), `liveSessionsIn`, `preflightDecision` (healthy + `spawnStrategy: "headless"`, support policy), `summarizeSessionDiff` (`DIFF_BUDGET` 60000 chars total incl. markers, no per-file cap, per-file `serverTruncated`, malformed reply → `ok:false`). See change: implement-it. |
| `pi-dashboard/scripts/implement-it/dispatch.ts` | implement-it I/O CLI, one JSON line per run, exits after stdout flush. Verbs `health`, `create` (git `rev-parse`/`cat-file` ref check in main checkout → `base_not_found`/`change_not_in_base`, then `POST /api/git/worktree`), `orphan-cleanup`, `prompt-file`, `spawn` (`BusClient.spawn` with `gitWorktreeBase`/`attachProposal`/`initialPrompt`; `session_live`, `spawn_failed`, `spawn_unconfirmed`), `report` (`/api/session-diff?sessionId=`, non-2xx → unavailable). Imports `@blackbelt-technology/pi-dashboard-bus-client`, `../local-proof.ts`. One dispatcher per worktree (no lock). See change: implement-it. |
| `pi-dashboard/scripts/implement-it/prompt.ts` | `readPrompt(file, {delete})` byte-for-byte read; `newPromptFile(dir, change)` creates a unique 0600 prompt file (dir 0700) under `<git-common-dir>/implement-it/`. See change: implement-it. |
| `pi-dashboard/scripts/spawn-command.ts` | `dashboard-bus.ts spawn` verb. `spawnCommandOptions` / `runSpawnCommand`: `--prompt`/`--attach`/`--model`/`--thinking` → `BusClient.spawn`; prints `spawned <id>` + `warning: <text>` via `onWarning`. See change: add-spawn-model-choice. |
| `project-access/SKILL.md` | Bundled skill: map / suggest / provision a project's folder access via the dashboard; profile `.pi/access.json` v1; propose-only, never settles. → see `project-access/SKILL.md.AGENTS.md` |
| `project-init/profiles/coding/AGENTS.md.tmpl` | Coding-profile root `AGENTS.md` template. Overview + Code Instructions (think/simplicity/surgical/TDD/communication) + stack-substituted Commands + OpenSpec + Discipline-Skills table. Carries NO "Finding docs (READ discipline)" section — kb-extension injects READ+WRITE doctrine per turn; template copy would double-load and drift. Invariant asserted by `src/__tests__/project-init-doctrine-seeds.test.ts`. |
| `project-init/profiles/coding/prompts/plan-change.md` | Coding-profile prompt. Draft focused implementation plan: state assumptions, list files to touch, define verify step per task. Minimal — surgical changes only. Confirm before implementing. |
| `project-init/profiles/coding/prompts/tdd-loop.md` | Coding-profile prompt. TDD loop: write/update test → run, confirm fails for right reason → minimal implementation → re-run until green; refactor only with tests green. |
| `project-init/profiles/docs/prompts/draft-page.md` | Docs-profile prompt. Draft/revise doc page: lead with answer, one idea per section, scannable headings, present tense, active voice, concrete examples/commands/paths, surgical edits. |
| `project-init/SKILL.md` | Bundled skill: scaffold bare dir into configured pi project; Step 4c opt-in folder access via `project-access`; Step 6b opt-in `setup-openspec-pipeline` offer (coding + `openspec/` + no pipeline config). → see `project-init/SKILL.md.AGENTS.md` |
