## Why

`add-ticket-common-format` publishes the `tickets/` format (schemas, templates, a pure format core), and `add-ticket-api` provides every operation on a ticket tree as a library, but people, scripts and agents in a shell have no command for them. Every consumer is blocked on it. The judo-ng Jira import (`import-jira-tickets`) needs `tix init` and `tix validate` before cutover, and its feature skills call `tix new | show | link | move | note --json`. The read-only ticket board (`add-ticket-boardui`) reads its detail view through `tix show --json`. Without one CLI each consumer would re-implement event appends, derivation, locking and conflict handling, and the "derived values agree with events" rule would break on the first hand edit.

This change adds the `tix` CLI and the lifecycle skill, following [`docs/local-ticket-cycle.md`](../../../docs/local-ticket-cycle.md) and its decided open questions.

## What Changes

- **`tix` CLI** in a new package `packages/tix` (`@blackbelt-technology/tix`, `"bin": { "tix": … }`): one thin command per operation of `@blackbelt-technology/tix-api` (`add-ticket-api`), at exactly the same version. Commands: `init`, `new`, `list`, `search`, `show`, `next`, `claim`, `release`, `move`, `link`, `unlink`, `note`, `attach`, `fetch`, `edit`, `resolve`, `validate` (incl. `--fix`). The tree records no tool version and `tix` requires none, but it warns on stderr when a newer version is on npm ("Outdated tix warning"); a repo chooses the version through npm (devDependency + lockfile, or `npx <pkg>@<version>`). No `migrate` and no `config` commands.
- **No ticket logic in the CLI.** The write path, workflow rules, keys, links, comments, attachments, merge resolution, validation and repo setup are operations of the API and specified there. The CLI parses arguments, reads the environment, opens the editor, prints, and sets the exit code.
- **`tix search`**: ticket search with the filters of `tix list`, over the index and ranking of the API, so that people and agents get the same results.
- **Stable `--json` contract** on every command: one versioned JSON document on stdout, a published JSON Schema per command result (`cli-schemas/`), stable error codes and documented exit codes, for agents, scripts and the judo-ng skills.
- **Identity**: the actor is the pi session id (`PI_SESSION_ID`) or a person resolved through the `config.yaml` `people` map. `--as` / `TIX_PERSON` sets the person explicitly and overrides the session.
- **Non-interactive `edit`**: field flags (`--title`, `--type`, `--priority`, `--rank`, `--component`, `--module`, `--label`, `--fix-version`, `--body-file`) and `--set <key>=<value>` / `--unset <key>` for any static key of the repo schema record one `edit` event; `--parent` writes `parent`/`child` link events instead (`parent` is derived). With neither, `edit` opens `$EDITOR`.
- **Non-git trees**: `--root <dir>` runs every command except `init`, `resolve`, `validate --base` and `fetch` on a tree outside git. The Python Jira importer uses `validate --root --fix-derived` under a documented producer input contract.
- **Lifecycle skill**: the `.pi/skills/ticket-cycle/SKILL.md` started by `add-ticket-common-format` gains the command reference, the `--json` contract and the merge and follow-up procedure, triage-only changes on develop, and the openspec ↔ ticket lifecycle mapping (propose → `new` (`backlog`) + `link --change`, apply → `claim` (`in-progress`), PR → `link --pr` + `move in-review`, archive → relink + resolution `note` + `move done`, cancel → `move not-planned --reason`, duplicate → `move duplicate --of`) and the schema and config change loop. The skill is authored with the `skill-creator` skill (authoring-toolkit). The mapping is documented only; no openspec skill changes.
- **Performance and platform**: on judo-ng-sized data (6,324 JNG tickets), `show` < 1 s p95 on the largest ticket, `list` < 3 s and a full `validate` < 60 s, as timed tests. Linux, macOS and Windows are supported and each covered by a qa install smoke.
- Out of scope: the `ticket_handling` / `ticket_search` tool (`add-ticket-handling-tool`), the read-only board (`add-ticket-boardui`), the Jira importer and judo-ng skill rewiring (`import-jira-tickets`), lifecycle notifications, any format change.

## Capabilities

### New Capabilities

- `ticket-cli`: the `tix` command surface: arguments, root selection, identity from the environment, search output, the editor, the `--json` output and error contract, the outdated warning, time budgets and platforms.
- `ticket-lifecycle-skill`: the `ticket-cycle` skill's lifecycle content. When to use it, command reference, `--json` contract, the merge and follow-up procedure, the base check before a PR, the schema and config change loop and the openspec ↔ ticket mapping. Authored with `skill-creator`.

### Modified Capabilities

None. `ticket-common-format` (from `add-ticket-common-format`, not yet archived) is consumed unchanged.

## Discipline Skills

- `security-hardening`: `tix` starts `$EDITOR` and a detached update check, and prints text from tickets and the npm registry. It must never use a shell.
- `performance-optimization`: `show` / `list` / `validate` carry latency budgets (design D17) measured on generated judo-ng-sized fixtures.

## Shipping

Shipped as one batch with the `ship-batch` skill over the board group **Ticketing** (`ticketing`), which holds six ticket changes. Order comes from the `dependencies.yaml` `blocked_by` edges, not the group's column order: wave 1 `add-ticket-common-format` → wave 2 `add-ticket-api` → wave 3 `add-ticket-api-board-reads` → wave 4 `ticket-handler-cli` + `add-ticket-handling-tool` + `add-ticket-boardui`. This change: wave 4, after `add-ticket-api` and `add-ticket-api-board-reads` (declared `blocked_by`). A blocker that ends unshipped makes the runner skip its dependents.

```bash
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing --dry-run   # must list the waits above
nohup npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing > /tmp/ship-batch-ticketing.log 2>&1 &
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --status --group ticketing
```

Before launch: clean `develop` (no conflict or staged foreign work), dashboard reachable with `spawnStrategy: "headless"`, init hook trusted. Questions from the `ship-it` sessions go to the dashboard's question stack; the runner never answers them.

## Impact

- New `packages/tix/`: `bin/tix.mjs`, `src/cli/**`, `cli-schemas/`, tests, `AGENTS.md`, `README.md`, and the lifecycle skill `.pi/skills/ticket-cycle/`, moved here from `packages/tix-api` (format detail goes to `references/` per skill-creator). Published manually after `tix-api`.
- Depends on `add-ticket-api` (operations, search) and `add-ticket-common-format` (format, schemas).
- External tools: `git` and `git-lfs` through the API, `$EDITOR` (only an interactive `edit`).
- Downstream: judo-ng `import-jira-tickets` (`tix init`, `tix validate`, the skills' `tix … --json` calls) consumes this CLI; the board and `ticket_search` use the API directly. No change to kb, kb-extension, `kb_search` or the openspec skills.
