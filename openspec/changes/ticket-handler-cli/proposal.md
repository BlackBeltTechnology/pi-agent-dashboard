## Why

`add-ticket-common-format` publishes the `tickets/` format (schemas, templates, a pure format core) but nothing writes tickets: there is no CLI, no lock, no merge resolution and no repo setup. Every consumer is blocked on it. The judo-ng Jira import (`import-jira-tickets`) needs `tix init` and `tix validate` before cutover, and its feature skills call `tix new | show | link | move | note --json`. The read-only ticket board (`add-ticket-boardui`) reads its detail view through `tix show --json`. Without one CLI each consumer would re-implement event appends, derivation, locking and conflict handling, and the "derived values agree with events" rule would break on the first hand edit.

This change adds the `tix` CLI and the lifecycle skill to the `ticket-cycle` package, following judo-ng `docs/local-ticket-cycle.md` and its decided open questions.

## What Changes

- **`tix` CLI** in `packages/ticket-cycle` (`"bin": { "tix": … }`), Node, compiled with the format core into `dist/`; no runtime dependency beyond the format core's. Commands: `init`, `new`, `list`, `show`, `next`, `claim`, `release`, `move`, `link`, `unlink`, `note`, `attach`, `fetch`, `edit`, `index`, `resolve`, `validate`, `migrate`.
- **One write path**: every state change appends its events (both ends of a relation) and re-derives the touched folders through the format core in the same step, under `tickets/.lock`. A rejected command writes nothing. Multi-folder writes are journalled, so `tix validate --fix-derived` can complete an interrupted write. `tix` never stages, commits or pushes.
- **Stable `--json` contract** on every command: one versioned JSON document on stdout, a published JSON Schema per command result (`cli-schemas/`), stable error codes and documented exit codes, for agents, the judo-ng skills and the board's detail view.
- **Workflow enforcement**: `move` checks the `config.yaml` transitions. `cancelled` needs a reason, which `tix` records as a comment in the same step. State names come from `config.yaml`: `claim` assigns and moves the ticket to the configured start state, and a move into a terminal state needs a reason. `next` claims the first open ticket by priority, then `rank`, skipping tickets claimed by another worktree of the clone.
- **Identity**: the actor is the pi session id (`PI_SESSION_ID`) or a person resolved through the `config.yaml` `people` map. `--as` / `TIX_PERSON` sets the person explicitly and overrides the session.
- **Non-interactive `edit`**: field flags (`--title`, `--type`, `--priority`, `--rank`, `--component`, `--module`, `--label`, `--fix-version`, `--parent`, `--body-file`) record one `edit` event. With no flag, `edit` opens `$EDITOR`.
- **Keys**: `<PREFIX>-<number>`. `tix new` takes the next number above the base ref, the working tree and every worktree of the same clone. During a merge, `tix resolve` renumbers a branch ticket whose key collides with the default branch and reports follow-ups it cannot perform (branch name, PR title, attachment objects). `tix validate --base <ref>` reports the collision.
- **Merge resolution**: `tix resolve` unions events, comments and attachment rows by id after a merge or rebase, drops redundant duplicate moves, re-derives, and leaves two-sided static-field and status conflicts to a human. `index.md` is written only by `tix index` in CI on the default branch.
- **Non-git trees**: `--root <dir>` runs every command except `resolve` and `validate --base` on a tree outside git. The board uses `show --root`, and the Python Jira importer uses `validate --root --fix-derived` under a documented producer input contract.
- **Repo setup**: `tix init` scaffolds `tickets/` from the package templates, copies `schemas/` into `tickets/.schema/`, writes the kb `frontmatter` config into `.pi/dashboard/knowledge_base.json`, adds `tickets/.lock` and temp-file patterns to `.gitignore`, and writes a GitHub Actions workflow (`tix validate` on every pull request, `tix index` plus a `chore(tickets): reindex` commit on pushes to the default branch). `tix validate` rejects a `tickets/.schema/` or `.frontmatter.yaml` that differs from the package, and `tix init` recommends `CODEOWNERS` for the schema, binding and workflow files.
- **Attachments**: `attach` uploads through `gcloud storage cp --no-clobber` and records `sha256`, size and MIME type; repo and `http(s)` references are recorded without upload. `fetch` downloads into `~/.cache/tix/` and verifies `sha256`. Only `attach` and `fetch` need `gcloud`, and they do not run on Windows in this change.
- **`migrate`**: wraps the format core's migration seam and refreshes `tickets/.schema/` and `.frontmatter.yaml`. It is a checked no-op while only `@1` exists.
- **Lifecycle skill**: the `.pi/skills/ticket-cycle/SKILL.md` started by `add-ticket-common-format` gains the command reference, the `--json` contract and the merge and follow-up procedure, triage-only changes on develop, and the openspec ↔ ticket lifecycle mapping (propose → `new` + `link --change`, apply → `claim`, feature branch → `move in-progress`, PR → `link --pr` + `move in-review`, archive → relink + resolution `note` + `move done`). The skill is authored with the `skill-creator` skill (authoring-toolkit). The mapping is documented only; no openspec skill changes.
- Out of scope: the `ticket_handling` / `ticket_search` tool (`add-ticket-handling-tool`), the read-only board (`add-ticket-boardui`), the Jira importer and judo-ng skill rewiring (`import-jira-tickets`), lifecycle notifications, any format change.

## Capabilities

### New Capabilities

- `ticket-cli`: the `tix` command surface. Commands, arguments and effects; root selection; the `--json` output and error contract; the single write path under a lock; workflow enforcement; identity; key allocation and renumbering; merge resolution; reindex; validation entry point incl. schema-drift and repair; attachments; safe subprocess and path handling.
- `ticket-repo-setup`: bringing a repository under tickets. `tix init` scaffolding, the `.schema/` copy, kb frontmatter config, ignore entries, the generated CI workflow (validate on PRs, reindex on the default branch), and `tix migrate` for schema version switches.
- `ticket-lifecycle-skill`: the `ticket-cycle` skill's lifecycle content. When to use it, command reference, `--json` contract, the merge and follow-up procedure and the openspec ↔ ticket mapping. Authored with `skill-creator`.

### Modified Capabilities

None. `ticket-common-format` (from `add-ticket-common-format`, not yet archived) is consumed unchanged.

## Discipline Skills

- `security-hardening`: `tix` reads untrusted committed files and passes keys, file names and URLs to `git` and `gcloud` subprocesses. It must never use a shell, must confine every write to `tickets/`, the cache and its reservation file, must sanitize object and cache names, and must accept only `http(s)` URLs. The generated CI workflow must run least-privilege and never interpolate PR-controlled values into scripts.
- `doubt-driven-review`: key renumbering in `tix resolve` and the CI commit to the default branch are cross-boundary and hard to undo. Both get reviewed before they stand.

## Impact

- `packages/ticket-cycle/`: `bin/tix.mjs` + `bin` entry, `src/cli/**` (one `exec.ts` carrying the repo's `ban:child_process-ok` marker), `templates/github-workflow.yml`, tests, `AGENTS.md`, `README.md`, and the lifecycle sections of `.pi/skills/ticket-cycle/` (format detail moves to `references/` per skill-creator). Package scaffold, build and publish wiring come from `add-ticket-common-format`.
- Depends on `add-ticket-common-format` (package, format core, schemas, templates). Its own changes are blocked until that change is implemented.
- External tools: `git` (required), `gcloud` (only `attach` and `fetch`), `$EDITOR` (only an interactive `edit`).
- Downstream: judo-ng `import-jira-tickets` (`tix init`, `tix validate`, the skills' `tix … --json` calls) and `add-ticket-boardui` (`tix show --json --root`) consume this CLI. No change to kb, kb-extension, `kb_search` or the openspec skills.
