## Context

Input: [`docs/local-ticket-cycle.md`](../../../docs/local-ticket-cycle.md) (the `tix` lifecycle; its open questions 1–3 are decided) and [`docs/ticket-common.md`](../../../docs/ticket-common.md) (the format). Consumer expectations:
- **Jira importer:** judo-ng `openspec/changes/import-jira-tickets/` needs `tix init` and `tix validate`. Its PR body comes from `tix show --json`, and its skills call `tix new | link | move | note --json`. The importer is Python (its `design.md` D1). It writes a scratch tree `<out>/tickets/**`, re-derives it and validates it with `tix` (its D1 pipeline, tasks 2.5).
- **Read-only board:** `add-ticket-boardui` (this repo; [`docs/ticket-boardui.md`](../../../docs/ticket-boardui.md)) never writes tickets. Its server spawns only `tix show KEY --json --root <cwd>` and `tix --version` (`add-ticket-boardui/design.md` D2, D10; `specs/ticket-board-api/spec.md`). Its "Mine" filter matches the host user through the `people` aliases (its D9). Ordering and field edits are `tix edit` in a terminal. Ticket-only changes on develop are left to the ticket cycle (`ticket-boardui.md` open question 2).

What `add-ticket-common-format` provides (in flight, blocking; see `dependencies.yaml`). Citations are to that change's files as of its working tree on 2026-12-03 (LFS rework, not yet committed):
- **Package:**
  - `packages/ticket-cycle/` with `package.json`: `exports` `.` → `dist/format/index.js`, `./schemas/*` and `./templates/*`; `files` incl. `schemas/`, `templates/`, `dist/` and the `AGENTS.md` negations; a build (design D1, tasks 1.1).
  - Runtime deps `yaml`, `ajv`, `ajv-formats`.
  - The publish wiring (tasks 1.2).
- **Schemas and templates:** `schemas/*@1.json`, plus `templates/config.yaml`, `templates/frontmatter-binding.yaml` and `templates/tickets-guide.md`. `tix init` writes the last two as `tickets/.frontmatter.yaml` and `tickets/AGENTS.md` (tasks 2.1–2.3). The Git LFS lines come from `templates/gitattributes` and `templates/lfsconfig` (tasks 2.3), merged into the root `.gitattributes` / `.lfsconfig`.
- **Skill:** `.pi/skills/ticket-cycle/SKILL.md` with the format section only (tasks 1.3).
- **Format core** (no filesystem writes, no network):
  - YAML layer and kb-safe emitter (design D3, tasks 3.1).
  - Bundled schema registry with the `.schema/` copy rule: `.schema/` holds exactly the versions `.frontmatter.yaml` lists plus `binding@1.json`, each byte-equal to the bundled file of the same name; a missing, extra, stale or differing copy is an error, and `.frontmatter.yaml` itself is validated by `binding@1` (3.2; spec "Schema copies").
  - Event parse, fold and per-event transition check (3.3).
  - Pinned `compareKeys`, `compareIds`, `compareStrings`, `slug` and `sanitizeFileName` (D5).
  - The attachment rule: every `attachments/` row's `sha256` and `size` equal the LFS pointer's oid and size, checked without downloading (D9).
  - Folder-only derivation of the derived `ticket.md` keys, facts line, `Parent:` line, the whole `relations.md`, and the `comments.md` / `attachments.md` frontmatter (D5).
  - Folder state, the single condition evaluator (`tix list` must use it), `searchWeight`, and the safe `comment_themes` matcher (D7, 3.6).
  - A tree check over a read adapter and a **tracked-file list** (D10, 3.7).
  - `kbFrontmatterConfig(config, existing?)` (3.8).
  - `migrate(kind, value, from, to)` (3.9).
- **Format rules `tix` must follow** (design D4, D6, D7, D10):
  - `move` carries `from` (the observed state) and `to`, and is checked per event. With a comparison base a new move must also start from the folded status (no-op moves allowed), so a union of two valid branches is invalid when one side acted on an older status (spec "Move starts from the folded status"); a link/unlink race on one pair can leave an asymmetric relation ("Merges not covered").
  - There is at most one `create`.
  - A relation is a `link` event in each folder. `parent`/`child` are built in, with `parent` single-valued; `ticket.md` `parent` is derived from the folded `parent` link and never appears in `edit.fields`.
  - Config renames and retirements are recorded, never deleted (`workflow.renamed`, `workflow.retired`, `workflow.retired_transitions`, `relations_renamed`, `relations_retired`, each with a UTC timestamp `since`); old names map to their target before fold and checks, and an event at or after `since` that uses an old or retired name is an error (spec "Recorded renames and retirements", "Rename mapping", "Event names resolve").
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
- Offline by default: only `fetch` uses the network (`attach` stages locally; bytes reach the LFS server with the user's `git push`).
- Workflow-agnostic: state names come from `config.yaml`, never from code.

**Non-Goals:**
- Git index or history operations. `tix` never commits, pushes or fetches refs; the only index write is `attach` staging its own file (`fetch` may refresh that file's stat data, never staged content), and the only download is `fetch` pulling one LFS object.
- Any change to the format or the format core's exports. Format gaps are reported back, not patched in `tix`.
- Changes to openspec skills, kb, boardUI or judo-ng.

## Decisions

### D1. Package shape
- **Build:** `src/cli/**` compiles with the format core into `dist/cli/`.
- **`package.json`:**
  - `"bin": {"tix": "./bin/tix.mjs"}`;
  - `exports` gains `"./cli-schemas/*"`;
  - `files` gains `bin/`, `cli-schemas/` and `.pi/skills/`;
  - `engines.node` is set to `>=22.19.0` when the format change has not set it.

  `add-ticket-common-format` adds `.pi/skills/` to `files` (its task 1.1); this change keeps it.
- **Shim:** `bin/tix.mjs` resolves `dist/cli/main.js` at runtime. When it is missing, the shim prints the build command and exits 4; with `--json` it writes the error envelope (`external-tool`). Import errors other than "module not found" are re-thrown, not masked.
- **Dependencies and install:** no runtime dependency beyond the format core's. Users install globally, and CI uses `npx -p`.

### D2. Commands, exec, output
- **Commands:** each is `run(args, ctx) → Result | TixError` over an injected `root`, `fs`, `exec`, `clock`, `env`, `rng` and `stdinIsTTY`.
- **Exec module:** `src/cli/exec.ts` is the only `node:child_process` importer, with the marker on its import line. It uses `execFile` with argument arrays and never a shell, runs `git -C <repo root>`, and sets `windowsHide: true` for `git` (including `git lfs`). It sets no time limit of its own on any subprocess (Open Question 7): a stalled `git lfs pull` is bounded only by git and git-lfs's own settings (e.g. `lfs.activitytimeout`, unverified), so a large but slow download is never killed; a caller that needs a bound (an agent, the board) applies its own. The README documents this.
- **Envelope:** `{v:1, ok, command, result}` or `{v:1, ok:false, command, error:{code, message, details?}}`.
  - `result` and `error.details` each have a JSON Schema per command or code in `cli-schemas/`. For example `validation-failed` → `{diagnostics}`, `conflict` → `{cause, …}`, where `cause: merge` carries `{paths, conflicts, warnings, followUps}`, `cause: journal` names the journal and `cause: lfs-url` names both URLs, `usage` → `{candidates?}`.
  - Within `v:1` schemas only gain optional properties.
  - Human-readable warnings go to stderr. Structured warnings are part of `result` / `details`.
- **Exit codes:** 0 ok; 1 domain error; 2 `usage`; 3 `lock-busy`; 4 `external-tool` (git/git-lfs/editor/missing build); 5 `io` (filesystem error).
- **Global flags:** `tix --version` and `tix --help` need no root and never fail on a missing `tickets/`. `--version --json` returns `{version}`.
- **`--root` mode:** `--root <dir>` / `TIX_ROOT` selects `<dir>/tickets/` without git. Every command except `init`, `resolve`, `validate --base` and `fetch` works there (those fail with `usage` naming `--root`, or `TIX_ROOT` when root mode came from the variable), and identity skips the git steps (D6).

### D3. Write transaction
1. **Prepare outside the lock:**
   - The editor runs on a file in `os.tmpdir()/tix-<rand>/` (mode 0700, removed in `finally`; on Windows the mode has no effect and the directory is private through the user profile's ACL).
   - For `edit`, record the `events.jsonl` length and hash of each folder the edit will touch.
   - For `attach`, copy and hash the file into its temp path (D12).
2. **Lock** (D4).
3. **Re-read and check:**
   - Re-read the folders and `config.yaml`.
   - `edit` fails with `stale` if a recorded folder changed. `attach` re-checks key existence, id uniqueness, that the target path is absent, and the newline and far-future checks below on its folder.
   - Preconditions, all before any write:
     - key and values known;
     - transition allowed for the observed `from`;
     - not assigned to another person or claimed by another worktree (D4);
     - no parent cycle;
     - bodies contain no unfenced conflict-marker line;
     - every touched `events.jsonl` ends with a newline;
     - the newest instant in each touched folder is not more than one day ahead of now.

     A failed newline or far-future check is corrupt committed data: the command fails with `validation-failed`, its diagnostics name the file, and the message names the remedy for the cause: a complete last event without `\n` → `tix validate --fix-derived` (appends the `\n`); an unparseable last line → `tix validate --fix-derived --drop-torn-line <KEY>`; a far-future event → no automatic fix, check the local clock, and a wrongly dated event is a human repair reviewed in a PR. A 0-byte `events.jsonl` has no `create` and is corrupt in the same way. `validate --fix-derived` is the repair path and is not subject to these checks. `tix validate` reports any event more than one day ahead of now as an error, so CI rejects events written by a machine whose clock runs fast.
4. **Compute in memory:**
   - Build all event lines for every touched folder, each `move` carrying `from`. Each `ts` is clamped to max(now, newest instant in that folder + 1 ms).
   - Reserve keys (D4).
   - Compute all new bytes through the format core and the `tix` renderers (D9). A derived file that becomes empty (for example `relations.md` after the last `unlink`) is marked for deletion.
5. **Journal:** when more than one folder is touched, write `<git-common-dir>/tix/journal-<token>` holding each folder's event lines; in `--root` mode the journal goes to `<root>/.tix-journal-<token>`, outside `tickets/`.
6. **Write, per folder:**
   - Re-check the lock token (fencing).
   - Append that folder's event lines in one `appendFile`.
   - Replace changed files through `.<name>.tix-tmp` + `rename`. On Windows a `rename` or unlink that fails with `EPERM`/`EBUSY`/`EACCES` because a lock-free reader has the file open is retried with backoff for up to 1 s before `io`; lock breaking does the same.
   - Delete emptied files.
7. **Clean up:** remove the journal, then unlock.

Derivation is folder-only (format D5), so no folder other than the touched ones changes.

**Failure handling:**
- **I/O error in step 6:** `tix` truncates appended `events.jsonl` files to their recorded length, restores deleted or replaced files from in-memory copies, removes temp files and fails with `io`. A burned reserved number is harmless.
- **Crash:**
  - A leftover journal makes the next write fail with `conflict` until `tix validate --fix-derived` runs. That command replays each folder's missing journal lines by event id, so a half-written relation pair is completed, never guessed. It then deletes the journal and `*.tix-tmp` files idle for 2 minutes (a younger one may belong to an in-flight `attach`), re-derives, and deletes emptied files.
  - A torn last line stays an error unless `--drop-torn-line <KEY>` names that folder.
- **Producer input contract for `--fix-derived`:** the producer writes `events.jsonl`, the static `ticket.md` frontmatter keys and description, and the comment and attachment entries. `tix` writes everything derived. The importer relies on exactly this.

**Tracked-file list for the tree check:**
- In git: `git ls-files --cached --others --exclude-standard -- tickets/`, so new untracked tickets count and ignored files (`.lock`, `*.tix-tmp`) do not.
- In `--root` mode: every file under `tickets/` except `.lock` and `*.tix-tmp`.

**Damaged tickets on read:** each command parses only its own sources. `show` parses every file of the folder. `list` and `next` read folder state (`ticket.md` frontmatter plus `relations.md`, format core) and `comments.md` frontmatter, never `events.jsonl`. A ticket whose sources do not parse makes `show` fail with `validation-failed` and its diagnostics. `list` and `next` skip it, write a warning to stderr, and name it in `result.warnings`; `list`'s result is `{tickets, warnings}`. `index` fails with `validation-failed`, because it must not write a partial result. `resolve` reads both sides and the merge base from blobs, so conflict markers in working-tree files are its normal input; it fails with `validation-failed` only when a side's or the base's blob does not parse. CI `tix validate` still fails on the damage.

**Reads:** `show`, `list`, `next`'s scan and plain `validate` take no lock. When `show` sees derived keys disagreeing with the fold, or any of these reads hits a file that does not parse, it re-reads once after 50 ms before reporting; this covers the window between append and rename in step 6. If the derived keys still disagree, `show` returns the fold's values and names the stale derived file in `result.warnings` (`--fix-derived` repairs it). Plain `validate` scans without the lock, then re-checks only the folders with errors once under a short lock (acquired like a writer's, waiting up to `TIX_LOCK_TIMEOUT_MS`; if the lock stays busy it reports the unconfirmed errors with a warning instead of `lock-busy`, so plain `validate` never exits 3) and reports the errors that persist, so a long check never blocks writers and a concurrent write is not reported as damage. `validate --fix-derived` holds the lock throughout.

### D4. Lock, heartbeat, reservation and claims
- **Lock:** `tickets/.lock` (gitignored, so it is outside the tracked layout). It is created with `open(…,'wx')`, and the record `{pid, host, started, token}` is written in the same call.
- **Heartbeat:** holders refresh the lock's mtime every 30 s. This covers long `validate --fix-derived` or `resolve` runs over thousands of tickets.
- **Unreadable record:** a missing or unparseable record counts as live until its mtime is 2 minutes old.
- **Waiting:** a writer polls every 100 ms up to `TIX_LOCK_TIMEOUT_MS` (an attempt at exactly the deadline still counts) (default 10000; the repo's `*_TIMEOUT_MS` convention), then fails with `lock-busy`. The wait is measured from the first lock attempt. `0` fails at the first busy attempt; an empty, non-integer or negative value is `usage`. Only commands that wait on the lock read the variable, so a bad inherited value never breaks a lock-free read.
- **Stale:** a lock is stale when its pid is dead on this host, or when the host differs (or the pid cannot be checked) and the mtime is 2 minutes old. A live same-host holder is never broken.
- **Breaking:** rename the lock into `<git-common-dir>/tix/broken-<rand>`; on `EXDEV` or in `--root` mode, unlink it. Then retry `wx`. A writer whose lock was broken fails the per-folder fencing check in D3 step 6. `validate --fix-derived` prunes `broken-*` files older than 24 h under the lock. These lock moves, and creating and removing the locks, are the only "lock artefacts" a rejected command may leave.
- **Key reservation:** `<git-common-dir>/tix/keys`, under a `wx` lock in the same directory, records every number allocated by `new` and every `K′` allocated by `resolve`. Two worktrees of one clone therefore never allocate the same key.
- **Claims:** `<git-common-dir>/tix/claims` records `{key, worktree, person, ts}` for `claim` and `next`.
  - `next` skips keys claimed by another existing worktree less than 24 h ago (age < 24 h).
  - `claim` on such a key fails with `assigned-to-other` unless `--force`.
  - Entries of removed worktrees, or 24 h old or older, are pruned.
- **`--root` mode:** a scratch tree has a single writer, so there is no key reservation and no claims registry; keys come from the tree alone, `--base` on any command is `usage` naming `--root`, and an inherited `TIX_BASE` is ignored with a warning.

### D5. Ids, time, comment rendering
- **Ids and time:** ids come from `crypto.randomInt`, re-drawn on a clash. `ts` is clamped as in D3. Comment `created` is the clamped UTC minute.
- **Placement:** comment sections and attachment rows are inserted at their `(created, id)` position (`compareIds`), and existing bytes stay unchanged.
- **Comment bodies:** headings of level ≤ 3 are demoted to level 4 (format D10).
- **Themes:** a comment's themes are the format core's `comment_themes` matches plus the `--theme` values. A `--theme` that is no configured theme is `unknown-value`, nothing written (write-time only; the format treats an unconfigured theme in an existing comment as a warning, so history stays valid when themes change). Matching uses the core's literal-phrase matcher: `|`-separated phrases, case-insensitive whole words, ≤ 200 chars and ≤ 32 phrases per pattern, first 64 KiB. No regex runs, so no pattern is unsafe; a pattern over those limits is a `config.yaml` diagnostic from the core, and `note` fails with `validation-failed`.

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
- **Base ref:** `--base` > `TIX_BASE` > `origin/HEAD`. An explicitly given `--base` or `TIX_BASE` that does not resolve fails with `usage` naming it. Only a missing `origin/HEAD` falls back, with the warning "no base ref; allocating from the working tree and reservations only".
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
- **Conflicted files:** working-tree ticket files with conflict markers are expected; `resolve` never parses them, only the blobs (damaged-ticket rule, D3).
- **Union:**
  - `events.jsonl`, comment sections and attachment rows are unioned by id. The default side's `events.jsonl` is kept byte for byte and in order, and branch-only lines are appended after it (never sorted: format "Base events are immutable"); `comments.md` has no git merge driver, so concurrent comment appends always arrive here as a conflict.
  - The same id with different content fails with `conflict`.
  - No event is dropped or rewritten for a rename: `events.jsonl` is never rewritten (format "Recorded renames and retirements"), and a branch event dated before a rename's `since` already resolves through the core's rename mapping. A rewritten line would also keep its id while a pushed copy of the branch holds the original, an id collision at the next union (format "Event id collisions").
  - After the union and any renumbering (Collisions below), `resolve` runs the core's checks over its scope with the default side as the comparison base, and reports exactly what the core reports: a branch-only move whose `from` differs from the folded status unless its `to` equals that status (a no-op; format "Move starts from the folded status"), a branch-only event dated at or after the `since` of a rename or retirement that uses that old or retired name or transition (format "Event names resolve", "Retired transitions"), and an asymmetric relation (format "Merges not covered"). These are listed in `conflicts`, and `resolve` fails with `conflict`.
  - Branch-only `assign` events that disagree with a default-side `assign` after the merge base are reported as warnings.
- **Re-derivation and static fields:**
  - Derived files are re-derived, and emptied ones are deleted. `index.md` takes the default side's copy.
  - Static fields are merged three-way per field. A two-sided different change keeps git's conflict file and fails with `conflict`.
- **Collisions** (a folder whose union holds two different `create` ids):
  - Under a rebase, `resolve` fails with `conflict` and asks for `git rebase --abort` followed by a merge.
  - Under a merge, colliding branch tickets are renumbered in key order from one cursor (`K′`, `K″`, …), reserved in the reservation file, until no collision remains. Each default-side folder is restored from `MERGE_HEAD`. In scope, branch-only events (incl. `parent`/`child` links) that target an old key are rewritten, then everything is re-derived. Renumbering runs before the core checks above, so a key collision is never reported as a `conflict` (with a base, a branch `create` in a folder that exists on the base would otherwise be one).
- **Output:** `resolve` writes only under `tickets/` and never touches the index. The result (or `error.details` on `conflict`) carries `paths`, `conflicts`, `warnings` and `followUps`.
  - Attachment files move with the renamed folder; their rows' relative `location` stays valid, so no attachment follow-up exists. `paths` lists both the old and the new attachment path, so `git add` records the move; the default side's files under the old key are restored from `MERGE_HEAD` and left alone.
  - Follow-ups: proposals with `ticket: K` (root repo and submodules), the branch name, the PR title and commit subjects.
  - The skill tells the agent to `git add` exactly `paths` and to finish the follow-ups first.
- **`validate --base`:** reports a folder whose `create` id differs from the base's folder with the same key. Conflicted PRs may not run CI (unverified), so `resolve` is the primary guard.

### D9. Producer rendering in `tix` (not exported)
- **`ticket.md`:** frontmatter with the static keys in schema order, through the core's kb-safe emitter, plus the derived keys. Body: `# <title>`, the core's facts and `Parent:` lines, a blank line, then the description.
- **Comment section:** per format, with demoted body headings (D5).
- **Attachment row:** per the format table.
- **`index.md`:** frontmatter `schema`, `project`, `tickets`, `open`, `done`. Body: one table `key | title | status | comments`, ordered by `compareKeys`. The size for a 6,324-ticket tree is measured in task 3.9.
- **Byte stability:** within a schema version, output is byte-stable across package versions, guarded by golden tests.

### D10. Workflow semantics from `config.yaml`
- **Start state:** the unique `in-progress`-category state reachable from `workflow.initial` by one transition. If none or several exist, `claim` and `next` fail with `usage` naming the config.
- **Reason required:** a move into a terminal state (a state with no outgoing transitions; `cancelled` in the template) requires `--reason`, recorded as a comment in the same transaction. An empty or whitespace-only reason counts as missing (`reason-required`).
- **`claim`:**
  - Assigns the ticket to the person, and moves it to the start state when it is in `workflow.initial`.
  - It is a no-op only for the person's own ticket outside the initial state.
  - Outside the initial state, it only assigns.
- **`release`:** on the person's own ticket it clears the assignee, moves the ticket back to `workflow.initial` when the config has that transition from the current state (else status unchanged), and removes the claims entry.
- **`next`:** picks among initial-state tickets that are unassigned or the person's own and not claimed by another worktree. Order: `priorities` order with an empty priority last, then `rank` with empty last, then `compareKeys`.

### D11. `edit`, parents and links
- **Field flags:**
  - `--title`, `--type`, `--priority`, `--rank`: `--rank ""` clears; a negative or non-integer rank, or one above 9007199254740991 (the format's maximum), is `usage`.
  - `--parent K|""`: writes the `parent`/`child` `link` / `unlink` events on the child, the old parent and the new parent; `parent` is derived from them, so no `edit` event lists it. A self-parent or a cycle is `usage`.
  - List flags replace the list, with `--add-*` / `--remove-*` variants.
  - `--body-file F|-` replaces the description.
  - One `edit` event lists the changed keys, using `description` for the body.
- **Editor mode:** only on a TTY without `--json` and without field flags. `$EDITOR` (else `vi`; on Windows `EDITOR` must be set, else `usage` pointing to the field flags) is parsed with POSIX shell-word rules (quotes honoured), with no shell. Changed derived or unknown keys are `usage`. On Windows an editor that resolves to a `.cmd`/`.bat` shim (e.g. `code.cmd`) cannot start without a shell, so `edit` fails with `external-tool` naming the field flags as the alternative; an `.exe` editor works.
- **`link` / `unlink`:**
  - `--rel parent|child` is `usage`.
  - A local `KEY2` (prefix `prefix` or in `local_prefixes`) without a folder: `unknown-key` without `--url`; with `--url`, written in `KEY`'s folder only, with a warning (the format's link-target rule). Other prefixes are external and need `--url`.
  - `--change <name>` links every active change directory with that name (root repo and submodules), or one chosen with `--path`.
  - `--change <name> --archived` relinks: for each linked path of that name whose directory has moved to `archive/<date>-<name>` (newest date wins), it writes `unlink` of the old path plus `link` of the archived path.
  - Only `https:` URLs are accepted (format "Untrusted URLs and paths").

### D12. Attachments (Git LFS)
- **Backend:** Git LFS only, on any LFS server: the git host's own LFS by default, or a separate LFS server (e.g. a self-hosted Gitea) named by `url` in the committed `.lfsconfig` `[lfs]` section (`tix init --lfs-url`, D14). git-lfs then sends every LFS object of the repo there; the git repo stays where it is. GCS bucket rejected in favour of Git LFS: one backend with the LFS server's access (no Google group, service account or IAM), integrity from the pointer oid, and clones get pointer files only.
- **Access and authentication:** attachments have the LFS server's access: the git host's (same as the repo) by default, the separate server's when `lfs.url` is set. `tix` stores no credentials; `fetch` and the `git push` after `attach` authenticate through the normal git credential helper for the LFS host (for a separate server e.g. a personal access token). Only `attach` (push) and `fetch` need it; CI never does, because CI checks out pointers only. With a separate LFS server the git host's web UI shows only the pointer; `tix fetch` is the way to read a file.
- **`attach`:**
  - Outside the lock: in git mode check `git-lfs` is installed and the root `.gitattributes` tracks the path with `filter=lfs`, (a deterministic check). It also looks for `git lfs pre-push` in the effective hooks directory's `pre-push` (`core.hooksPath` honoured); this is a text heuristic, so a miss is only a warning naming `git lfs install`, or adding `git lfs pre-push "$@"` to the custom hook when `core.hooksPath` is set (without the hook a push sends pointers without objects; recovery is `git lfs push --all`); choose the path `tickets/<KEY>/attachments/<a-id>-<sanitizeFileName(base)>`; copy and hash the file into `.<name>.tix-tmp` beside it, so copying never holds the lock. `git add`'s clean filter still re-hashes the file under the lock, so a very large attachment makes concurrent writers wait (the largest JNG ticket holds 75 MB of attachments; a multi-GB file can exceed `TIX_LOCK_TIMEOUT_MS`, see Risks). `--root` mode needs no `git-lfs`.
  - Under the lock: fail with `exists` if the path is present (files are never overwritten), rename the temp file into place, stage it with `git add` (the LFS clean filter creates the object), then read the staged blob (`git cat-file`) and require an LFS pointer whose oid equals the computed `sha256`; otherwise the filter is not active, so unstage, remove and fail with `external-tool` (raw bytes must never be committed). Then insert the row (attachments have no event; `updated` comes from the row, as for comments). On any failure the file is unstaged and removed, along with an `attachments/` directory the command created; when unstaging itself fails (e.g. `.git/index.lock` held), `error.details` carries the exact `git restore --staged <path>` command. In `--root` mode the file is renamed into place without staging.
  - The bytes reach the LFS server with the normal `git push` of the branch. Pushed objects cannot practically be deleted from the git host's LFS (on a separate server deletion is the operator's choice); attachments are treated as permanent either way, so a file is content-scanned (secrets, personal data) before `attach`.
- **References:** `repo:` and `https:` references are recorded without a file and need no `git-lfs`.
- **`fetch`:** `git lfs pull --include "tickets/<KEY>/attachments/<file>" --exclude ""`, then verifies `sha256`; git-lfs already checks the bytes against the pointer oid, so a mismatch means the row's `sha256` is wrong: `fetch` fails naming both hashes and the row as the likely fault, and, only if `fetch` itself replaced the pointer, restores it from the stage-0 index entry (else `HEAD`). Whether the command-line include/exclude override the committed `fetchexclude` is **unverified** (`docs/local-ticket-cycle.md` leaves it to implementation); task 3.8 checks it, and the fallback is `git -c lfs.fetchexclude= lfs pull --include <path>`. The file appears in place in the working tree; `tix` keeps no cache of its own (git-lfs keeps its object store under `<git-common-dir>/lfs/`). `fetch` changes no staged content; git may refresh that path's index stat data. `<file>` comes from the row's untrusted `location`: its basename must match `<id>-[A-Za-z0-9._-]+` (the `sanitizeFileName` output set) inside `tickets/<KEY>/attachments/`, so no glob or comma reaches `--include`; otherwise `fetch` fails with `validation-failed` naming the row, and `tix validate` reports the same row. A `repo:` or URL row has no file: `fetch` fails with `usage`. Needs git, so not in `--root` mode.
- **`validate`:** the format core reads the pointer (or hashes a smudged file); no download and no `git-lfs` needed.

### D13. Generated CI workflow
`templates/github-workflow.yml` is rendered by `tix init` with the package version, the Node version (minimum of `engines.node`) and the default branch.
- **`validate` job:** runs on every `pull_request` with no path filter. Checkout uses `fetch-depth: 0` and no submodules. `BASE_REF` comes through `env:`, and the job runs `npx -y -p <pkg>@<version> tix validate --base "origin/$BASE_REF"`. `contents: read`.
- **`reindex` job:** runs on `push` to the default branch with `paths: tickets/**` and `concurrency`, with `contents: write`. Up to three attempts of: fetch, hard-reset to `origin/<default>`, `tix index`, and when changed, commit `chore(tickets): reindex` and push. After the third failed push the job passes with a `::warning::` annotation (Open Question 6): a stale `index.md` breaks nothing and the next run fixes it, while a repeating warning still surfaces a permanent cause such as branch protection.
- **`validate --base`:** compares `index.md` against the merge base. A `--base` ref that does not resolve, or has no merge base with `HEAD` (shallow clone, unrelated history), fails with `usage` (exit 2) naming the ref; the checks are never silently skipped.
- **Drift:**
  - `validate` uses the core's schema-copy rule: `.schema/` holds exactly the versions `.frontmatter.yaml` lists plus `binding@1.json`, each byte-equal to the bundled file of the same name; a missing, extra, stale or differing copy is an error. `.frontmatter.yaml` is validated by `binding@1`; the format lets a rule list several schemas, and `tix` itself writes two versions of a kind only during a switch (D15).
  - A running version newer than the workflow pin is a warning.
  - `tix init` writes a `CODEOWNERS` recommendation for `tickets/.schema/`, `tickets/.frontmatter.yaml`, `.lfsconfig`, `.gitattributes` and the workflow (printed and in the README). Drift detection catches mistakes, not a hostile PR.
  - `validate --base` warns when the PR changes `lfs.url`, `fetchexclude` or the `tickets/` lines of `.gitattributes` versus the base, since that redirects or exposes attachment bytes.

### D14. `tix init` re-runs
- **Files under `tickets/` and the workflow** are created when missing and never overwritten.
- **`.gitignore`:** lines are appended when missing (`tickets/.lock`, `tickets/**/.*.tix-tmp`, `tickets/**/.DS_Store`, `tickets/**/Thumbs.db`), so OS noise never enters the tracked-file list.
- **Git LFS:** the root `.gitattributes` gains `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` and the root `.lfsconfig` gains `[lfs] fetchexclude = tickets/**` when missing, so clone, checkout and CI (`actions/checkout` has `lfs: false` by default) get pointer files only. With `--lfs-url <url>` the `[lfs]` section also gains `url = <url>` next to `fetchexclude`; a newly created `.lfsconfig` without it holds only `fetchexclude`, and a re-run without `--lfs-url` leaves an existing `url` untouched. An existing `.lfsconfig` is merged, never clobbered: an existing `fetchexclude` whose comma list lacks the literal `tickets/**` is extended to `<old>,tickets/**`, and an existing `fetchinclude` is left alone (it is one comma-separated value; a second key would drop one of them). Values are written with `git config -f .lfsconfig`, which escapes them. `--lfs-url` accepts only an absolute `https` URL (plain `http` only when the host is exactly `127.0.0.1`, `[::1]` or `localhost`, for local tests; a credential must never travel in clear text; other `127.0.0.0/8` addresses are refused, Open Question 4) without whitespace, control characters or `#;"\` (else `usage`, exit 2); an existing different `url` fails with `conflict` naming both URLs (changing the LFS server is a deliberate hand edit), the same `url` is a no-op. Because `lfs.url` redirects every LFS object of the repo, `init --lfs-url` warns when `.gitattributes` already tracks LFS paths outside `tickets/`: objects already pushed for them become unfetchable unless copied to the new server. Before the LFS line, `.gitattributes` gains `tickets/** text eol=lf`, so Windows checkouts with `core.autocrlf` keep ticket files byte-identical; the attachment line's `-text` overrides it for attachments. The eol line is inserted before an existing LFS line, never appended after it. It is repo setup owned by `tix init`, not a format rule. `init` needs no `git-lfs`. `init` needs git (submodule check, root files), so it is not available in `--root` mode.
- **kb config:** the `frontmatter` keys in `.pi/dashboard/knowledge_base.json` are re-derived from the **current** `tickets/config.yaml` on every run, merged through `kbFrontmatterConfig(config, existing)`. judo-ng can therefore re-run `tix init` after filling its 13 relation pairs.
- **Validation:** `tix validate` warns when the kb config lacks derived keys.
- **`tix migrate`** re-derives the kb keys too.

### D15. `tix migrate`
A per-kind driver over `migrate(kind, value, from, to)`:
- each frontmatter block (`kind` from its `schema:`);
- `config.yaml`.

It never rewrites an `events.jsonl` line: the format keeps every published `event@N` valid and readers up-convert on parse, so a migration on develop never makes an event id differ from the copy on an open branch. It adds the new `event@N` to the events rule, so new lines may use it.

`migrate` then re-emits through the kb-safe emitter, re-derives, refreshes `.frontmatter.yaml` to list only the versions still in use (both only while a kind is mixed) and `.schema/` to exactly those copies, deleting copies no longer listed, and validates. On failure it restores the tree from in-memory copies and fails with `validation-failed` (diagnostics name the ticket or file) when a migration step or the post-migration validation failed, or `io` only for a filesystem error (Open Question 5).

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

### D17. Performance budgets and platform
Sized from the public JNG Jira (6,324 issues, fetched 2026-12-03). Per-ticket maxima: description 32 KB (JNG-3541), 285 changelog entries (JNG-1193), 221 children (JNG-3491), 9 comments / 13.5 KB, 15 attachments; p99 is 11.9 KB description, 42 entries, 11 relations. Corpus: ~3.3 MB description text, ~0.34 MB comment text, ~46,600 changelog entries.
- **`show`:** < 1 s p95 (20 runs) on the largest-ticket fixture (64 KB description, 600 events, 500 relations, 20 comments / 32 KB, 30 attachment rows) and on copies shaped like JNG-3541 (text-heavy) and JNG-3491 (epic), independent of tree size: median on the 6,324-ticket tree ≤ median on a 1-ticket tree + 100 ms. `show` reads one folder, so the fixed cost is Node start-up and module/schema loading. The board's 10 s kill (`add-ticket-boardui` `ticket-board-api` spec) is the hard ceiling, not the target.
- **`list`:** < 3 s at p95 (D-c; with 10 runs, the slowest run), on a synthetic 6,324-ticket tree following the JNG distribution.
- **`validate`** (full tree): < 60 s in one run on the same tree in `--root` mode; and `validate --base` in git mode (CI's command) < 60 s on a synthetic repo holding that tree with a two-commit history.
- **Measurement:** a seeded generator (fixed seed, the D17 distribution: per-ticket sizes drawn from the measured percentiles, epics with up to 221 children) builds the trees; `show` and `list` run in `--root` mode (the board's path) on key `T-1` of the largest-ticket fixture, with 2 warm-up runs discarded. The timed tests are `*.budget.test.ts` files, so they run only in the nightly budget lane (`npm run test:budget`, one file at a time; `openspec/specs/parallel-test-execution/spec.md`), not in `npm test`. These tests run in their own nightly job `ticket-cycle-budget` (ubuntu-latest, `timeout-minutes: 25`), not in the shared budget job, whose 10-minute limit is already ~3 min used and where caches do not survive. Warm-ups apply to `show` and `list` only; `show` 20 runs per fixture, `list` 10, `validate` one run per mode; trees are generated per run from the seed (~1 min, measured in the task). `validate`'s single run is a hard ceiling far above its expected time, accepted as a trade-off against job time. A miss fails the test.
- **LFS in tests:** `attach`/`fetch` tests use git-lfs with a `file://` LFS remote (standalone transfer agent) or a loopback server; CI installs git-lfs; locally these tests skip with a stated reason when git-lfs is absent. The qa smoke VMs install git-lfs as a provisioning step (minimum version for the `file://` standalone transfer agent: unverified, checked in the smoke task).
- **Platform:** Linux, macOS and Windows, all commands. A qa smoke on each OS (`qa/tests/*.sh` for Linux/macOS, `*.ps1` for Windows) packs the package, installs it globally on a clean VM and runs `tix --version`, `init`, `new`, `move`, `validate`, and `attach` + `fetch` against a local LFS remote. Windows specifics: `USERNAME` identity fallback (D6), `.cmd` editors (D11), `tickets/** text eol=lf` (D14).

### D18. `tix config` renames and retirements
Writes the format's recorded renames and retirements, so a workflow or relation change never invalidates `events.jsonl`. Each command runs as one write transaction (D3) under the lock, sets `since` (`YYYY-MM-DDTHH:MM:SSZ`) to the first whole UTC second strictly after both now and the newest event `ts` in the tree, so no existing event (including one written earlier in the same second, or clamped ahead of a slow clock by D3) falls at or after it, rewrites `config.yaml` through the kb-safe emitter, re-derives every affected folder, and returns `paths`. The command scans every folder's fold under the lock (find users of a name, re-derive), so it is budgeted like a full-tree `validate` (D17) and the README advises running it when no agent is writing. It appends no events, so no journal is written; an interrupted run leaves derived files stale, which `tix validate --fix-derived` repairs (D3).
- **`rename-state OLD NEW`:** `OLD` an active state, `NEW` unused (not active, renamed or retired), else `unknown-value` / `usage`. Replaces `OLD` with `NEW` in `states`, `initial`, `transitions`, `category` and `labels`, and records `workflow.renamed.OLD = {to: NEW, since}`. Folders whose folded status was `OLD` are re-derived.
- **`retire-state S`:** `S` an active state other than `workflow.initial`. Fails with `usage` listing the keys when any ticket folds to `S` (move them first). Removes `S` and its transitions, records `workflow.retired.S = {since}` (the format keeps moves into or out of `S` dated before `since` valid).
- **`retire-transition FROM TO`:** a configured transition. Removes it and appends `{from, to, since}` to `workflow.retired_transitions`.
- **`rename-relation OLD NEW`:** `OLD` an active direction name, `NEW` unused and valid (`^[a-z][a-z0-9_]*$`, not reserved). Renames that direction in its pair, records `relations_renamed.OLD = {to: NEW, since}`, re-derives folders holding links under `OLD`, and refreshes the kb facet keys like `tix init` (D14), since relation directions are frontmatter keys.
- **`retire-relation NAME`:** retires the pair (`NAME` and its inverse). Fails with `usage` listing the keys when any folder folds a link under either direction (unlink first). Removes the pair, records both directions in `relations_retired`, refreshes the kb facet keys.
- **Hand edits** of the same keys are allowed; `tix validate` checks them through the core.
- **`rename-resolution OLD NEW` / `retire-resolution R`:** like the state commands, over `resolutions`, `resolutions_renamed` and `resolutions_retired` (resolutions are derived from `move.resolution`, so they are never changed with `tix edit`); `retire-resolution` fails with `usage` listing the keys while a ticket folds to `R`.
- **Not offered:** renaming types or priorities (static values, changed with `tix edit`; the format rejects removing one still in use); un-retiring (add the name back as a new active name under a different spelling, or revert the config commit before anything used the retirement).

## Risks / Trade-offs

- **The format change is still moving** (several revisions during this planning) → this design cites its 2026-12-03 working tree. The implementation starts only after `add-ticket-common-format` is archived, and task 0.1 re-checks every citation.
- **Branch protection blocks the reindex push** → allow GitHub Actions to bypass, or push with a deploy key. A stale `index.md` breaks nothing.
- **Renumbering cannot rename branches, PR titles or proposals** → these are reported as follow-ups, and the skill blocks lifecycle steps until they are done.
- **Journal replay depends on the git common dir surviving** → the alternative is a manual pair fix reported by `validate`.
- **Claims registry is clone-local** → cross-clone duplicate claims surface as `resolve` assign warnings.
- **`--as` is unauthenticated** → write access and PR review are the controls.
- **A PR can weaken its own check** → mitigated by the `CODEOWNERS` recommendation.
- **A very large attachment holds the lock while `git add` hashes it** → concurrent writers wait and may hit `lock-busy`; the README advises attaching multi-GB files when no agent is writing.
- **LFS objects are permanent once pushed** → files are never overwritten and are content-scanned before `attach`.
- **LFS quota/cost** → owned by whoever runs the LFS server (the git host's plan by default, the separate server's operator otherwise); ~2.3 GB at the judo-ng import plus low growth, settled in `import-jira-tickets` before the import. `fetchexclude` keeps bandwidth to on-demand `fetch`.
- **A separate LFS server holds the only copy of the attachment bytes** (the git host has pointers only) → that server needs its own backup.

## Migration Plan

1. Implement after `add-ticket-common-format` is archived.
2. judo-ng runs `tix init --prefix JNG` (with `--lfs-url` when it uses a separate LFS server; see `import-jira-tickets`), fills `config.yaml`, and re-runs `tix init` to refresh the kb facets (`import-jira-tickets` step 1). The importer validates with `tix validate --root`.
3. Rollback: un-pin or revert the package version. `tix init` only adds files and lines.

## Open Questions

Reported back to `add-ticket-common-format`; none changes this change's specs or tasks:
- `TIX_LOCK_TIMEOUT_MS` default (10000) may need tuning.

Scenario-design gate (2026-12-03): the drafted scenario catalog (95 rows covering all 175 spec scenarios) needs these answers before `test-plan.md` is written. Recommended answer first.

Questions 3–8 are owned by this change alone; all are decided and applied. Questions 1, 2 and 9 depended on `add-ticket-common-format`; they are decided and applied (spec, design and `test-plan.draft.md` rows), and that change's design lists the format rules the answers rely on.

1. **Decided:** linking to a local key (prefix `prefix` or in `local_prefixes`) that has no folder: `unknown-key` without `--url`; with `--url`, written in `KEY`'s folder only, with a warning, as the format's link-target rule allows (a + c). Applied: Requirement "Missing local link target" (scenarios "Missing local key", "Missing local key with URL"), D11 `link` / `unlink`, `test-plan.draft.md` E27. `--parent T-999` stays `unknown-key` (E15 unchanged; parents take no `--url`).
2. **Decided:** `tix note --theme X` with `X` not in `comment_themes`: (a) `unknown-value`, nothing written. A write-time rule only: the format keeps themes free-form and reports an unconfigured theme in an existing comment as a warning. Applied: Requirement "Configured note themes" (scenario "Unconfigured theme rejected"), D5 Themes, `test-plan.draft.md` E29.
3. **Decided:** empty or whitespace-only `--reason` on a terminal move counts as missing: (a) `reason-required`, nothing written. Applied: Requirement "Workflow enforcement" (scenario "Blank reason"), D10 Reason required, `test-plan.draft.md` E23.
4. **Decided:** plain `http` for `--lfs-url` is accepted only for the hosts `127.0.0.1`, `[::1]` and `localhost` (b). Applied: setup Requirement "LFS URL is checked before it is written" (scenario "Loopback host names"), D14, `test-plan.draft.md` E60.
5. **Decided:** a failed `tix migrate` restores the tree and fails with `validation-failed` for a failed step or post-migration validation, `io` only for filesystem errors (c). Applied: setup Requirement "Migration failure" (scenario "Failed migration is restored"), D15, task 5.5, `test-plan.draft.md` X13.
6. **Decided:** after three failed push attempts the reindex job passes with a `::warning::` annotation (b). Applied: setup Requirement "Reindex push failure" (scenario "Reindex push keeps failing"), D13, task 5.3, `test-plan.draft.md` X12.
7. **Decided:** no `tix` time limit on `git` / `git lfs` calls; git and git-lfs's own timeouts apply (a). A total-time limit would kill legitimate multi-MB to multi-GB downloads. Applied: Requirement "Safe subprocess and file handling", D2 Exec module, task 1.3.
8. **Decided:** `index` and `migrate` return `result.changed` (boolean), `init` returns `result.created` and `result.skipped` (lists of repo-relative paths) (a). Applied: Requirements "Reindex", "Scaffold tickets", "Schema migration", "Generated CI workflow" scenarios, task 1.4, `test-plan.draft.md` E21, E55, E64.
9. **Decided:** `--rank` accepts integers 0 to 9007199254740991 (2^53 − 1, the format's schema `maximum`); larger is `usage` ((a) = (b)). Applied: Requirement "Rank range" (scenario "Rank above the maximum"), D11 field flags, `test-plan.draft.md` E31.

Doubt-review cycle 6 (2026-12-08; Claude and cross-model glm-5.3, fresh context, without the earlier open questions in view) re-raised most of the cycle-5 questions and found new ones. Recorded here, nothing applied yet; numbering continues after 9.

Open — need a decision (raised in cycles 5 and 6):

10. Remedy for a `resolve` `conflict` (stale branch move, branch event at or after a rename's or retirement's `since`, asymmetric relation, id collision). Every fix today removes or re-ids a branch-only `events.jsonl` line, which skill "Hand edits forbidden" forbids, and no `tix` command does it; `tix link` / `unlink` cannot run while `resolve` keeps failing mid-merge: (a) `tix resolve --drop-event <KEY> <id>` (and re-id for collisions), branch-only lines only; (b) abort the merge and redo the work on a fresh branch; (c) `resolve` completes the merge and reports follow-ups, leaving the validation error to the PR's CI (works for asymmetric relations only).
11. How `tix config` writes `config.yaml` (D18). The kb-safe emitter writes flat frontmatter only (format "Flat frontmatter"), `config.yaml` is nested and may carry hand-written comments: (a) a targeted edit of the changed keys that keeps comments and formatting (recommended); (b) a canonical whole-file rewrite, comments lost.
12. `.pi/dashboard/knowledge_base.json` is written by `tix config rename-relation | retire-relation` and by `tix migrate`, but spec "Write confinement" names only the files `init` writes, and E54 runs neither: (a) name the kb file for `init`, `migrate` and `config` in Write confinement and extend E54; (b) only `init` writes it, the others warn to re-run `tix init`.
13. Other `config.yaml` entries that still name a retired state or relation after `retire-state` / `retire-relation`: rename chains that end at it (a config error, format "Rename mapping") and `search_weights` conditions: (a) refuse, listing every reference; (b) refuse for rename chains, warn for `search_weights`. (`labels` / `category` of a retired state are removed, see "Settled by the format".)
14. The skill's archive step runs `tix note --theme resolution`, which fails under question 2 unless `config.yaml` configures a `resolution` theme; whether the format template ships `decision` and `resolution` themes is unverified: request it from `add-ticket-common-format`, or make the skill step conditional.
15. `tix config` and `tix migrate` in `--root` mode (spec "Root mode limits" is silent): (a) allowed, without the kb file; (b) `usage` naming `--root`.
16. A merge where both sides edited `config.yaml`: `resolve`'s scope is ticket folders only: (a) `resolve` fails with `conflict` naming `config.yaml`, resolved by hand; (b) `resolve` merges config keys three-way. (Raised in cycle 5 only.)
17. Collision renumbering rewrites branch-only events that target the old key (incl. `parent`/`child` links) and keeps their ids (D8, spec "Key collision renumbering"); a pushed copy of the branch still holds the original line, an id collision at the next union (format "Event id collisions") — the same reason D8 no longer rewrites for renames: (a) give each rewritten line a new id; (b) append `unlink` + `link` events instead of rewriting; (c) accept, rewriting only before the branch is pushed.
18. A one-sided local link ("Missing local key with URL") becomes an asymmetric relation error once the target key is created, and a repeated `tix link` is a no-op: (a) `tix new` completes waiting one-sided links to the new key; (b) a repeated `tix link` writes the missing side; (c) document `tix link` from the new ticket's side.
19. No time limit (question 7) combined with the lock: a hung `git add` inside `attach` keeps the lock alive through the heartbeat, so every other writer ends in `lock-busy`: (a) accept and document; (b) a time limit only on git calls made while holding the lock.
20. `tix config` scans every folder under the lock (D18 says "budgeted like a full-tree `validate`"), but D17 and spec "Performance budgets" have no `config` budget or row, and the scan can exceed other writers' `TIX_LOCK_TIMEOUT_MS`: (a) add a D17 budget and P-row; (b) state the lock-hold trade-off and leave it unbudgeted.

Settled by the format, to apply (cycle 6; no decision needed):
- `tix move` from a retired state to `workflow.initial`, and `tix unlink` under a retired direction, must be allowed after the retirement's `since` (format "Cleanup after a retirement", "Retired values are not folded"); today `move` accepts only configured transitions, so a ticket left in a retired state can be repaired only by hand.
- `retire-state` must also remove the state's `labels` and `category` entries (format "Workflow labels": every key is a configured state).
- D13 / E49(c) still carry the "running version newer than the workflow pin" warning, which the format alignment dropped and no task implements.
- D8 says `resolve` reports "exactly what the core reports" but lists three cases; it should report every core diagnostic in `conflicts` (incl. two-branch re-parenting, retired values folded, `src` exemptions).

Bookkeeping (cycle 6):
- `tix edit KEY --parent K` alone hits the editor-mode rule now that `--parent` is not a field flag (spec "Editing static fields", D11, E33).
- `proposal.md` still lists `--parent` as recording an `edit` event, and still uses "drift" / binding-template wording (also `dependencies.yaml`, scenario "Loosened schema", task 5.1 "byte-identical `.schema/`", D5 "safe matcher").
- Task 5.5 still migrates "each event line" and verifies mixed-version migration; D15 and scenario "Event lines untouched" disagree on which event versions `.frontmatter.yaml` keeps, and the version new lines are written in is unstated.
- D18 and spec disagree on the error code for a renamed or retired `NEW`.
- D5 omits the NFC normalisation and word-boundary details of the theme matcher.
- No tasks for the nightly budget job, the qa smoke scripts, or the README notes D2 and D18 promise.

Not an issue: both reviewers cited a format rule "Retiring a state SHALL record each of its transitions in `workflow.retired_transitions`"; the format's current "Retired transitions" instead validates moves through a retired state dated before its `since`.

Decided at the same gate and already applied: a lock attempt at exactly the deadline counts (D4); a claim is active while its age is under 24 h (D4); `release` clears the assignee, moves back to `workflow.initial` when allowed and removes the claim (D10).

`command-executor` is not modified: its "Single-source child_process module" requirement covers `packages/server|extension|electron|shared/src` only (`openspec/specs/command-executor/spec.md:9`). `packages/ticket-cycle` is published standalone and cannot depend on the shared wrapper, so `src/cli/exec.ts` uses the per-line `ban:child_process-ok` marker that the enforcement test admits (`packages/shared/src/__tests__/no-direct-child-process.test.ts:73`). The requirement's scenario wording ("every `.ts` file under `packages/*/src/`") is broader than its SHALL; that mismatch pre-dates this change (kb uses the marker too) and is reported back.
