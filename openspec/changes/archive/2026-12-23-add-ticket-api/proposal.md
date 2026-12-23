# Proposal

## Why

The ticket plans first put every operation (lock, journal, workflow rules, key allocation, merge resolution) inside the `tix` command. Other modules could then only start a `tix` process and parse its JSON, as the board planned, or pull code out of the command, as the search tool planned. This change makes the operations a library that any module can call, and leaves `tix` as a thin wrapper over it. Nothing is implemented or published yet, so the split costs no migration now and would be a breaking change later.

## What Changes

- **`./api` in `packages/tix-api`** (`@blackbelt-technology/tix-api`): the ticket operations, next to the format core that `add-ticket-common-format` puts at the package root. Compiled, usable from plain Node, from pi extensions and from the dashboard server.
- **`@blackbelt-technology/tix` becomes the CLI only.** It keeps the name people install and run. It parses arguments, reads the environment, opens the editor, prints, and maps errors to exit codes. It depends on the exact same version of `tix-api`.
- **`openTickets(options)`** returns a handle with one method per operation: `list`, `show`, `new`, `claim`, `next`, `release`, `move`, `link`, `unlink`, `note`, `attach`, `fetch`, `edit`, `resolve`, `validate`, `search`; `initTickets` creates a tree. Results are typed values; failures are a `TicketError` with the stable codes `ticket-handler-cli` defines.
- **No ambient input.** Root, person, session id, timeouts and base ref are arguments. The API reads no environment variable, uses no current directory, prints nothing, prompts for nothing, never exits the process and makes no network request of its own.
- **Safe in a long-running process.** Concurrent calls, several repositories and several users in one process work; no call leaves the write lock behind.
- **Ticket indexing and search in the API.** `search` keeps a ticket-only index up to date and searches it, with ticket filters, weights and one result per ticket. The index is made for tickets: one entry per ticket in a private SQLite full-text database, one database per checkout, never committed. It uses Node's built-in SQLite, so there is no new dependency and `packages/kb` does not change. Callers get no index to manage.
- **`tix search` becomes possible** as a thin command over `search`, with the same results as the agent's `ticket_search`. The command itself belongs to `ticket-handler-cli`.

The behaviour of each operation is unchanged. Its requirements, decisions, tasks and tests moved here from `ticket-handler-cli`.

Not in this change:

- `kb_search` for tickets. Tickets are found through `ticket_search` and `tix search`; a `tickets` scope in `kb_search` could come later through `add-kb-scope-registry`.
- Writing from the board. It stays read-only.
- Any change to the ticket format or to an existing `tix` command, flag, output or exit code.
- GitHub sync (`*-two-way-sync`).

## Capabilities

### New Capabilities

- `ticket-api`: the programmatic interface to a `tickets/` tree: opening it, results and errors, explicit inputs, behaviour in long-running processes, the ticket index and search, and the boundary to the CLI.
- `ticket-operations`: what each operation does: the single write path under a lock, workflow rules, keys and renumbering, links, comments, attachments, merge resolution, validation and repairs.
- `ticket-repo-setup`: bringing a repository under tickets: scaffolding, initial schemas, ignore entries and Git LFS entries.

### Modified Capabilities

None. The ticket capabilities are still drafts in their own changes.

## Discipline Skills

- `doubt-driven-review`: the package boundary, the package names and the `./api` surface are public and hard to change after the first publish.
- `doubt-driven-review` again on the implemented `resolve` and renumbering (task 4.4): cross-boundary and hard to undo.
- `security-hardening`: operations write files and run `git` with values that may now come from a server request instead of a local user.
- `performance-optimization`: in-process callers share an event loop; the budgets of `ticket-handler-cli` D17 apply to the API.

## Shipping

Shipped as one batch with the `ship-batch` skill over the board group **Ticketing** (`ticketing`), which holds five ticket changes. Order comes from the `dependencies.yaml` `blocked_by` edges, not the group's column order: wave 1 `add-ticket-common-format` → wave 2 `add-ticket-api` → wave 3 `ticket-handler-cli` + `add-ticket-handling-tool` + `add-ticket-boardui`. This change: wave 2, after `add-ticket-common-format` (declared `blocked_by`). A blocker that ends unshipped makes the runner skip its dependents.

```bash
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing --dry-run   # must list the waits above
nohup npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing > /tmp/ship-batch-ticketing.log 2>&1 &
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --status --group ticketing
```

Before launch: clean `develop` (no conflict or staged foreign work), dashboard reachable with `spawnStrategy: "headless"`, init hook trusted. Questions from the `ship-it` sessions go to the dashboard's question stack; the runner never answers them.

## Impact

- `packages/tix-api/`: `src/api/`, the `./api` export, `test-support/`, tests, README and `AGENTS.md` rows.
- `packages/tix/`: CLI, `cli-schemas/`, the lifecycle skill.
- Order: `add-ticket-common-format` → this change → `ticket-handler-cli`, `add-ticket-handling-tool` and `add-ticket-boardui`. The last two no longer need to wait for the CLI.
- Release: two npm packages instead of one, both published manually as `add-ticket-common-format` decided.
- Migration: none. Rollback before the first publish is a revert; afterwards the package names are permanent.
- Docs: none - `tix` and its library are documented in their package READMEs and the lifecycle skill; no dashboard page, tool or setting changes.
