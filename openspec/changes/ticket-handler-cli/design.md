## Context

Input: judo-ng `docs/local-ticket-cycle.md` (the `tix` lifecycle; its open questions 1–3 are decided) and `docs/ticket-common.md` (the format). Consumer expectations:
- **Jira importer:** judo-ng `openspec/changes/import-jira-tickets/` needs `tix init` and `tix validate`. Its PR body comes from `tix show --json`, and its skills call `tix new | link | move | note --json`. The importer is Python (its `design.md` D1). It writes a scratch tree `<out>/tickets/**`, re-derives it and validates it with `tix` (its D9, tasks 2.5).
- **Read-only board:** `add-ticket-boardui` (this repo; judo-ng `docs/ticket-boardui.md`) never writes tickets. Its server spawns only `tix show KEY --json --root <cwd>` and `tix --version` (`add-ticket-boardui/design.md` D2, D10; `specs/ticket-board-api/spec.md`). Its "Mine" filter matches the host user through the `people` aliases (its D9). Ordering and field edits are `tix edit` in a terminal. Ticket-only changes on develop are left to the ticket cycle (`ticket-boardui.md` open question 2).

What `add-ticket-common-format` provides (in flight, blocking; see `dependencies.yaml`). Citations are to that change's files as of its 16:32 revision:
- **Package:**
  - `packages/ticket-cycle/` with `package.json`: `exports` `.` → `dist/format/index.js`, `./schemas/*` and `./templates/*`; `files` incl. `schemas/`, `templates/`, `dist/` and the `AGENTS.md` negations; a build (design D1, tasks 1.1).
  - Runtime deps `yaml`, `ajv`, `ajv-formats`.
  - The publish wiring (tasks 1.2).
- **Schemas and templates:** `schemas/*@1.json`, plus `templates/config.yaml`, `templates/frontmatter-binding.yaml` and `templates/tickets-guide.md`. `tix init` writes the last two as `tickets/.frontmatter.yaml` and `tickets/AGENTS.md` (tasks 2.1–2.3).
- **Skill:** `.pi/skills/ticket-cycle/SKILL.md` with the format section only (tasks 1.3).
- **Format core** (no filesystem writes, no network):
  - YAML layer and kb-safe emitter (design D3, tasks 3.1).
  - Bundled schema registry with the `.schema/` drift check, where a copy is valid when it equals some bundled version (3.2).
  - Event parse, fold and per-event transition check (3.3).
  - Pinned `compareKeys`, `compareIds`, `compareStrings`, `slug` and `sanitizeFileName` (D5).
  - Folder-only derivation of the derived `ticket.md` keys, facts line, `Parent:` line, the whole `relations.md`, and the `comments.md` / `attachments.md` frontmatter (D5).
  - Folder state, the single condition evaluator (`tix list` must use it), `searchWeight`, and the safe `comment_themes` matcher (D7, 3.6).
  - A tree check over a read adapter and a **tracked-file list** (D10, 3.7).
  - `kbFrontmatterConfig(config, existing?)` (3.8).
  - `migrate(kind, value, from, to)` (3.9).
- **Format rules `tix` must follow** (design D4, D6, D7, D10):
  - `move` carries `from` (the observed state) and `to`, and is checked per event, so a union of two valid branches stays valid.
  - There is at most one `create`.
  - A relation is a `link` event in each folder. `parent`/`child` are built in, with `parent` single-valued and equal to the static `parent`.
  - Change links are keyed by `path`. Archiving is `unlink` of the old path plus `link` of the archived path.
  - `actor` is a person, a configured bot name, or a session UUID.
  - The closed layout counts tracked files only.
  - Producers demote headings of level ≤ 3 inside comment bodies, and conflict-marker lines are errors.
  - Renumbering applies only to tickets not on the base branch, rewriting every reference on the branch.
- **What the format core leaves to producers:** it does not render comment sections, attachment rows, `index.md`, or the static and description parts of `ticket.md`.

Repo conventions:
- **CLI shims:** a committed shim computes its `dist/` specifier at runtime (`packages/context-budget/bin/context-budget.mjs:38-50`).
- **Subprocesses:** the per-line `ban:child_process-ok` marker (`packages/shared/src/__tests__/no-direct-child-process.test.ts:73,95-120`; precedent `packages/kb/src/verdict.ts:29`) and `windowsHide: true` (`openspec/specs/command-executor/spec.md`).
- **Skills:** authored with `skill-creator`. Its rules:
  - "When to use" goes in `description` (`SKILL.md:309-311`).
  - The body uses imperative form (`:302`).
  - A reference over 100 lines gets a table of contents (`:200`).
  - `scripts/__tests__/skill-frontmatter.test.mjs` enforces quoting and a 400-character description budget.
- **Per-directory `AGENTS.md`:** one per source directory.

## Goals / Non-Goals

**Goals:**
- One writer for ticket state; a rejected command never writes.
- A versioned `--json` surface with published result and error-detail schemas.
- Offline by default: only `attach` and `fetch` use the network.
- Workflow-agnostic: state names come from `config.yaml`, never from code.

**Non-Goals:**
- Git index or history operations. `tix` never stages, commits, pushes or fetches.
- Any change to the format or the format core's exports. Format gaps are reported back, not patched in `tix`.
- Windows support for `attach` / `fetch`, because `gcloud.cmd` needs a shell.
- Changes to openspec skills, kb, boardUI or judo-ng.

## Decisions

### D1. Package shape
- **Build:** `src/cli/**` compiles with the format core into `dist/cli/`.
- **`package.json`:**
  - `"bin": {"tix": "./bin/tix.mjs"}`;
  - `exports` gains `"./cli-schemas/*"`;
  - `files` gains `bin/`, `cli-schemas/` and `.pi/skills/`;
  - `engines.node` is set to `>=22.19.0` when the format change has not set it.

  The missing `.pi/skills/` entry belongs in `add-ticket-common-format` and is reported back. This change adds it in case it lands first.
- **Shim:** `bin/tix.mjs` resolves `dist/cli/main.js` at runtime. When it is missing, the shim prints the build command and exits 4; with `--json` it writes the error envelope (`external-tool`). Import errors other than "module not found" are re-thrown, not masked.
- **Dependencies and install:** no runtime dependency beyond the format core's. Users install globally, and CI uses `npx -p`.

### D2. Commands, exec, output
- **Commands:** each is `run(args, ctx) → Result | TixError` over an injected `root`, `fs`, `exec`, `clock`, `env`, `rng` and `stdinIsTTY`.
- **Exec module:** `src/cli/exec.ts` is the only `node:child_process` importer, with the marker on its import line. It uses `execFile` with argument arrays and never a shell, runs `git -C <repo root>`, and sets `windowsHide: true` for `git` and `gcloud`.
- **Envelope:** `{v:1, ok, command, result}` or `{v:1, ok:false, command, error:{code, message, details?}}`.
  - `result` and `error.details` each have a JSON Schema per command or code in `cli-schemas/`. For example `validation-failed` → `{diagnostics}`, `conflict` → `{paths, conflicts, warnings, followUps}`, `usage` → `{candidates?}`.
  - Within `v:1` schemas only gain optional properties.
  - Human-readable warnings go to stderr. Structured warnings are part of `result` / `details`.
- **Exit codes:** 0 ok; 1 domain error; 2 `usage`; 3 `lock-busy`; 4 `external-tool` (git/gcloud/editor/missing build); 5 `io` (filesystem error).
- **Global flags:** `tix --version` and `tix --help` need no root and never fail on a missing `tickets/`. `--version --json` returns `{version}`.
- **`--root` mode:** `--root <dir>` / `TIX_ROOT` selects `<dir>/tickets/` without git. Every command except `resolve` and `validate --base` works there, and identity skips the git steps (D6).

### D3. Write transaction
1. **Prepare outside the lock:**
   - The editor runs on a file in `os.tmpdir()/tix-<rand>/` (mode 0700, removed in `finally`).
   - Uploads run here as well.
   - For `edit`, record the `events.jsonl` length and hash of each folder the edit will touch.
2. **Lock** (D4).
3. **Re-read and check:**
   - Re-read the folders and `config.yaml`.
   - `edit` fails with `stale` if a recorded folder changed. `attach` re-checks only key existence and id uniqueness.
   - Preconditions, all before any write:
     - key and values known;
     - transition allowed for the observed `from`;
     - not assigned to another person or claimed by another worktree (D4);
     - no parent cycle;
     - bodies contain no unfenced conflict-marker line;
     - every touched `events.jsonl` ends with a newline;
     - the newest instant in each touched folder is not more than one day ahead of now.
4. **Compute in memory:**
   - Build all event lines for every touched folder, each `move` carrying `from`. Each `ts` is clamped to max(now, newest instant in that folder + 1 ms).
   - Reserve keys (D4).
   - Compute all new bytes through the format core and the `tix` renderers (D9). A derived file that becomes empty (for example `relations.md` after the last `unlink`) is marked for deletion.
5. **Journal:** when more than one folder is touched, write `<git-common-dir>/tix/journal-<token>` holding each folder's event lines; in `--root` mode the journal goes to `<root>/.tix-journal-<token>`, outside `tickets/`.
6. **Write, per folder:**
   - Re-check the lock token (fencing).
   - Append that folder's event lines in one `appendFile`.
   - Replace changed files through `.<name>.tix-tmp` + `rename`.
   - Delete emptied files.
7. **Clean up:** remove the journal, then unlock.

Derivation is folder-only (format D5), so no folder other than the touched ones changes.

**Failure handling:**
- **I/O error in step 6:** `tix` truncates appended `events.jsonl` files to their recorded length, restores deleted or replaced files from in-memory copies, removes temp files and fails with `io`. A burned reserved number is harmless.
- **Crash:**
  - A leftover journal makes the next write fail with `conflict` until `tix validate --fix-derived` runs. That command replays each folder's missing journal lines by event id, so a half-written relation pair is completed, never guessed. It then deletes the journal and `*.tix-tmp`, re-derives, and deletes emptied files.
  - A torn last line stays an error unless `--drop-torn-line <KEY>` names that folder.
- **Producer input contract for `--fix-derived`:** the producer writes `events.jsonl`, the static `ticket.md` frontmatter keys and description, and the comment and attachment entries. `tix` writes everything derived. The importer relies on exactly this.

**Tracked-file list for the tree check:**
- In git: `git ls-files --cached --others --exclude-standard -- tickets/`, so new untracked tickets count and ignored files (`.lock`, `*.tix-tmp`) do not.
- In `--root` mode: every file under `tickets/` except `.lock` and `*.tix-tmp`.

**Reads:** `list` and `show` take no lock. If `show` sees derived keys disagreeing with the fold, it retries once after 50 ms; this is the window between append and rename in step 6. `validate` takes the lock.

### D4. Lock, heartbeat, reservation and claims
- **Lock:** `tickets/.lock` (gitignored, so it is outside the tracked layout). It is created with `open(…,'wx')`, and the record `{pid, host, started, token}` is written in the same call.
- **Heartbeat:** holders refresh the lock's mtime every 30 s. This covers long `validate` or `resolve` runs over thousands of tickets.
- **Unreadable record:** a missing or unparseable record counts as live until its mtime is 2 minutes old.
- **Waiting:** a writer polls every 100 ms up to `TIX_LOCK_TIMEOUT` (10 s), then fails with `lock-busy`.
- **Stale:** a lock is stale when its pid is dead on this host, or when the host differs (or the pid cannot be checked) and the mtime is 2 minutes old. A live same-host holder is never broken.
- **Breaking:** rename the lock into `<git-common-dir>/tix/broken-<rand>`; on `EXDEV` or in `--root` mode, unlink it. Then retry `wx`. A writer whose lock was broken fails the per-folder fencing check in D3 step 6.
- **Key reservation:** `<git-common-dir>/tix/keys`, under a `wx` lock in the same directory, records every number allocated by `new` and every `K′` allocated by `resolve`. Two worktrees of one clone therefore never allocate the same key.
- **Claims:** `<git-common-dir>/tix/claims` records `{key, worktree, person, ts}` for `claim` and `next`.
  - `next` skips keys claimed by another existing worktree within the last 24 h.
  - `claim` on such a key fails with `assigned-to-other` unless `--force`.
  - Entries of removed worktrees, or older than 24 h, are pruned.

### D5. Ids, time, comment rendering
- **Ids and time:** ids come from `crypto.randomInt`, re-drawn on a clash. `ts` is clamped as in D3. Comment `created` is the clamped UTC minute.
- **Placement:** comment sections and attachment rows are inserted at their `(created, id)` position (`compareIds`), and existing bytes stay unchanged.
- **Comment bodies:** headings of level ≤ 3 are demoted to level 4 (format D10).
- **Themes:** a comment's themes are the format core's `comment_themes` matches plus the `--theme` values. Matching uses the core's safe matcher: case-insensitive, ≤ 200-char portable patterns, first 64 KiB. An unsafe pattern is a `config.yaml` diagnostic from the core, and `note` fails with `validation-failed`.

### D6. Identity
- **person** is the first of:
  1. `--as <name>` / `TIX_PERSON` (equivalent): a canonical `people` name or a configured bot, else `unknown-value`.
  2. The `people` entry whose aliases contain `$USER` (`USERNAME` on Windows).
  3. The entry whose aliases contain `git config user.name` (skipped without git).
  4. The git user name, else `$USER`, as is, with a warning.

  A value containing `@`, or no value at all, fails a write with `no-identity`.
- **actor:** `PI_SESSION_ID` when it is a UUID and no person override is given, else the person.
- **Caveat:** processes started from a pi bash call inherit `PI_SESSION_ID`. The README documents this, and `--as` / `TIX_PERSON` overrides it.
- **Roles:** `reporter`, `assignee` and comment authors are the person.

### D7. Key allocation
- **Base ref:** `--base` > `TIX_BASE` > `origin/HEAD`. With none, `tix` warns and allocates from the working tree and the reservation file.
- **Next number:** max over the base's `tickets/` (empty when absent), the working tree and the reservation file, plus one. `tix` never fetches.

### D8. `tix resolve`
- **Supported flows:**
  - A merge of the default branch into a non-default branch: `HEAD`'s branch name differs from the base's branch name, `HEAD` is not an ancestor of the base, and `MERGE_HEAD` contains the base.
  - A rebase of a non-default branch onto it.
  - Anything else fails with `conflict` and names the supported flow.
- **Sides:**
  - Default side: `MERGE_HEAD` for a merge, or the rebase `onto` commit.
  - Branch side: `HEAD` for a merge, or `REBASE_HEAD` for a rebase.
  - **Branch-only** always means "id absent from the default side's version of that file".
- **Scope:** every ticket folder changed on either side since the merge base. Three-way bases come from the merge-base blobs, not only from index stage 1.
- **Lock:** `resolve` holds the lock (D4) for its whole run.
- **Union:**
  - `events.jsonl`, comment sections and attachment rows are unioned by id.
  - The same id with different content fails with `conflict`.
  - Because moves carry `from` and are checked per event, the union of two valid sides is valid; no move is dropped.
  - Branch-only `assign` events that disagree with a default-side `assign` after the merge base are reported as warnings.
- **Re-derivation and static fields:**
  - Derived files are re-derived, and emptied ones are deleted. `index.md` takes the default side's copy.
  - Static fields are merged three-way per field. A two-sided different change keeps git's conflict file and fails with `conflict`.
- **Collisions** (a folder whose union holds two different `create` ids):
  - Under a rebase, `resolve` fails with `conflict` and asks for `git rebase --abort` followed by a merge.
  - Under a merge, colliding branch tickets are renumbered in key order from one cursor (`K′`, `K″`, …), reserved in the reservation file, until no collision remains. Each default-side folder is restored from `MERGE_HEAD`. In scope, branch-only events and branch-changed static `parent` values that target an old key are rewritten, then everything is re-derived.
- **Output:** `resolve` writes only under `tickets/` and never touches the index. The result (or `error.details` on `conflict`) carries `paths`, `conflicts`, `warnings` and `followUps`.
  - Follow-ups: `tix attach K′ --rekey`, proposals with `ticket: K` (root repo and submodules), the branch name, the PR title and commit subjects.
  - The skill tells the agent to `git add` exactly `paths` and to finish the follow-ups first.
- **`validate --base`:** reports a folder whose `create` id differs from the base's folder with the same key. Conflicted PRs may not run CI (unverified), so `resolve` is the primary guard.

### D9. Producer rendering in `tix` (not exported)
- **`ticket.md`:** frontmatter with the static keys in schema order, through the core's kb-safe emitter, plus the derived keys. Body: `# <title>`, the core's facts and `Parent:` lines, a blank line, then the description.
- **Comment section:** per format, with demoted body headings (D5).
- **Attachment row:** per the format table.
- **`index.md`:** frontmatter `schema`, `project`, `tickets`, `open`, `done`. Body: one table `key | title | status | comments`, ordered by `compareKeys`. The size for a 6,500-ticket tree is measured in task 3.9.
- **Byte stability:** within a schema version, output is byte-stable across package versions, guarded by golden tests.

### D10. Workflow semantics from `config.yaml`
- **Start state:** the unique `in-progress`-category state reachable from `workflow.initial` by one transition. If none or several exist, `claim` and `next` fail with `usage` naming the config.
- **Reason required:** a move into a terminal state (a state with no outgoing transitions; `cancelled` in the template) requires `--reason`, recorded as a comment in the same transaction.
- **`claim`:**
  - Assigns the ticket to the person, and moves it to the start state when it is in `workflow.initial`.
  - It is a no-op only for the person's own ticket outside the initial state.
  - Outside the initial state, it only assigns.
- **`next`:** picks among initial-state tickets that are unassigned or the person's own and not claimed by another worktree. Order: `priorities` order with an empty priority last, then `rank` with empty last, then `compareKeys`.

### D11. `edit`, parents and links
- **Field flags:**
  - `--title`, `--type`, `--priority`, `--rank`: `--rank ""` clears; a negative or non-integer rank is `usage`.
  - `--parent K|""`: updates the static field and the `parent`/`child` pairs on the child, the old parent and the new parent. A self-parent or a cycle is `usage`.
  - List flags replace the list, with `--add-*` / `--remove-*` variants.
  - `--body-file F|-` replaces the description.
  - One `edit` event lists the changed keys, using `description` for the body.
- **Editor mode:** only on a TTY without `--json` and without field flags. `$EDITOR` (else `vi`) is parsed with POSIX shell-word rules (quotes honoured), with no shell. Changed derived or unknown keys are `usage`.
- **`link` / `unlink`:**
  - `--rel parent|child` is `usage`.
  - `--change <name>` links every active change directory with that name (root repo and submodules), or one chosen with `--path`.
  - `--change <name> --archived` relinks: for each linked path of that name whose directory has moved to `archive/<date>-<name>` (newest date wins), it writes `unlink` of the old path plus `link` of the archived path.
  - Only `http(s)` URLs are accepted.

### D12. Attachments
- **Upload:**
  - Outside the lock: hash the file, choose the object `<prefix>/<KEY>/<a-id>-<sanitizeFileName(base)>`, `describe` it (fail with `exists` if present), `cp --no-clobber` with `sha256` metadata (flag confirmed in task 3.8, else `objects update`), then `describe` again and compare.
  - Under the lock: insert the row.
  - When the row insert fails, `error.details` names the orphaned object.
- **References:** `repo:` and `http(s)` references are recorded without upload.
- **`fetch`:** downloads to `${XDG_CACHE_HOME:-~/.cache}/tix/<KEY>/<id>` via `.part`, then verifies `sha256`. This deviates from upstream's `<id>-<name>` because names are untrusted; the deviation is reported back.
- **`tix attach KEY --rekey`:** copies each branch-only `gs://` object named under another key to the right name, then rewrites those rows. The old objects stay (retention).

### D13. Generated CI workflow
`templates/github-workflow.yml` is rendered by `tix init` with the package version, the Node version (minimum of `engines.node`) and the default branch.
- **`validate` job:** runs on every `pull_request` with no path filter. Checkout uses `fetch-depth: 0` and no submodules. `BASE_REF` comes through `env:`, and the job runs `npx -y -p <pkg>@<version> tix validate --base "origin/$BASE_REF"`. `contents: read`.
- **`reindex` job:** runs on `push` to the default branch with `paths: tickets/**` and `concurrency`, with `contents: write`. Up to three attempts of: fetch, hard-reset to `origin/<default>`, `tix index`, and when changed, commit `chore(tickets): reindex` and push.
- **`validate --base`:** compares `index.md` against the merge base.
- **Drift:**
  - `validate` uses the core's drift rule: each `.schema/` file equals some bundled version, and `.frontmatter.yaml` equals a bundled binding template or a documented switch state.
  - A running version newer than the workflow pin is a warning.
  - `tix init` writes a `CODEOWNERS` recommendation for `tickets/.schema/`, `tickets/.frontmatter.yaml` and the workflow (printed and in the README). Drift detection catches mistakes, not a hostile PR.

### D14. `tix init` re-runs
- **Files under `tickets/` and the workflow** are created when missing and never overwritten.
- **`.gitignore`:** lines are appended when missing (`tickets/.lock`, `tickets/**/.*.tix-tmp`).
- **kb config:** the `frontmatter` keys in `.pi/dashboard/knowledge_base.json` are re-derived from the **current** `tickets/config.yaml` on every run, merged through `kbFrontmatterConfig(config, existing)`. judo-ng can therefore re-run `tix init` after filling its 13 relation pairs.
- **Validation:** `tix validate` warns when the kb config lacks derived keys.
- **`tix migrate`** re-derives the kb keys too.

### D15. `tix migrate`
A per-kind driver over `migrate(kind, value, from, to)`:
- each frontmatter block (`kind` from its `schema:`);
- each `events.jsonl` line separately, since files may mix versions;
- `config.yaml`.

`migrate` then re-emits through the kb-safe emitter, re-derives, refreshes `.schema/` and `.frontmatter.yaml` (listing both versions during a switch), and validates. On failure it restores the tree from in-memory copies.

### D16. Lifecycle skill authored with `skill-creator`
The implementer walks `skill-creator`'s steps on the existing skill:
1. Concrete examples: propose → claim → PR → archive; `tix next`; a triage-only change on develop; a merge with a collision.
2. Plan the contents.
3. Init: skipped, the skill exists.
4. Edit.
5. "Package" becomes "validate", because the authoring-toolkit ships no `package_skill.py`. The checks:
   - the frontmatter test passes (quoting, ≤ 400-char description);
   - the frontmatter has only `name` and `description`;
   - no "when to use" section in the body;
   - imperative form;
   - fewer than 500 lines;
   - references over 100 lines have a table of contents;
   - links resolve.
6. Iterate after one dry run in which an agent follows the skill on a scratch repo.

Body sections:
- Change ticket files only through `tix`.
- Quick start and command summary.
- Openspec mapping.
- Merge and follow-ups.
- Triage-only changes: a `chore/tickets-<date>` branch and one squash PR. Reorder by re-ranking only the moved ticket in gaps of 1000.

References:
- `references/commands.md`: flags, result and error-detail schemas, codes, with a table of contents.
- `references/format.md`: the format section, moved verbatim.

| Openspec step | `tix` actions |
|---|---|
| propose | `tix new` or reuse a key, `ticket: KEY` in proposal frontmatter, `tix link --change` |
| apply start | `tix claim` |
| feature branch created | `tix move KEY <start state>` (idempotent) |
| PR opened | `tix link --pr`, then `tix move` to the review state |
| archive | `tix link --change <name> --archived`, a resolution `tix note`, then `tix move` to done |
| cancel | `tix move KEY cancelled --reason` |

Guidance only. No `openspec-*` skill changes.

## Risks / Trade-offs

- **The format change is still moving** (several revisions during this planning) → this design cites its 16:32 revision. The implementation starts only after `add-ticket-common-format` is archived, and task 0.1 re-checks every citation.
- **Branch protection blocks the reindex push** → allow GitHub Actions to bypass, or push with a deploy key. A stale `index.md` breaks nothing.
- **Renumbering cannot rename branches, PR titles or proposals** → these are reported as follow-ups, and the skill blocks lifecycle steps until they are done.
- **Journal replay depends on the git common dir surviving** → the alternative is a manual pair fix reported by `validate`.
- **Claims registry is clone-local** → cross-clone duplicate claims surface as `resolve` assign warnings.
- **`--as` is unauthenticated** → write access and PR review are the controls.
- **A PR can weaken its own check** → mitigated by the `CODEOWNERS` recommendation.
- **Windows: no `attach` / `fetch`** → `external-tool` with a clear message.

## Migration Plan

1. Implement after `add-ticket-common-format` is archived.
2. judo-ng runs `tix init --prefix JNG --bucket <bucket>`, fills `config.yaml`, and re-runs `tix init` to refresh the kb facets (`import-jira-tickets` step 1). The importer validates with `tix validate --root`.
3. Rollback: un-pin or revert the package version. `tix init` only adds files and lines.

## Open Questions

Reported back to `add-ticket-common-format`; none changes this change's specs or tasks:
- `.pi/skills/` is missing from its `files`; this change adds it too.
- upstream `fetch` cache naming (`<id>` vs `<id>-<name>`).
- `TIX_LOCK_TIMEOUT` default (10 s) may need tuning.
