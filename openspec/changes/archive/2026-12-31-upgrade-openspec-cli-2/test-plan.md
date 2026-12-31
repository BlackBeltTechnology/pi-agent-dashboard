# Test Plan — upgrade-openspec-cli-2

Stage: design   Generated: 2026-12-27

The real-CLI rows (E7-E9, X3) run the CLI pinned in `packages/server/package.json`;
the suite fails when it is absent or has another version.

Sources: design D1-D4, D9, D10; deltas `openspec-readiness`, `project-init-skill`,
`openspec-cli-version-single-source`, `proposal-attachment`, `file-read-api`. The
real-CLI outcomes below were seen with 2.4.2 in an empty `HOME`. No clarification
gaps.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | openspec-readiness "Init SHALL keep generated skills in the project" (D1) | decision table | L1 | automated | `init --help` text with and without `--scope`; project with no `openspec/`, config without `skillsScope`, `skillsScope: project`, `skillsScope: global` in `config.yaml` and in `config.yml` | `POST /api/openspec/init` with `confirm: true` | argv after `init <cwd>`: help without `--scope` → `--tools pi --force` in every case; with it → `--tools pi --force --scope project`, and for `global` → `--tools pi` |
| E2 | openspec-readiness "Server SHALL report OpenSpec skill presence per cwd" (D2) | decision table | L1 | automated | project with `openspec/changes/` and no skills; `~/.agents/skills/` absent, empty, or with `openspec-explore/`; config root resolved or `null` | `refreshOpenSpec(cwd)`, then again after the global folder is deleted | resolved root + global skill → `hasOpenSpecSkills: true`, `READY`; absent, empty, deleted or `null` root → `false`; resolved root without skills → `STALE` / `missing-skills` |
| E3 | proposal-attachment "Phase detection SHALL recognise both skill folders" (D10) | EP | L1 | automated | read paths `.agents/skills/openspec-apply-change/SKILL.md`, `/home/u/.agents/skills/openspec-explore/SKILL.md`, `/repo/.agents/skills/openspec/SKILL.md`, `/repo/docs/skills/openspec-apply-change/SKILL.md`, `C:\repo\.agents\skills\openspec-apply-change\SKILL.md`, `C:\repo\.pi\skills\openspec-explore\SKILL.md` | `detectOpenSpecActivity("read", { path }, cwd)` | `apply`, `explore`, `null`, `null`, `apply`, `explore` |
| E4 | file-read-api "Pi resource file endpoint" (D10) | EP + boundary | L1 | automated | known cwd with `.agents/skills/x/SKILL.md`, `.agents/notes.md`, `.agents/skills-old/a.md`, `.agents/skills/y.md` symlinked to `~/.pi/agent/auth.json`, and `.agents/skills/z.md` symlinked to an ordinary text file outside the cwd; `~/.agents/skills/x/SKILL.md`; an unknown cwd's `.agents/skills/x/SKILL.md` | `GET /api/pi-resource-file?path=` for each | 200 with the file text for the known project's and the home skill; 403 `path not in allowed resource location` for the other five |
| E5 | project-init-skill "Project-init MAY initialize OpenSpec for coding profiles" | decision table on the skill text | L1 | automated | `project-init/SKILL.md` Steps 3b, 3c and 6 | the skill-text test reads the sections | 3b and 6 name `.agents/skills/openspec-explore`, `.pi/skills/openspec-explore` and `~/.agents/skills/openspec-explore`; 6 has the three commands of D1, each with its folder (`.agents/skills`, `.pi/skills`, `~/.agents/skills`), and checks and lists that folder; 3c names the same folder per command, and says that `global` writes to the user's home |
| E6 | openspec-cli-version-single-source "Skill regeneration SHALL use the installed version" (D4 gate) | decision table | L1 | automated | temp folder with `openspec-explore` in neither, `.pi`, `.agents` or both skill folders × `node_modules/.modules.yaml` present or absent; `.pi/dashboard/kb/index.db` present | `evaluateGate` with the gate string from this repo's `.pi/settings.json` | `needsInit: true` when `.modules.yaml` is absent (all four) or when neither skill folder exists; otherwise `false` |
| E7 | openspec-readiness "New project gets project skills" (D1) | real CLI, fresh state | L1 | automated | empty project, private `HOME` without `.agents`, installed CLI | `POST /api/openspec/init` | 200; `<cwd>/.agents/skills/openspec-explore/SKILL.md` exists; `HOME/.agents` does not |
| E8 | openspec-cli-version-single-source "Regen stays inside the checkout" (D4) | real CLI, state | L1 | automated | git repo with this repo's `openspec/config.yaml`, `.gitignore` and `openspec/schemas/` committed, one archived change and one spec; `HOME` has global skills, one of them edited | `openspec init --tools pi --force` in the repo, as `worktreeInit` runs it | exit 0; `.agents/skills/openspec-explore/SKILL.md` exists in the repo; `git status --porcelain` is empty; every file under `HOME/.agents` is byte-identical |
| E9 | D3 "Existing projects move only when the user updates them" | state transition, real CLI | L1 | automated | project with a 1.14.3 `.pi/skills/openspec-explore/SKILL.md` (`generatedBy: "1.14.3"`) plus the user's `.pi/skills/openspec-shared/a.md`, `.pi/skills/mine/SKILL.md`, `.pi/prompts/mine.md`; private `HOME` without `.agents` | `POST /api/openspec/update` | `success: true`; the skill is in `.agents/skills/openspec-explore/` and gone from `.pi/skills/`; the three user files are byte-identical; `HOME/.agents` does not exist |

### Frontend-quirk

| id | requirement | technique | level | disposition | state/input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------------|---------|---------------------|
| F1 | openspec-readiness "Update all reports the failed project" (D9) | state transition | L1 | automated | mocked update results: `/proj/a` ok, `/proj/b` failed with `Global skills were left unchanged`; second run all ok | click **Update all projects** twice | after run 1 the section shows `/proj/b` and that message, and not `/proj/a` as failed; after run 2 the message is gone |
| F2 | D2/D3: a live session loads skills from `.agents/skills/` | state convergence | L3 | automated | fixture folder initialised through the dashboard with the real CLI; no `.pi/skills/` | spawn a session there, then poll `GET /api/pi-resources/commands?cwd=` until `origin` is `live` and the list has `skill:openspec-explore` | that command's `path` is `<folder>/.agents/skills/openspec-explore/SKILL.md`, and the folder has no `.pi/skills/openspec-explore` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | openspec-readiness "Unreadable project config does not break init" (D1) | fault injection | L1 | automated | `openspec/config.yaml` = `schema: [unclosed` followed by `skillsScope: global` | `POST /api/openspec/init` with `confirm: true` | 200; argv ends with `--tools pi --force --scope project` |
| X2 | openspec-readiness "Update failures SHALL carry the CLI's message" (D9) | fault injection | L1 | automated | stubbed `openspec update` failures: exit 1 with stderr `Global skills were left unchanged`; exit 1 without output; CLI not found | `POST /api/openspec/update` | result `success: false`; `error` contains the stderr text, and is `openspec update failed` for the other two; no signature recorded |
| X3 | openspec-readiness "Edited global skills are not discarded" (D1) | fault injection, real CLI | L1 | automated | project with `skillsScope: global`; global skills installed in a private `HOME`; one line appended to `~/.agents/skills/openspec-explore/SKILL.md` | `POST /api/openspec/init` with `confirm: true` | 500; `stderr` names `openspec-explore/SKILL.md`; the appended line is still there; the config still says `skillsScope: global`; no signature recorded |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | regenerated skill texts still work with this repo's pipeline | exploratory, real model | — | manual-only | a worktree of this branch with one small attached change | Explore, then apply and archive the change | [judgment: the agent follows the new skill texts, and the archived change and synced specs are right — needs a real model] |

---

## Covered by existing tests (no new row)

- JSON the server parses: `openspec-status-all-parity*.test.ts`, `openspec-poller-parity*.test.ts`
- CLI cleanup list: `openspec-legacy-cleanup-parity.test.ts`
- Generated workflow schema: `workflow-schema-real-cli.test.ts`
- One exact pin, QA literals: `verify-release-deps-openspec-floor.test.mjs`, `qa-openspec-version-literals.test.mjs`
- `init --help` probed once, no `--tools` refused: `openspec-init-routes.test.ts` X5, X6
- "Skills missing" pill after skills are deleted or created: the three e2e specs of task 3.11
- Shim and offline init on clean machines: `qa/tests/12`, `13`, `15`

## Coverage summary

- Scenarios by class: edge 9 · perf 0 · frontend 2 · error 3 · manual 1
- Scenarios by level: L1 13 · L3 1
- Scenarios by disposition: automated 14 · manual-only 1
- No performance row: `status --all` took the same time in both versions (about 0.4 s for 107 changes).

## New infra needed

- none
