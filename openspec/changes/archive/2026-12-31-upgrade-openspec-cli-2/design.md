## Context

See proposal.md for the motivation. This plan builds on the end state of
`bump-runtime-security-advisories`: a refreshed lockfile, a
`cross-spawn@>=7 <7.1.1` override, and that change's advisory triage table. Only
D7 and D8 depend on it.

### How the two versions were compared

On 2026-12-27, 1.14.3 and 2.4.2 ran side by side in `/tmp`, each with its own
empty `HOME`, on a copy of this repo's `openspec/` without the archive: 107
active changes and 934 specs.

| command | result |
|---|---|
| `list --json`, `list --specs --json` | identical |
| `status --all --json` (433 kB), `status --change` for all 107 | identical |
| `show --json` for all 107 | identical |
| `instructions <artifact> --json` for proposal, design, specs, tasks, archive, all 107 | same shape; for the 64 changes on the built-in schema, `specs` gains one guidance line |
| `instructions apply --json` for all 107 | 2 differ: multi-line tasks are no longer cut at the first line |
| `config list --json` with a config file | identical |
| `config list --json` without one | `delivery` is `skills`, was `both` |
| `config profile core` | identical |
| `schemas`, `schema which`, `schema validate`, `new change`, all `--json` | identical apart from install paths |
| error cases: broken `.openspec.yaml`, unknown change, no `openspec/` root | same exit codes, same JSON |
| `validate --specs` (our `spec:validate`) | 934 of 934 pass in both |
| `validate <change> --strict` for all 107 | 48 pass → 28 pass (D6) |
| `archive <change> --yes` for all 107 | same exit codes; 46 results differ, only by 85 added blank lines after `## Purpose` |
| `init --tools pi --force` | **different place and files** (D1) |
| `update` on a 1.x project | moves skills, deletes `/opsx-*` prompts (D3) |

So the server's parsers need no change. The same goes for the pipeline and
workflow skills, `ship-batch`, and
`.pi/skills/openspec-shared/scripts/effective-status.sh`, which read only `list`
and `status`. `scripts/repair-main-specs.mjs` and the `reverse-spec` skills look
for "is valid", which 2.4.2 still prints.

Two stricter `validate` rules since 1.16 do not hit this repo today: a scenario
without WHEN or THEN warns, and an unparseable `openspec/config.yaml` fails.

### Other facts

- Node floor: 2.4.2 declares `>=22.20.0`. The repo and server need Node 26, and
  the bundle ships its own Node. Only the standalone extension
  (`pi-dashboard-extension` in a pi on Node 22) is affected: its floor moves from
  22.19 to 22.20. On 22.19.0 npm installs it with an engine warning and `init`
  and `status --all` work; with `engine-strict` the install fails. Every package
  in the tree accepts 22.20.0, and a strict install passes on 22.22.0. We
  document the floor (task 4.3) and add no workaround: 22.20 is a later release
  of the same LTS line.
- No native code and no install script. `bin/openspec.js` and the package
  `exports` did not move, so the resolver and the session shim work unchanged.
- 2.4.2 is six days old. It installs skills from its own package:
  `init` passed in a macOS sandbox with all network access denied.
- 2.x writes no `generatedBy` stamp into skills. The spec and
  `qa/tests/13-openspec-offline-regen.sh:56` rely on it.
- `init` also records the project in `~/.local/share/openspec/projects.json`.
- Not relevant here: presets, lifecycle actions, dedicated stores, the standalone
  binary, Amazon Q removal.

## Goals / Non-Goals

**Goals**

- Dashboard-initialized projects are READY right after init, as today.
- Nothing is written to the user's `~/.agents/skills/` unless their project
  chose that.
- The code works with both CLI versions, so the pin can be reverted alone.

**Non-Goals**

- UI for presets, lifecycle actions or choosing a skill scope.
- Fixing Bulk archive and Update on a "skills missing" folder (see proposal.md).

## Decisions

### D1 (durable) — The dashboard always asks for project-scoped skills (owner decision 2026-12-27)

- **Context:** since 2.1, `init --tools pi --force` in a project without skills
  installs them into `~/.agents/skills/`. In the spike the project got no skills
  at all. Readiness would then report "skills missing" right after a successful
  init. The home folder is also shared with other coding agents.
- **Choice:** pick the argv from two facts, the CLI's `init --help` (already
  probed and cached by the route) and `skillsScope` in the project's config:

  | CLI has `--scope` | `skillsScope` | argv after `init <cwd>` |
  |---|---|---|
  | no | any | `--tools pi --force` |
  | yes | absent or `project` | `--tools pi --force --scope project` |
  | yes | `global` | `--tools pi` |

  `--force` is dropped for global projects because there it discards the user's
  edits to skills shared by all projects. Without it the CLI refuses and names
  the edited files (verified).
- **Rejected:**
  - Global by default (upstream's recommendation): one dashboard click would
    change skills for every project and agent on the machine.
  - Asking on each init: a new dialog for a choice few users need. They can run
    `openspec init --scope global` themselves, and D2 respects it.
- **Side effect:** `--scope project` adds `skillsScope: project` to the config
  file. On an existing config with long folded lines it also re-wraps them.
  Comments survive. This only happens after the user confirmed a repair.
- **Where the files land** follows from the same row: `.pi/skills/` for a CLI
  without the flag, the project's `.agents/skills/`, or `~/.agents/skills/` for
  `global`. The `project-init` preview and its check after the command use that
  folder, so a user confirms a write to the home folder knowingly.
- **Broken config file:** `readConfigFile` throws on invalid YAML. The route
  catches that and treats it as "no `skillsScope`". The CLI then installs into
  the project, leaves the file alone and exits 0 (verified).

### D2 — Readiness accepts global skills

`hasOpenSpecSkillsFor` (`directory-service.ts:595-605`) gets a third, last
`stat` on `~/.agents/skills/openspec-explore`. pi loads that folder in every
project, so `/skill:openspec-explore` works there. A null config root still
answers `false`. Server tests already run with a private `HOME` per file
(`setup-home-perfile.ts`), so the new probe does not depend on the developer's
machine.

### D3 — Existing projects move only when the user updates them

- Skills generated by 1.14.3 only call commands that 2.4.2 still has, so
  projects that are not updated keep working and stay READY. The recorded
  signature covers the workflow set, not the CLI version, so the upgrade does
  not mark every project stale.
- **Update** writes `.agents/skills/`, removes the generated files in
  `.pi/skills/openspec-*` and the `/opsx-*` prompts, and leaves other files
  alone. A prompt the user edited is kept and named in the output. This repo's
  tracked `openspec-shared/` survived.
- We do not recreate `/opsx-*` aliases. Upstream removed them, and every
  dashboard button already sends `/skill:openspec-*`.

### D4 — This repo commits the scope and ignores the generated skills

- `openspec/config.yaml` gets `skillsScope: project`, added by hand. Letting the
  CLI add it would re-wrap the long rule texts. 1.14.3 ignores the key.
- The `worktreeInit` command stays as it is, without `--scope`. The hook is read
  from the main checkout but runs in worktrees that may still have 1.14.3
  installed, and 1.14.3 rejects the flag. With the key committed, 2.4.2 keeps
  the skills in the worktree without it (verified).
- The gate exits 0 when init is needed. Its skills part must fire only when
  neither folder has `openspec-explore`; with the current gate every new worktree
  would look uninitialized forever. The two checks go into a `{ …; }` group: in
  the shell, `||` and `&&` have equal precedence, so without the group a worktree
  with skills but no `node_modules` would skip init.
- `.gitignore` covers `.agents/skills/openspec*` and
  `.agents/skills/.openspec-target`, as `.pi/.gitignore` does today. Committing
  them instead would add 18 generated files to every CLI bump. As today, a
  hand-written skill must not use the `openspec` prefix in that folder; the shared
  one stays in `.pi/skills/openspec-shared/`.
- Editing the gate changes the hook's hash, so each developer approves the
  worktree hook once more. Tell the team before merging: headless runs wait for
  that approval.

### D5 — Mirrors of CLI internals

- `LEGACY_COMMAND_FILE_DIRS` gains `.clinerules`: 2.4.2 also cleans
  `.clinerules/openspec-*.md`. The parity test (E19) fails until it is added. The
  list in `project-init/SKILL.md` gets the same entry.
- `openspec/schemas/pi-spec-driven` is regenerated. The generator ran cleanly
  against 2.4.2: the result differs from the committed schema by one new
  guidance line and the `derivedFrom` stamp.

### D6 — Accept the stricter `--strict` result on active changes (owner decision 2026-12-27)

- 2.4.2 also warns when a MODIFIED requirement is over 500 characters **and**
  longer than the current one. That adds 148 warnings in 31 active changes, and
  20 of them go from pass to fail under `--strict`. Without `--strict` no verdict
  changes.
- Re-run during review: the same 20 flip. `upgrade-pdfjs-6`, a sibling plan still
  being written that day, was a 21st. The totals move as drafts are edited (then
  57 pass → 36 pass), so read them as a snapshot.
- No script, CI job or pipeline step runs `--strict` on active changes. Authors
  and reviewers do, by hand.
- **Choice:** no bulk edit. Whoever next edits one of the 20 changes shortens the
  text or accepts the warning. Other sessions are working in those files.
- **Rejected:** shortening all 20 before the upgrade. It touches many plans in
  progress and risks changing their meaning.
- The 20: `add-app-bar-status-slot`, `add-bundle-immutable-health-flag`,
  `add-buzz-connector`, `add-claude-marketplace-plugins`, `add-gcloud-accounts`,
  `add-gemini-connected-app`, `add-google-docs-pane`, `add-google-drive-picker`,
  `add-kb-scope-registry`, `add-plugin-connector-kit`,
  `add-remote-worker-delegation`, `add-worker-session-broker`,
  `chat-gateway-agent-tools`, `chat-gateway-discord-moderation`,
  `chat-gateway-multi-guild`, `chat-gateway-query-mode`,
  `context-manager-lessons-and-cues`, `declarative-plugin-card-lines`,
  `enforce-strict-csp-default`, `ship-google-builtin-app`.

### D7 — Take 2.4.2 and record its `tar` advisories as accepted (owner decision 2026-12-27)

- 2.4.2 → `skills` 1.10.1 → `tar` ^7.5.22. A fresh npm install gets 7.5.24, with
  22 advisories (21 high, 1 moderate) and no fix within 7.x.
- Our lockfile already contains `tar` 7 through the Electron build tools, so
  `pnpm audit` gains no new advisory. The same rows cover it: 23 today, because
  7.5.22 also has GHSA-ph3c-p786-j4rp, fixed in 7.5.24. What changes is that
  `tar` now also ships to users.
- They are not reachable here. `skills` uses `tar` only to unpack downloaded
  archives, and OpenSpec hands it a local folder. A load trace shows `list`,
  `status` and `config` never load `skills` or `tar`; `init` and `update` load
  both but unpack nothing.
- `cross-spawn`, which this upgrade fixes, is loaded from 1.14.3 with a critical
  advisory, and the npm channel has no other way to fix it.
- **Choice:** ship 2.4.2 and class the `tar` advisories as `accepted`, with the
  reason above. If a newer 2.x with `tar` 8 is out when this change is implemented
  (`skills` ≥ 1.11 has it), use that instead after re-running the comparison
  (task 3.1). Upstream tracks it in OpenSpec issue 2491.
- **Where:** the blocker's triage is archived history by then. Copy its snapshot
  and table into this change and update the copy. The checker allows one row per
  GHSA, so edit the existing `tar` rows (class, reason, the `skills` path) and add
  rows only for ids the table does not have. Delete the `cross-spawn` npm-channel
  rows: the checker has no "resolved" class.
- **Rejected:**
  - A pnpm override to `tar` 8. It worked in the spike, but it crosses a major,
    breaks the override rule set by the blocker, and does not reach npm installs.
  - Waiting for a release with `tar` 8. It has no date, and npm and Electron
    installs would keep the critical `cross-spawn` until then.

### D8 — Drop the `cross-spawn` 7.x override only if the lockfile stays clean

`patch-package` also resolves 7.0.6 today, inside its own range. Remove the
override, install, and check. If a copy below 7.1.1 comes back, keep the override
and change its removal condition to name `patch-package`. The 6.x override
(`appdmg`) is not affected.

### D9 — Update failures show the CLI's message

- `POST /api/openspec/update` returns a fixed "openspec update failed" today
  (`openspec-routes.ts:485`). It will return the CLI's stderr, as init already
  does. Failures without CLI output keep the fixed text.
- The folder card already shows that text in a toast. Settings drops the results
  (`OpenSpecProfileSection.tsx:227`), so a refused **Update all projects** would
  look like nothing happened. The section lists the failed projects in its
  existing error box style.

### D10 — Two more places know the skill folder

Found while reviewing this plan. Both match `.pi/skills/` only, and both fail
silently or with a 403 once the skills move:

- `SKILL_PATH_RE` in `openspec-activity-detector.ts:78` reads the OpenSpec phase
  from the skill file a session opens. It gets `.agents/skills/` as well, and it
  accepts `\` as separator: a session on Windows may open the native path, which
  the current pattern misses.
- `GET /api/pi-resource-file` (`openspec-routes.ts:1128-1134`) serves skill files to
  the Resources view and the skill atlas. It gets `<known cwd>/.agents/skills/` and
  `~/.agents/skills/`, not all of `.agents/`. That refusal of credentials and
  dashboard state, which runs on the real path, does not stop a link to an
  ordinary file elsewhere. So for the two new folders the real path of the file
  must lie inside the real path of the folder (`within` and `safeRealpath` from
  `path-containment.ts`), and the read is bound to it (`decidedReal`). A skill
  linked in from outside gets 403, as every `.agents/` file does today. The rule
  for the existing folders does not change.

Checked and left alone: `/skill:` expansion (`prompt-expander.ts` falls back to
pi's own command list) and the resource scan (it uses pi's resolver).

## Users with another CLI version

| situation | what happens |
|---|---|
| Older global CLI, inside a pi session | The bridge puts its shim first on `PATH`, so the pinned CLI runs. |
| Older global CLI in a terminal, on an updated project | `list` and `status` work. `update` rewrites the shared skills with 1.x text. `init --tools pi` adds `.pi/skills/` again, so skills exist twice; running **Update** cleans that up. |
| Newer global CLI (2.1+) that installed global skills | Works after D2. Today it shows "skills missing". |
| Tool override pointing at a 1.x CLI | Init works through the first row of the D1 table. |
| Teammate on an older dashboard | Their dashboard shows the regenerated schema as `newer`, which is existing behaviour. |

The shim file is shared by the whole machine. After the first session reload, all
sessions, including those in older worktrees, call 2.4.2. That is safe because
the JSON is identical.

## Risks / Trade-offs

- [Init writes to the user's home if the flag is lost] → a real-CLI test with a
  temporary `HOME` asserts that `~/.agents` is not created.
- [People type `/opsx-*` from habit] → CHANGELOG entry and a note on the OpenSpec
  settings docs page.
- [Generated skill texts changed, for example the archive skill now checks for
  an existing target before syncing] → names and hand-off points used by
  `ship-it` and `ship-change` are the same. Run one change through the pipeline
  before merging.
- [E2E specs simulate missing skills by deleting `.pi`] → three specs, five places;
  they must delete `.agents` too, or "skills missing" never appears.
- [The resources watcher does not watch `.agents/`] → after the first init, the
  Resources view can take up to 5 minutes to list the new skills. **Update** is not
  affected, because it also changes `.pi/skills/`. Accepted.
- [`tar` 7 with 21 high advisories now ships to users] → accepted by the owner
  (D7), because no code path here unpacks an archive with it.
- [Another 2.x release lands first] → the pin is exact; task 3.1 re-checks.

## Migration Plan

One PR, in this order, one commit per group:

1. Code that works with both versions (D1, D2, D9, D10). Safe on 1.14.3.
2. Repo setup (D4). Safe on 1.14.3.
3. The pin, lockfile, gate literals, cleanup list, regenerated schema and
   override.
4. Texts and docs.

After merging, developers run `pnpm install`, then
`pnpm exec openspec init --tools pi --force` in the main checkout, reload
sessions, restart the server and approve the worktree hook.

**Rollback:** revert commit 3 and run `pnpm install`. Groups 1 and 2 can stay. In each
checkout of this repo, move `.agents/skills/openspec*` to a folder outside the
repo before regenerating with 1.14.3, otherwise pi sees every skill twice. Move,
do not delete: git ignores these files, so edits in them exist nowhere else, and
moving the folder back restores them. Never do this in `~/.agents/skills/`. User projects that were already updated keep working with
1.14.3: it ignores `skillsScope`, and readiness accepts the shared folder. Only
their `/opsx-*` commands need a new `openspec init`.

## Spec collateral checked

- `openspec-profile-config` named `/opsx:` files: fixed with a delta.
- `file-read-api` listed the readable folders: fixed with a delta.
- `openspec-dialogs` and `openspec-attach-combo` still describe `/opsx:new` and
  `/opsx:archive` prompts. The client stopped sending those before this change,
  and `openspec-frontend-actions` already requires `/skill:openspec-*`. Old
  drift, left alone.
- `openspec-detection` has a lint scenario for `.pi/skills/openspec-*`. Its test
  is already skipped because those files are generated. Left alone.
- The other scan hits (settings panel, workflow schema, folder section, session
  card, polling, version checks) share identifiers only. Their behaviour does
  not change.

## Seams under test

- `OPENSPEC_INIT` argv and the init route (`openspec-init-routes.test.ts`):
  catches a wrong flag for each row of the D1 table. Misses what the CLI does
  with it.
- Real-CLI init and update routes in a temporary `HOME`
  (`openspec-init-real-cli.test.ts`, new; no current test covers where files
  land): catches skills written to the home folder, lost user files and a dirty
  worktree. The suite fails, and does not skip, when the CLI is absent or is not
  the version pinned in `packages/server/package.json`. Misses Windows.
- `evaluateGate` with the gate from `.pi/settings.json`
  (`repo-worktree-init-gate.test.ts`, new): catches wrong grouping or a missing
  folder. Misses the hook approval.
- `openspec-profile-routes.test.ts` (update results) and
  `OpenSpecProfileSection.test.tsx`: catch a lost CLI message on the server and in
  Settings. Miss the toast on the folder card, which does not change.
- `openspec-activity-detector.test.ts` and `agent-credential-routes.test.ts`: catch
  a folder missing from the detector or the read allowlist, or too much allowed.
- `directory-service-readiness.test.ts`: catches wrong readiness per skill
  location. Misses whether pi loads the skill.
- `openspec-poller-*-compat` and the `status --all` parity suites, on the
  installed CLI: catch a JSON change. Miss human-readable output.
- `openspec-legacy-cleanup-parity.test.ts` and
  `project-init-openspec-skill-text.test.ts`: catch drift from the CLI's cleanup
  lists. Miss new kinds of cleanup.
- `workflow-schema-real-cli.test.ts`: catches a base schema our patch no longer
  fits.
- `verify-release-deps.mjs` and `qa-openspec-version-literals.test.mjs`: catch a
  pin or QA literal left behind.
- `tests/e2e/openspec-shared-skills-layout.spec.ts` and the init-affordances
  specs: catch a wrong state on the cards after a real init, and a live pi session
  that does not load the skills.
- `qa/tests/12` (Windows), `13` and `15` (Linux, macOS): catch shim, offline and
  init problems on clean machines.
