## Why

`add-ticket-common-format` publishes the `tickets/` format (schemas, templates, a pure format core) but nothing writes tickets: there is no CLI, no lock, no merge resolution and no repo setup. Every consumer is blocked on it. The judo-ng Jira import (`import-jira-tickets`) needs `tix init` and `tix validate` before cutover, and its feature skills call `tix new | show | link | move | note --json`. The read-only ticket board (`add-ticket-boardui`) reads its detail view through `tix show --json`. Without one CLI each consumer would re-implement event appends, derivation, locking and conflict handling, and the "derived values agree with events" rule would break on the first hand edit.

This change adds the `tix` CLI and the lifecycle skill to the `ticket-cycle` package, following [`docs/local-ticket-cycle.md`](../../../docs/local-ticket-cycle.md) and its decided open questions.

## What Changes

- **`tix` CLI** in `packages/ticket-cycle` (`"bin": { "tix": … }`), Node, compiled with the format core into `dist/`; no runtime dependency beyond the format core's. Commands: `init`, `new`, `list`, `show`, `next`, `claim`, `release`, `move`, `link`, `unlink`, `note`, `attach`, `fetch`, `edit`, `index`, `resolve`, `validate`, `migrate`, `config` (`rename-state`, `retire-state`, `rename-relation`, `retire-relation`, `rename-resolution`, `retire-resolution`).
- **One write path**: every state change appends its events (both ends of a relation) and re-derives the touched folders through the format core in the same step, under `tickets/.lock`. A rejected command writes nothing. Multi-folder writes are journalled, so `tix validate --fix-derived` can complete an interrupted write. `tix` never commits or pushes, and stages only the file `tix attach` adds.
- **Stable `--json` contract** on every command: one versioned JSON document on stdout, a published JSON Schema per command result (`cli-schemas/`), stable error codes and documented exit codes, for agents, the judo-ng skills and the board's detail view.
- **Workflow enforcement** (free workflow, no transition graph): `move` accepts any active `config.yaml` state other than the current one. Policy rules are warnings, never errors: a backward move (format core `stateRank`) returns `move-backward`, closing as `not-planned` / `duplicate` without `--reason` returns `reason-missing`, and `duplicate` without `--of OTHER` returns `duplicate-target-missing`; `--reason` is recorded as a comment and `--of` as a `duplicates` link in the same step. `claim` assigns and moves the ticket to `workflow.start`, refusing a backward move with `move-backward` unless `--backward`. `next` claims the first `workflow.ready` ticket by priority, then `rank`, skipping tickets claimed by another worktree of the clone.
- **Identity**: the actor is the pi session id (`PI_SESSION_ID`) or a person resolved through the `config.yaml` `people` map. `--as` / `TIX_PERSON` sets the person explicitly and overrides the session.
- **Non-interactive `edit`**: field flags (`--title`, `--type`, `--priority`, `--rank`, `--component`, `--module`, `--label`, `--fix-version`, `--body-file`) record one `edit` event; `--parent` writes `parent`/`child` link events instead (`parent` is derived). With neither, `edit` opens `$EDITOR`.
- **Keys**: `<PREFIX>-<number>`. `tix new` takes the next number above the base ref, the working tree and every worktree of the same clone. During a merge, `tix resolve` renumbers a branch ticket whose key collides with the default branch and reports follow-ups it cannot perform (branch name, PR title). Attachment files move with the renumbered folder. `tix validate --base <ref>` reports the collision.
- **Merge resolution**: `tix resolve` unions events, comments and attachment rows by id after a merge or rebase, re-derives, and leaves two-sided static-field and status conflicts to a human. Stale branch-only events are removed with `tix resolve --drop-event`, colliding branch-only event, comment or attachment ids re-ided with `--reid`, never by hand. A ticket a merged branch left in a retired state, resolution or relation direction (its events dated before the retirement) is a warning with a cleanup follow-up. `index.md` is generated only by `tix index` in CI on the default branch; `resolve` restores the default side's copy.
- **Non-git trees**: `--root <dir>` runs every command except `init`, `resolve`, `validate --base` and `fetch` on a tree outside git. The board uses `show --root`, and the Python Jira importer uses `validate --root --fix-derived` under a documented producer input contract.
- **Repo setup**: `tix init` scaffolds `tickets/` from the package templates, copies `schemas/` into `tickets/.schema/`, adds `tickets/.lock` and temp-file patterns to `.gitignore`, merges the Git LFS tracking line `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` into the root `.gitattributes` and `[lfs] fetchexclude = tickets/**` into the root `.lfsconfig` (clones and CI get pointer files only; `--lfs-url <url>` also writes `url = <url>` there to send LFS objects to a separate LFS server, merged into an existing `.lfsconfig`), and writes a GitHub Actions workflow (`tix validate` on every pull request, `tix index` plus a `chore(tickets): reindex` commit on pushes to the default branch). `tix validate` rejects a `tickets/.schema/` that does not hold exactly the bound schemas byte-equal to the package's, and a `.frontmatter.yaml` that fails `binding@1`, and `tix init` recommends `CODEOWNERS` for the schema, binding and workflow files.
- **Attachments** (Git LFS): `attach` copies the file to `tickets/<KEY>/attachments/<id>-<name>`, stages it (the LFS clean filter creates the object), records `sha256`, size and MIME type, and refuses to overwrite an existing path; the bytes reach the LFS server with the normal `git push` of the branch. Repo and `https:` references are recorded without a file. `fetch` pulls one file in place with `git lfs pull --include <path> --exclude ""` and verifies `sha256`. Only `attach` and `fetch` need `git-lfs`; every other command, `validate` included, works without it. Attachments have the LFS server's access (the git host's by default, the separate server's when `lfs.url` is set); `fetch` and the push after `attach` authenticate through the git credential helper of the LFS host, and CI needs no LFS credentials. Pushed LFS objects are treated as permanent, so a file is content-scanned (secrets, personal data) before `attach` stages it.
- **`migrate`**: wraps the format core's migration seam and refreshes `tickets/.schema/` and `.frontmatter.yaml`. It is a checked no-op while only `@1` exists.
- **Lifecycle skill**: the `.pi/skills/ticket-cycle/SKILL.md` started by `add-ticket-common-format` gains the command reference, the `--json` contract and the merge and follow-up procedure, triage-only changes on develop, and the openspec ↔ ticket lifecycle mapping (propose → `new` (`backlog`) + `link --change`, apply → `claim` (`in-progress`), PR → `link --pr` + `move in-review`, archive → relink + resolution `note` + `move done`, cancel → `move not-planned --reason`, duplicate → `move duplicate --of`). The skill is authored with the `skill-creator` skill (authoring-toolkit). The mapping is documented only; no openspec skill changes.
- **Performance and platform**: on judo-ng-sized data (6,324 JNG tickets), `show` < 1 s p95 on the largest ticket, `list` < 3 s and a full `validate` < 60 s, as timed tests. Linux, macOS and Windows are supported and each covered by a qa install smoke.
- Out of scope: the `ticket_handling` / `ticket_search` tool (`add-ticket-handling-tool`), the read-only board (`add-ticket-boardui`), the Jira importer and judo-ng skill rewiring (`import-jira-tickets`), lifecycle notifications, any format change.

## Capabilities

### New Capabilities

- `ticket-cli`: the `tix` command surface. Commands, arguments and effects; root selection; the `--json` output and error contract; the single write path under a lock; workflow enforcement; identity; key allocation and renumbering; merge resolution; reindex; validation entry point incl. the schema-copy rule and repair; attachments; safe subprocess and path handling.
- `ticket-repo-setup`: bringing a repository under tickets. `tix init` scaffolding, the `.schema/` copy, ignore entries, Git LFS entries (optional separate LFS server via `--lfs-url`), the generated CI workflow (validate on PRs, reindex on the default branch), and `tix migrate` for schema version switches.
- `ticket-lifecycle-skill`: the `ticket-cycle` skill's lifecycle content. When to use it, command reference, `--json` contract, the merge and follow-up procedure and the openspec ↔ ticket mapping. Authored with `skill-creator`.

### Modified Capabilities

None. `ticket-common-format` (from `add-ticket-common-format`, not yet archived) is consumed unchanged.

## Discipline Skills

- `security-hardening`: `tix` reads untrusted committed files and passes keys, file names and URLs to `git` / `git lfs` subprocesses. It must never use a shell, must confine every write to the paths of the spec's "Write confinement" requirement, must sanitize attachment file names, and must accept only `https:` URLs (plain `http` only for a loopback `--lfs-url`). The generated CI workflow must run least-privilege and never interpolate PR-controlled values into scripts.
- `performance-optimization`: `show` / `list` / `validate` carry latency budgets (design D17) measured on generated judo-ng-sized fixtures.
- `doubt-driven-review`: key renumbering in `tix resolve` and the CI commit to the default branch are cross-boundary and hard to undo. Both get reviewed before they stand.

## Shipping

Shipped as one batch with the `ship-batch` skill over the board group **Ticketing** (`ticketing`), which holds exactly the four ticket changes. Order comes from the `dependencies.yaml` `blocked_by` edges, not the group's column order: wave 1 `add-ticket-common-format` → wave 2 `ticket-handler-cli` → wave 3 `add-ticket-handling-tool` + `add-ticket-boardui`. This change: wave 2, after `add-ticket-common-format` (declared `blocked_by`). A blocker that ends unshipped makes the runner skip its dependents.

```bash
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing --dry-run   # must list the waits above
nohup npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing > /tmp/ship-batch-ticketing.log 2>&1 &
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --status --group ticketing
```

Before launch: clean `develop` (no conflict or staged foreign work), dashboard reachable with `spawnStrategy: "headless"`, init hook trusted. Questions from the `ship-it` sessions go to the dashboard's question stack; the runner never answers them.

## Impact

- `packages/ticket-cycle/`: `bin/tix.mjs` + `bin` entry, `src/cli/**` (one `exec.ts` carrying the repo's `ban:child_process-ok` marker), `templates/github-workflow.yml`, tests, `AGENTS.md`, `README.md`, and the lifecycle sections of `.pi/skills/ticket-cycle/` (format detail moves to `references/` per skill-creator). Package scaffold, build and publish wiring come from `add-ticket-common-format`.
- Depends on `add-ticket-common-format` (package, format core, schemas, templates). Its own changes are blocked until that change is implemented.
- External tools: `git` (required), `git-lfs` (only `attach` and `fetch`), `$EDITOR` (only an interactive `edit`).
- Downstream: judo-ng `import-jira-tickets` (`tix init`, `tix validate`, the skills' `tix … --json` calls) and `add-ticket-boardui` (`tix show --json --root`) consume this CLI. No change to kb, kb-extension, `kb_search` or the openspec skills.
